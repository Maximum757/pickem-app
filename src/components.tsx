/**
 * React Components for Pick 'Em App
 */

import React, { useState, useEffect, useMemo } from "react";
import { useLeague } from "./LeagueContext";
import { useAuth } from "./AuthContext";
import { getTeamColor, getTeamDisplayName, getTeamLogoUrl, TEAM_FULL_NAMES } from "./teamColors";
import * as firebaseUtils from "./firebase-utils";
import * as schema from "./firestore-schema";
import { defaultRecapWeek, effectiveLockTime, isPastLock, picksRevealed, primetimeGames } from "./lockTime";
import { isPlayoffWeek, playoffPoints, PLAYOFF_ROUNDS, weekLabel } from "./playoffs";
import { BingoScreen } from "./BingoScreen";

// Shared kickoff-time formatter — every place a game's time gets displayed
// uses this, so they can't drift out of sync with each other. Explicit
// options rather than a bare toLocaleString() because the default includes
// seconds, which is just noise for a kickoff time nobody needs to the
// second.
// Games are always discussed/scheduled in Eastern time regardless of who's
// looking — explicitly pinning the timezone here means this can't silently
// drift 4-5 hours off if a viewer's device happens to be set to a
// different timezone (which is exactly what was happening before this: no
// timeZone override meant it fell back to whatever the device reported,
// UTC included).
function formatKickoff(date: Date): string {
  return (
    date.toLocaleString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: "America/New_York",
    }) + " ET"
  );
}

// A tie is stored as winner/loser "TIE" so no pick matches: every pick is a
// loss and nobody scores.
const TIE_RESULT = "TIE";

// Teams with no game this week. Null when the slate isn't the 32 NFL clubs
// (Week 0's college test games), so that page doesn't list 30 "byes".
function byeTeamsForWeek(games: { homeTeam: string; awayTeam: string }[]): string[] | null {
  if (games.length === 0) return null;
  const playing = new Set<string>();
  for (const g of games) {
    if (!TEAM_FULL_NAMES[g.homeTeam] || !TEAM_FULL_NAMES[g.awayTeam]) return null;
    playing.add(g.homeTeam);
    playing.add(g.awayTeam);
  }
  return Object.keys(TEAM_FULL_NAMES)
    .filter((t) => !playing.has(t))
    .sort();
}

function finalScoreLine(game: schema.UIGame): string | null {
  const r = game.result;
  if (!r) return null;
  const hasScore = (r.winnerScore || 0) > 0 || (r.loserScore || 0) > 0;
  if (r.winner === TIE_RESULT) {
    return hasScore
      ? `Final · ${game.awayTeam} ${r.winnerScore}–${r.loserScore} ${game.homeTeam} · Tie, no points`
      : "Final · Tie, no points";
  }
  if (!hasScore) return `Final · ${r.winner}`;
  const awayScore = r.winner === game.awayTeam ? r.winnerScore : r.loserScore;
  const homeScore = r.winner === game.homeTeam ? r.winnerScore : r.loserScore;
  return `Final · ${game.awayTeam} ${awayScore}–${homeScore} ${game.homeTeam}`;
}

function gameTimeOrScoreLabel(game: schema.UIGame): string {
  const finalLine = finalScoreLine(game);
  if (finalLine) return finalLine;
  if (game.live) {
    const clock = game.live.detail ? ` · ${game.live.detail}` : "";
    return `${game.awayTeam} ${game.live.awayScore}–${game.live.homeScore} ${game.homeTeam}${clock}`;
  }
  if (game.timeTBD || !game.gameTime) return "Time TBD";
  return formatKickoff(new Date(game.gameTime));
}

// React only re-runs a component's render when something actually triggers
// it — a state change, a prop change, user interaction. A plain `new
// Date()` inline in a render is only ever as fresh as the last render, so
// a "locks at kickoff" check silently goes stale the moment nobody's
// touched the page since before kickoff, even though the underlying logic
// is correct. This hook forces a re-render on an interval so any
// kickoff-time comparison downstream of it naturally catches up on its
// own, without requiring the user to click something or reload.
function useNow(intervalMs: number = 30000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

// ============================================================================
// PICKS SCREEN - Player picks entry
// ============================================================================
//
// Ported from the approved chat mockups: colored team tiles, a status circle
// between them (VS -> colored VS once picked -> lock icon once closed ->
// points-earned or X once final), gold/grey/green/red pick borders, bold
// text throughout, and no submit button anywhere — every tap autosaves.

function PickTile({
  abbr,
  isPicked,
  showColor,
  isClickable,
  borderClass,
  subtext,
  showLogo,
  onClick,
}: {
  abbr: string;
  isPicked: boolean;
  showColor: boolean;
  isClickable: boolean;
  borderClass: string;
  subtext: string;
  showLogo: boolean;
  onClick: () => void;
}) {
  const colors = getTeamColor(abbr);
  // Only the team you actually picked shows its real color+border. The one
  // you didn't pick greys out — same plain look every tile had before
  // colors existed, so the picked one stays the only thing drawing the eye.
  const bg = showColor ? colors.bg : "#e5e7eb";
  const fg = showColor ? colors.fg : "#6b7280";
  const logoUrl = showLogo ? getTeamLogoUrl(abbr) : null; // null for Week 0's college teams either way
  const [logoFailed, setLogoFailed] = useState(false);
  return (
    <div
      onClick={isClickable ? onClick : undefined}
      className={`flex-1 rounded-md px-2 py-2.5 text-center font-bold select-none ${borderClass} ${
        isClickable ? "cursor-pointer" : "cursor-not-allowed"
      }`}
      style={{ background: bg, color: fg, border: "5px solid transparent" }}
    >
      {logoUrl && !logoFailed ? (
        <div className="flex flex-col items-center gap-1">
          <div className="w-16 h-16 rounded-full bg-white/90 flex items-center justify-center p-1.5">
            <img
              src={logoUrl}
              alt={getTeamDisplayName(abbr)}
              className="w-full h-full object-contain"
              style={{ filter: showColor ? "none" : "grayscale(1) opacity(0.6)" }}
              onError={() => setLogoFailed(true)}
            />
          </div>
          <div className="text-xs font-medium opacity-90">{subtext}</div>
        </div>
      ) : (
        <>
          <div className="font-extrabold text-[15px] leading-tight">{getTeamDisplayName(abbr)}</div>
          <div className="text-xs font-medium opacity-90 mt-0.5">{subtext}</div>
        </>
      )}
    </div>
  );
}

function StatusCircle({
  game,
  picked,
}: {
  game: ReturnType<typeof useLeague>["games"][number];
  picked: string | undefined;
}) {
  const { userPickResults, games } = useLeague();
  const now = useNow();
  const isFinal = !!game.result;
  // Monday games lock at Sunday night's kickoff, not their own.
  const isPastKickoff = isPastLock(game, games, now);
  const isLocked = (game.isLocked || isPastKickoff) && !isFinal;

  if (isLocked) {
    return (
      <div className="w-9 h-9 rounded-full border-2 border-gray-400 bg-gray-100 flex items-center justify-center text-base flex-shrink-0">
        🔒
      </div>
    );
  }

  if (isFinal) {
    const result = game.result!;
    if (result.winner === TIE_RESULT) {
      return (
        <div className="w-9 h-9 rounded-full border-2 border-red-600 bg-red-50 text-red-700 flex items-center justify-center text-[10px] font-bold flex-shrink-0">
          TIE
        </div>
      );
    }
    const won = picked === result.winner;
    return (
      <div
        className={`w-9 h-9 rounded-full border-2 flex items-center justify-center text-sm font-bold flex-shrink-0 ${
          won ? "border-green-600 bg-green-50 text-green-700" : "border-red-600 bg-red-50 text-red-700"
        }`}
      >
        {won ? userPickResults[game.id]?.pointsAwarded ?? "✓" : "✕"}
      </div>
    );
  }

  // Open: neutral VS, or colored to the pick once one's made
  const colors = picked ? getTeamColor(picked) : null;
  return (
    <div
      className="w-9 h-9 rounded-full border-2 flex items-center justify-center text-xs font-bold flex-shrink-0"
      style={
        colors
          ? { background: colors.bg, color: colors.fg, borderColor: colors.bg }
          : { borderColor: "#9ca3af", color: "#6b7280" }
      }
    >
      VS
    </div>
  );
}

// Shared week selector — used on every player-facing screen that's scoped
// to one week (Picks, My Summary, Weekly Summary). Browsing to a different
// week here is purely local UI state (setCurrentWeek), separate from the
// commissioner's advanceToWeek() action that changes what week the league
// opens to by default for everyone — one player poking around Week 3 never
// affects what anyone else sees.
function WeekSelector({
  currentWeek,
  officialWeek,
  onChange,
  children,
}: {
  currentWeek: number;
  officialWeek: number | undefined;
  onChange: (week: number) => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 mb-3">
      <select
        value={currentWeek}
        onChange={(e) => onChange(parseInt(e.target.value))}
        className="border rounded px-2 py-1 text-sm font-semibold shrink-0"
      >
        {[...Array.from({ length: 18 }, (_, i) => i + 1), ...PLAYOFF_ROUNDS.map((round) => round.week)].map((w) => (
          <option key={w} value={w}>
            {weekLabel(w)}
          </option>
        ))}
      </select>
      {officialWeek !== undefined && currentWeek !== officialWeek && (
        <button
          onClick={() => onChange(officialWeek)}
          className="text-xs text-blue-600 font-medium hover:underline shrink-0 mt-1.5"
        >
          Back to current week
        </button>
      )}
      {children}
    </div>
  );
}

export function PicksScreen() {
  const {
    games,
    userPicks,
    userPickResults,
    currentWeek,
    setCurrentWeek,
    league,
    loading,
    submitSinglePick,
    tiebreakerQuestion,
    tiebreakerRule,
    tiebreakerAnswer,
    tiebreakerLocked,
    myTiebreakerGuess,
    submitMyTiebreakerGuess,
    weeklyLeader,
    leagueMaxWeeklyPoints,
    playerId,
    leagueId,
    players,
    isCommissioner,
    myWeekLocked,
    setMyWeekLocked,
    refreshGames,
  } = useLeague();
  const now = useNow();
  const [tbDraft, setTbDraft] = useState<string>(myTiebreakerGuess?.toString() ?? "");
  const [visibleWeekPicks, setVisibleWeekPicks] = useState<schema.PickDoc[]>([]);
  // Per-device preference, not per-account — a shared family tablet stays
  // in logo mode across whoever's signed in, which is the actual use case
  // (a parent picks once, a kid uses the same device later).
  const [showLogos, setShowLogos] = useState<boolean>(
    () => localStorage.getItem("pickem-show-logos") === "true"
  );
  const toggleLogos = () => {
    setShowLogos((prev) => {
      localStorage.setItem("pickem-show-logos", String(!prev));
      return !prev;
    });
  };
  const [tbSaved, setTbSaved] = useState(false);

  const revealedKey = games
    .filter((g) => picksRevealed(g, now))
    .map((g) => g.id)
    .sort()
    .join(",");
  const rosterKey = players
    .filter((p) => !p.removedFromLeague)
    .map((p) => p.id)
    .sort()
    .join(",");

  React.useEffect(() => {
    if (!leagueId || !playerId) return;
    let cancelled = false;
    const rosterIds = rosterKey ? rosterKey.split(",") : [];
    (async () => {
      try {
        const next = await firebaseUtils.getPicksVisibleNow(
          leagueId,
          currentWeek,
          playerId,
          games,
          rosterIds,
          new Date()
        );
        if (!cancelled) setVisibleWeekPicks(next);
        const clock = new Date();
        if (games.some((g) => picksRevealed(g, clock) && !g.isLocked && !g.result)) {
          refreshGames();
        }
      } catch {
        if (!cancelled) setVisibleWeekPicks([]);
      }
    })();
    return () => {
      cancelled = true;
    };
    // revealedKey is the games whose kickoff has passed. The effect has to
    // run again at that moment; depending on `games` itself would refetch
    // on every score update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leagueId, playerId, currentWeek, revealedKey, rosterKey]);

  const countsFromVisiblePicks = new Map<string, { [team: string]: number }>();
  visibleWeekPicks.forEach((p) => {
    if (!countsFromVisiblePicks.has(p.gameId)) countsFromVisiblePicks.set(p.gameId, {});
    const byTeam = countsFromVisiblePicks.get(p.gameId)!;
    byTeam[p.pickedTeam] = (byTeam[p.pickedTeam] || 0) + 1;
  });

  const handlePick = (gameId: string, team: string) => {
    if (myWeekLocked) return;
    submitSinglePick(gameId, team);
  };

  const handleTiebreakerBlur = () => {
    if (tiebreakerLocked) return;
    const val = parseFloat(tbDraft);
    if (!isNaN(val) && val !== myTiebreakerGuess) {
      submitMyTiebreakerGuess(val);
      setTbSaved(true);
      setTimeout(() => setTbSaved(false), 1500);
    }
  };

  if (loading) return <div className="p-4">Loading...</div>;

  // How many games this player has actually picked vs. the full slate, and
  // how they're doing on the ones that have gone final so far — shown as a
  // quick-glance badge rather than making someone scroll the whole list to
  // find out.
  const picksMade = games.filter((g) => !!userPicks[g.id]).length;
  const totalGames = games.length;
  const picksComplete = totalGames > 0 && picksMade === totalGames;
  const weeklyCorrect = games.filter((g) => userPickResults[g.id]?.isCorrect === true).length;
  const weeklyPoints = games.reduce((sum, g) => sum + (userPickResults[g.id]?.pointsAwarded || 0), 0);
  const byeTeams = byeTeamsForWeek(games);

  return (
    <div className="p-4">
      <WeekSelector currentWeek={currentWeek} officialWeek={league?.currentWeek} onChange={setCurrentWeek} />
      <div className="flex items-center gap-2 mb-3">
        <button
          onClick={toggleLogos}
          className={`text-xs font-bold px-3 py-1.5 rounded-full ${
            showLogos ? "bg-purple-100 text-purple-700" : "bg-gray-100 text-gray-600"
          }`}
        >
          {showLogos ? "🏈 Logos on" : "Show team logos"}
        </button>
        {showLogos && (
          <span className="text-xs text-gray-500">
            Tap a team's picture to pick — handy for younger players who can't read the names yet.
          </span>
        )}
      </div>
      {isCommissioner && (
        <div className="mb-3 flex items-center gap-2">
          <button
            onClick={() => setMyWeekLocked(!myWeekLocked)}
            className={`text-xs font-bold px-3 py-1.5 rounded-full ${
              myWeekLocked
                ? "bg-gray-200 text-gray-700"
                : "bg-purple-100 text-purple-700 hover:bg-purple-200"
            }`}
          >
            {myWeekLocked ? "🔒 My picks are locked — everyone can see them" : "Lock my picks for this week"}
          </button>
          {!myWeekLocked && (
            <span className="text-xs text-gray-500">
              Nobody sees these until you lock — lock when you're actually done deciding.
            </span>
          )}
        </div>
      )}
      <div className="flex items-start justify-between mb-1">
        <h2 className="text-2xl font-bold">{weekLabel(currentWeek)} Picks</h2>
        <div className="text-right">
          <div
            className={`text-xs font-bold px-2 py-1 rounded-full inline-block ${
              picksComplete && myTiebreakerGuess !== null
                ? "bg-green-100 text-green-700"
                : "bg-amber-100 text-amber-700"
            }`}
          >
            {picksMade} / {totalGames} picked
          </div>
          {picksComplete && myTiebreakerGuess === null && (
            <div className="text-xs font-bold px-2 py-1 rounded-full inline-block bg-amber-100 text-amber-700 mt-1">
              ⚠ Tiebreaker not entered
            </div>
          )}
          <div className="text-xs text-gray-600 mt-1">
            {weeklyCorrect} correct · {weeklyPoints} pts so far this week
          </div>
          {weeklyLeader && (
            <div className="text-xs text-gray-500 mt-0.5">
              {weeklyLeader.playerId === playerId ? "You're" : `${weeklyLeader.name} is`} leading
              this week ({weeklyLeader.points} pts)
            </div>
          )}
          {leagueMaxWeeklyPoints !== null && leagueMaxWeeklyPoints > 0 && (
            <div className="text-xs text-gray-400 mt-0.5">
              League record: {leagueMaxWeeklyPoints} pts in a week
            </div>
          )}
        </div>
      </div>
      <p className="text-sm text-gray-600 mb-4">Tap a team to pick — it saves instantly</p>
      {isPlayoffWeek(currentWeek) && (
        <p className="text-sm text-gray-600 mb-4">
          {weekLabel(currentWeek)} pays {PLAYOFF_ROUNDS.find((round) => round.week === currentWeek)?.multiplier}x.
          These points stay off the regular-season standings.
          {games.length === 0 ? " Matchups are not posted yet." : ""}
        </p>
      )}

      {/* Always shown — a player wanting to get their picks in early shouldn't
          be blocked just because the commissioner hasn't decided on this
          week's tiebreaker question yet. The guess itself doesn't depend on
          the question existing; only the display text does. */}
      <div className="border rounded-lg p-4 mb-4 bg-gray-50 flex items-start gap-4">
        <div className="flex-1 min-w-0">
          <div className="text-xs uppercase tracking-wide text-gray-500 font-semibold mb-1">
            This week's tiebreaker
          </div>
          <div className="text-sm font-semibold mb-1">
            {tiebreakerQuestion || (
              <span className="text-gray-500 font-normal italic">
                Not set yet — you can still enter your guess now
              </span>
            )}
          </div>
          {tiebreakerRule === "closest_without_going_over" ? (
            <div className="inline-block text-sm font-bold text-amber-900 bg-amber-100 border border-amber-300 rounded px-2 py-1 mb-2">
              Price Is Right rules in effect: closest without going over wins
            </div>
          ) : tiebreakerRule === "closest" ? (
            <div className="text-xs text-gray-500 mb-1">Closest guess wins (going over is fine)</div>
          ) : null}
          {tiebreakerAnswer !== null && (
            <div className="text-xs font-bold text-green-700 mb-3">
              Correct answer: {tiebreakerAnswer}
            </div>
          )}
          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-600">Enter Tiebreaker ➞➞</span>
            <input
              type="number"
              value={tbDraft}
              onChange={(e) => setTbDraft(e.target.value)}
              onBlur={handleTiebreakerBlur}
              disabled={tiebreakerLocked}
              className="w-24 border rounded px-2 py-1 disabled:bg-gray-100 disabled:text-gray-500"
            />
            {tbSaved && <span className="text-xs text-green-600">✓ Saved</span>}
            {tiebreakerLocked && (
              <span className="text-xs font-semibold text-gray-500">🔒 Locked</span>
            )}
          </div>
        </div>
        {byeTeams && (
          <div className="shrink-0 border-l pl-4 w-28">
            <div className="text-xs uppercase tracking-wide text-gray-500 font-semibold mb-1">
              Bye
            </div>
            {byeTeams.length === 0 ? (
              <div className="text-sm text-gray-500">None</div>
            ) : (
              <ul className="text-sm font-semibold leading-snug">
                {byeTeams.map((team) => (
                  <li key={team}>{team}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="space-y-3">
        {games.map((game) => {
          const picked = userPicks[game.id];
          const isFinal = !!game.result;
          // Mirrors the server-side rule in firestore.rules (gameIsOpen):
          // a game is closed once its own kickoff time passes, even if
          // nobody's flipped isLocked yet. Checking it here too means the
          // button visibly disables instead of inviting a click the server
          // will reject anyway.
          const isPastKickoff = isPastLock(game, games, now);
          const lockAt = effectiveLockTime(game, games);
          const locksEarly = !!lockAt && !!game.gameTime && lockAt < game.gameTime;
          const isLocked = (game.isLocked || isPastKickoff) && !isFinal;
          const isClickable = !isLocked && !isFinal && !myWeekLocked;

          function borderClassFor(abbr: string): string {
            if (picked !== abbr) return "";
            if (isFinal) {
              return game.result!.winner === abbr
                ? "!border-green-600"
                : "!border-red-600";
            }
            if (isLocked) return "!border-gray-400";
            return "!border-yellow-400";
          }

          function subtextFor(abbr: string): string {
            const isAway = abbr === game.awayTeam;
            // Spread is only useful while the game is still open. Finals
            // count as locked too — the old check skipped them, which is
            // why +3/-3 was still showing under finished games.
            const hasClosed = game.isLocked || isPastKickoff || isFinal;
            if (hasClosed) {
              const counts = game.pickCounts || countsFromVisiblePicks.get(game.id);
              const count = counts?.[abbr] || 0;
              if (isPlayoffWeek(game.week) && counts) {
                const other = isAway ? game.homeTeam : game.awayTeam;
                return `${playoffPoints(counts[other] || 0, game.playoffMultiplier || 1)} pts`;
              }
              return `${count} pick${count === 1 ? "" : "s"}`;
            }
            const spread = isAway ? game.awaySpread : game.homeSpread;
            return spread || "";
          }

          return (
            <div key={game.id} className="border rounded-lg p-3 bg-white">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs text-gray-600">
                  {gameTimeOrScoreLabel(game)}
                  {locksEarly && !isPastKickoff && !isFinal && (
                    <span className="text-gray-400"> · picks lock {formatKickoff(lockAt!)}</span>
                  )}
                </span>
                {isLocked && !game.live && (
                  <span className="text-[10px] font-semibold uppercase tracking-wide bg-gray-100 border border-gray-300 text-gray-600 rounded-full px-2 py-0.5">
                    Locked
                  </span>
                )}
                {game.live && !isFinal && (
                  <span className="text-[10px] font-semibold uppercase tracking-wide bg-blue-100 text-blue-800 rounded-full px-2 py-0.5">
                    Live
                  </span>
                )}
                {isFinal && (
                  <span className="text-[10px] font-semibold uppercase tracking-wide bg-green-100 text-green-700 rounded-full px-2 py-0.5">
                    Final
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <PickTile
                  abbr={game.awayTeam}
                  isPicked={picked === game.awayTeam}
                  showColor={!picked || picked === game.awayTeam}
                  isClickable={isClickable}
                  borderClass={borderClassFor(game.awayTeam)}
                  subtext={subtextFor(game.awayTeam)}
                  showLogo={showLogos}
                  onClick={() => handlePick(game.id, game.awayTeam)}
                />
                <StatusCircle game={game} picked={picked} />
                <PickTile
                  abbr={game.homeTeam}
                  isPicked={picked === game.homeTeam}
                  showColor={!picked || picked === game.homeTeam}
                  isClickable={isClickable}
                  borderClass={borderClassFor(game.homeTeam)}
                  subtext={subtextFor(game.homeTeam)}
                  showLogo={showLogos}
                  onClick={() => handlePick(game.id, game.homeTeam)}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================================
// STANDINGS SCREEN - View season standings
// ============================================================================

// ============================================================================
// MY SUMMARY - Personal pick recap for one week: colored+points if you won
// that game, greyed out with nothing if you lost. Every player's own tab —
// not commissioner-gated, since it's only ever their own data.
// ============================================================================

export function MySummaryScreen() {
  const { leagueId, playerId, loading } = useLeague();
  const [allGames, setAllGames] = useState<schema.UIGame[]>([]);
  const [allPicks, setAllPicks] = useState<schema.PickDoc[]>([]);
  const [loadingSummary, setLoadingSummary] = useState(true);

  React.useEffect(() => {
    if (!leagueId || !playerId) return;
    setLoadingSummary(true);
    (async () => {
      const [gamesData, picksData] = await Promise.all([
        firebaseUtils.getAllGamesForLeague(leagueId),
        firebaseUtils.getPlayerAllPicks(leagueId, playerId),
      ]);
      setAllGames(
        gamesData.map((g) => ({
          id: g.id,
          week: g.week,
          order: g.order,
          playoffMultiplier: g.playoffMultiplier,
          homeTeam: g.homeTeam,
          awayTeam: g.awayTeam,
          gameTime: g.gameTime ? g.gameTime.toDate() : null,
          timeTBD: g.timeTBD,
          isLocked: g.isLocked,
          result: g.result,
        }))
      );
      setAllPicks(picksData);
      setLoadingSummary(false);
    })();
  }, [leagueId, playerId]);

  if (loading || loadingSummary) return <div className="p-4">Loading...</div>;

  // Group games by week, sorted by that week's display order — this is
  // what makes each column's row order match the picks screen. Week 0 (the
  // test slate) is excluded here too — same reasoning as everywhere else.
  const gamesByWeek = new Map<number, schema.UIGame[]>();
  allGames.forEach((g) => {
    if (g.week === 0) return;
    if (!gamesByWeek.has(g.week)) gamesByWeek.set(g.week, []);
    gamesByWeek.get(g.week)!.push(g);
  });
  const weeks = Array.from(gamesByWeek.keys()).sort((a, b) => a - b);
  const maxRows = Math.max(0, ...weeks.map((w) => gamesByWeek.get(w)!.length));

  const pickByGameId = new Map<string, schema.PickDoc>();
  allPicks.forEach((p) => pickByGameId.set(p.gameId, p));

  return (
    <div className="p-4">
      <h2 className="text-2xl font-bold mb-1">My Summary</h2>
      <p className="text-sm text-gray-600 mb-4">
        Every pick, every week. Winning picks show your points; losing picks grey out.
      </p>

      {weeks.length === 0 ? (
        <p className="text-sm text-gray-500">No weeks with games yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="border-collapse">
            <thead>
              <tr>
                {weeks.map((w) => (
                  <th key={w} className="text-xs font-bold text-gray-600 px-1 pb-2 text-left whitespace-nowrap">
                    {weekLabel(w)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: maxRows }, (_, rowIndex) => (
                <tr key={rowIndex}>
                  {weeks.map((w) => {
                    const game = gamesByWeek.get(w)![rowIndex];
                    if (!game) return <td key={w} className="p-0.5" />;
                    const pick = pickByGameId.get(game.id);
                    if (!pick) {
                      return (
                        <td key={w} className="p-0.5">
                          <div className="w-20 h-9 rounded flex items-center justify-center text-xs text-gray-300 border border-dashed">
                            —
                          </div>
                        </td>
                      );
                    }
                    const isFinal = !!game.result;
                    const isCorrect = pick.isCorrect === true;
                    const colors = getTeamColor(pick.pickedTeam);
                    // Pending: show real color, no points yet (outcome
                    // unknown). Final + correct: real color + points. Final
                    // + incorrect: grey, nothing — same rule as My Picks.
                    const showColor = !isFinal || isCorrect;
                    return (
                      <td key={w} className="p-0.5">
                        <div
                          className="w-20 h-9 rounded flex items-center justify-center text-center text-xs font-bold"
                          style={{
                            background: showColor ? colors.bg : "#e5e7eb",
                            color: showColor ? colors.fg : "#6b7280",
                          }}
                        >
                          {pick.pickedTeam}
                          {isFinal && isCorrect && pick.pointsAwarded !== undefined && (
                            <span>&nbsp;({pick.pointsAwarded})</span>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className="border-t-2">
                {weeks.map((w) => {
                  const weekGames = gamesByWeek.get(w)!;
                  const total = weekGames.reduce((sum, g) => {
                    const pick = pickByGameId.get(g.id);
                    return sum + (pick?.isCorrect ? pick.pointsAwarded || 0 : 0);
                  }, 0);
                  return (
                    <td key={w} className="p-1 text-xs font-bold text-gray-700">
                      {total}
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// PAYOUTS - Dues and prize structure. Visible to everyone; only the
// commissioner can edit. Playoff-portion payouts are a deliberately
// separate, not-yet-built feature (see product notes) — this only covers
// the regular-season dues/weekly/season structure.
// ============================================================================

// One entry/prize pool's editable card — used twice (regular season and
// playoffs), which are genuinely separate pools with their own entry fee
// and prize structure, not one combined number split visually.
function PayoutPoolCard({
  title,
  isCommissioner,
  entryFee,
  weeklyPayout, // null/undefined means this pool has no weekly component (playoffs)
  payouts,
  dflAmount, // undefined means this pool has no DFL line (playoffs) — null means
             // it's available but not yet set
  activeCount,
  totalWeeks,
  onSave,
}: {
  title: string;
  isCommissioner: boolean;
  entryFee: number | null;
  weeklyPayout?: number | null;
  payouts: (number | null)[];
  dflAmount?: number | null;
  activeCount: number;
  totalWeeks?: number; // only relevant if weeklyPayout is used
  onSave: (settings: {
    entryFee: number | null;
    weeklyPayout?: number | null;
    payouts: (number | null)[];
    dflAmount?: number | null;
  }) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [entryFeeDraft, setEntryFeeDraft] = useState("");
  const [weeklyDraft, setWeeklyDraft] = useState("");
  const [payoutDrafts, setPayoutDrafts] = useState<string[]>(["", "", "", "", ""]);
  const [dflDraft, setDflDraft] = useState("");

  const totalPot = entryFee !== null ? entryFee * activeCount : null;
  const totalWeeklyCommitment =
    weeklyPayout !== undefined && weeklyPayout !== null && totalWeeks ? weeklyPayout * totalWeeks : 0;
  const totalPayoutCommitment = payouts.reduce((sum: number, p) => sum + (p || 0), 0);
  // DFL is typically a penalty (negative), not a prize — only add it to the
  // committed-vs-pot check when it's actually a positive payout, since a
  // negative amount is money coming IN, not going out.
  const dflCommitment = dflAmount !== undefined && dflAmount !== null && dflAmount > 0 ? dflAmount : 0;
  const totalCommitted = totalWeeklyCommitment + totalPayoutCommitment + dflCommitment;

  const startEditing = () => {
    setEntryFeeDraft(entryFee !== null ? String(entryFee) : "");
    setWeeklyDraft(weeklyPayout !== null && weeklyPayout !== undefined ? String(weeklyPayout) : "");
    setPayoutDrafts(payouts.map((p) => (p !== null ? String(p) : "")));
    setDflDraft(dflAmount !== null && dflAmount !== undefined ? String(dflAmount) : "");
    setEditing(true);
  };

  const save = () => {
    onSave({
      entryFee: entryFeeDraft ? parseFloat(entryFeeDraft) : null,
      ...(weeklyPayout !== undefined
        ? { weeklyPayout: weeklyDraft ? parseFloat(weeklyDraft) : null }
        : {}),
      payouts: payoutDrafts.map((d) => (d ? parseFloat(d) : null)),
      ...(dflAmount !== undefined ? { dflAmount: dflDraft ? parseFloat(dflDraft) : null } : {}),
    });
    setEditing(false);
  };

  const placeLabels = ["1st", "2nd", "3rd", "4th", "5th"];

  return (
    <div className="border rounded-lg p-4 bg-white">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-lg font-bold">{title}</h3>
        {isCommissioner && !editing && (
          <button onClick={startEditing} className="text-xs font-semibold text-blue-600 hover:underline">
            Edit
          </button>
        )}
      </div>

      {editing ? (
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">Entry fee (per player)</label>
            <input
              type="number"
              value={entryFeeDraft}
              onChange={(e) => setEntryFeeDraft(e.target.value)}
              placeholder="e.g. 100"
              className="w-32 border p-2 rounded text-sm"
            />
          </div>
          {weeklyPayout !== undefined && (
            <div>
              <label className="block text-sm font-medium mb-1">Weekly payout (to that week's leader)</label>
              <input
                type="number"
                value={weeklyDraft}
                onChange={(e) => setWeeklyDraft(e.target.value)}
                placeholder="e.g. 100"
                className="w-32 border p-2 rounded text-sm"
              />
            </div>
          )}
          <div>
            <label className="block text-sm font-medium mb-2">Payouts</label>
            <div className="space-y-2">
              {placeLabels.map((label, i) => (
                <div key={label} className="flex items-center gap-2">
                  <span className="text-sm text-gray-600 w-10">{label}</span>
                  <input
                    type="number"
                    value={payoutDrafts[i]}
                    onChange={(e) => {
                      const next = [...payoutDrafts];
                      next[i] = e.target.value;
                      setPayoutDrafts(next);
                    }}
                    placeholder="0"
                    className="w-32 border p-2 rounded text-sm"
                  />
                </div>
              ))}
            </div>
          </div>
          {dflAmount !== undefined && (
            <div>
              <label className="block text-sm font-medium mb-1">
                DFL <span className="text-gray-400 font-normal">(last place — negative for a penalty)</span>
              </label>
              <input
                type="number"
                value={dflDraft}
                onChange={(e) => setDflDraft(e.target.value)}
                placeholder="e.g. -50"
                className="w-32 border p-2 rounded text-sm"
              />
            </div>
          )}
          <div className="flex gap-2">
            <button
              onClick={save}
              className="bg-blue-500 hover:bg-blue-600 text-white font-semibold px-4 py-2 rounded text-sm"
            >
              Save
            </button>
            <button onClick={() => setEditing(false)} className="text-sm text-gray-500 px-2">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="text-sm">
            {entryFee !== null ? (
              <>
                ${entryFee} × {activeCount} players = <span className="font-bold">${totalPot} total pot</span>
              </>
            ) : (
              <span className="text-gray-500">Entry fee not set yet.</span>
            )}
          </div>

          {weeklyPayout !== undefined && (
            <div className="text-sm">
              {weeklyPayout !== null ? (
                <>${weeklyPayout} to that week's points leader, every week</>
              ) : (
                <span className="text-gray-500">Weekly payout not set yet.</span>
              )}
            </div>
          )}

          <div className="space-y-1">
            {placeLabels.map((label, i) => (
              <div key={label} className="flex justify-between text-sm">
                <span className="text-gray-600">{label}</span>
                <span className="font-semibold">${payouts[i] || 0}</span>
              </div>
            ))}
            {dflAmount !== undefined && (
              <div className="flex justify-between text-sm pt-1 border-t mt-1">
                <span className="text-gray-600">DFL</span>
                <span className={`font-semibold ${dflAmount && dflAmount < 0 ? "text-red-600" : ""}`}>
                  {dflAmount ? `${dflAmount < 0 ? "-$" + Math.abs(dflAmount) : "$" + dflAmount}` : "$0"}
                </span>
              </div>
            )}
          </div>

          {totalPot !== null && (
            <div
              className={`border rounded p-3 text-xs ${
                totalCommitted > totalPot ? "bg-red-50 border-red-200" : "bg-green-50 border-green-200"
              }`}
            >
              <div className="flex justify-between font-semibold">
                <span>Total committed</span>
                <span>${totalCommitted}</span>
              </div>
              <div className="flex justify-between">
                <span>Total pot collected</span>
                <span>${totalPot}</span>
              </div>
              {totalCommitted > totalPot && (
                <p className="text-red-700 font-semibold mt-1">
                  Committed payouts exceed the current pot.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function PayoutsScreen() {
  const { league, players, isCommissioner, setRegularSeasonPayoutSettings, setPlayoffPayoutSettings } =
    useLeague();

  const activeCount = players.filter((p) => !p.removedFromLeague).length;

  return (
    <div className="p-4 max-w-3xl">
      <h2 className="text-2xl font-bold mb-1">Payouts</h2>
      <p className="text-sm text-gray-600 mb-4">
        Regular season and playoffs are separate pools — separate entry fees, separate prizes.
        Season payout reflects today's rank, which will keep shifting until the season ends.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <PayoutPoolCard
          title="Regular Season"
          isCommissioner={isCommissioner}
          entryFee={league?.regularSeasonEntryFee ?? null}
          weeklyPayout={league?.regularSeasonWeeklyPayout ?? null}
          payouts={league?.regularSeasonPayouts ?? [null, null, null, null, null]}
          dflAmount={league?.regularSeasonDflAmount ?? null}
          activeCount={activeCount}
          totalWeeks={18}
          onSave={(settings) =>
            setRegularSeasonPayoutSettings({
              entryFee: settings.entryFee,
              weeklyPayout: settings.weeklyPayout ?? null,
              payouts: settings.payouts,
              dflAmount: settings.dflAmount ?? null,
            })
          }
        />
        <PayoutPoolCard
          title="Playoffs"
          isCommissioner={isCommissioner}
          entryFee={league?.playoffEntryFee ?? null}
          payouts={league?.playoffPayouts ?? [null, null, null, null, null]}
          activeCount={activeCount}
          onSave={(settings) =>
            setPlayoffPayoutSettings({ entryFee: settings.entryFee, payouts: settings.payouts })
          }
        />
      </div>
    </div>
  );
}

// ============================================================================
// WHAT IF - Pick a winner for any locked-but-unfinished game and see how the
// week and season standings would shake out. Choices live only in this
// viewer's browser; nothing is saved.
// ============================================================================

type WhatIfRow = { playerId: string; name: string; points: number; delta: number; rankNow: number; rankThen: number };

function rankRows(
  entries: { playerId: string; name: string; now: number; then: number }[]
): WhatIfRow[] {
  const rankOf = (values: number[], v: number) => 1 + values.filter((x) => x > v).length;
  const nowValues = entries.map((e) => e.now);
  const thenValues = entries.map((e) => e.then);
  return entries
    .map((e) => ({
      playerId: e.playerId,
      name: e.name,
      points: e.then,
      delta: e.then - e.now,
      rankNow: rankOf(nowValues, e.now),
      rankThen: rankOf(thenValues, e.then),
    }))
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
}

function WhatIfTable({
  title,
  rows,
  viewerId,
  followedId,
  onFollow,
}: {
  title: string;
  rows: WhatIfRow[];
  viewerId: string | null;
  followedId: string | null;
  onFollow: (playerId: string) => void;
}) {
  return (
    <div className="border rounded overflow-hidden bg-white w-max max-w-full">
      <div className="bg-gray-100 px-2 py-1 text-xs font-bold">{title}</div>
      <table className="text-xs">
        <thead className="bg-gray-50">
          <tr>
            <th className="text-left px-1.5 py-1">#</th>
            <th className="px-1 py-1"></th>
            <th className="text-left px-1.5 py-1">Player</th>
            <th className="text-right px-1.5 py-1">Pts</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const moved = r.rankNow - r.rankThen;
            const followed = r.playerId === followedId;
            return (
              <tr
                key={r.playerId}
                onClick={() => onFollow(r.playerId)}
                title={`Play out ${r.name}'s remaining picks`}
                className={`border-t cursor-pointer hover:bg-gray-50 ${
                  followed ? "bg-amber-100" : r.playerId === viewerId ? "bg-blue-50 font-semibold" : ""
                }`}
              >
                <td className="px-1.5 py-0.5 text-gray-500">{r.rankThen}</td>
                <td className="px-1 py-0.5 text-[10px] font-bold whitespace-nowrap">
                  {moved > 0 && <span className="text-green-600">▲{moved}</span>}
                  {moved < 0 && <span className="text-red-600">▼{-moved}</span>}
                </td>
                <td className="px-1.5 py-0.5 whitespace-nowrap" title={r.name}>
                  {r.name}
                </td>
                <td className="px-1.5 py-0.5 text-right whitespace-nowrap">
                  <span className="font-semibold">{r.points}</span>
                  {r.delta > 0 && <span className="text-green-600 text-[10px] ml-1">+{r.delta}</span>}
                  {r.delta < 0 && <span className="text-red-600 text-[10px] ml-1">{r.delta}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Once Sunday night locks, Monday night is locked too. The four ways those
// two games can finish decide the week, so show that directly instead of
// making someone click through each pair.
function WeekWinnerMatrix({
  snf,
  mnf,
  games,
  picks,
  players,
  guessByPlayer,
  chosen,
  picksKnown,
}: {
  snf: schema.UIGame;
  mnf: schema.UIGame;
  games: schema.UIGame[];
  picks: schema.PickDoc[];
  players: schema.PlayerDoc[];
  guessByPlayer: Record<string, number>;
  chosen: { [gameId: string]: string };
  picksKnown: boolean;
}) {
  const picksByGame = new Map<string, schema.PickDoc[]>();
  picks.forEach((p) => {
    if (!picksByGame.has(p.gameId)) picksByGame.set(p.gameId, []);
    picksByGame.get(p.gameId)!.push(p);
  });
  const pointsIf = (g: schema.UIGame, team: string) => {
    const other = team === g.awayTeam ? g.homeTeam : g.awayTeam;
    const losers = (picksByGame.get(g.id) || []).filter((p) => p.pickedTeam === other).length;
    return playoffPoints(losers, g.playoffMultiplier || 1);
  };

  const active = players.filter((p) => !p.removedFromLeague);
  const skip = new Set([snf.id, mnf.id]);
  const gameById = new Map(games.map((g) => [g.id, g]));
  const base = new Map<string, number>();
  active.forEach((p) => {
    let total = 0;
    picks
      .filter((pk) => pk.playerId === p.id && !skip.has(pk.gameId))
      .forEach((pk) => {
        const g = gameById.get(pk.gameId);
        const called = g ? chosen[g.id] : undefined;
        const actual = g?.result?.winner;
        if (called && called !== actual && g) {
          if (pk.pickedTeam === called) total += pointsIf(g, called);
        } else {
          total += pk.pointsAwarded || 0;
        }
      });
    base.set(p.id, total);
  });

  const leadersFor = (snfWinner: string, mnfWinner: string) => {
    const totals = new Map(base);
    ([
      [snf, snfWinner],
      [mnf, mnfWinner],
    ] as [schema.UIGame, string][]).forEach(([g, winner]) => {
      const pts = pointsIf(g, winner);
      (picksByGame.get(g.id) || []).forEach((p) => {
        if (p.pickedTeam === winner) totals.set(p.playerId, (totals.get(p.playerId) || 0) + pts);
      });
    });
    let best = -1;
    let ids: string[] = [];
    active.forEach((p) => {
      const pts = totals.get(p.id) || 0;
      if (pts > best) {
        best = pts;
        ids = [p.id];
      } else if (pts === best) ids.push(p.id);
    });
    const leaders = ids
      .map((id) => ({
        id,
        name: active.find((p) => p.id === id)?.name || "Unknown",
        guess: guessByPlayer[id],
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { leaders, points: best };
  };

  const usingFillIns = games.some(
    (g) => g.id !== snf.id && g.id !== mnf.id && !!chosen[g.id] && chosen[g.id] !== g.result?.winner
  );
  const snfTeams = [snf.awayTeam, snf.homeTeam];
  const mnfTeams = [mnf.awayTeam, mnf.homeTeam];

  const snfWinner = snf.result?.winner;
  const columnIrrelevant = (team: string) => !!snf.result && snfWinner !== team;

  const headerTeam = (team: string, actual: string | undefined, dimmed = false) => {
    const colors = getTeamColor(team);
    const won = actual === team;
    return (
      <div
        key={team}
        className="px-1 py-2 text-sm font-bold text-center flex flex-col items-center justify-center"
        style={
          dimmed
            ? { background: "#e5e7eb", color: "#9ca3af" }
            : { background: colors.bg, color: colors.fg }
        }
      >
        <div>{team}</div>
        {won && <div className="text-[10px] font-semibold opacity-80">Final</div>}
      </div>
    );
  };

  return (
    <div className="border rounded bg-white overflow-hidden w-full">
      <div className="bg-gray-100 px-3 py-1.5 text-xs font-bold">
        Who wins the week
      </div>
      <p className="px-3 pt-2 pb-1 text-[10px] text-gray-500">
        Sunday night across the top, Monday night down the side.
      </p>
      <div className="grid grid-cols-[2.75rem_minmax(0,1fr)_minmax(0,1fr)]">
        <div />
        {snfTeams.map((team) => headerTeam(team, snfWinner, columnIrrelevant(team)))}
        {mnfTeams.map((mnfTeam) => (
          <React.Fragment key={mnfTeam}>
            {headerTeam(mnfTeam, mnf.result?.winner)}
            {snfTeams.map((snfTeam) => {
              const cell = leadersFor(snfTeam, mnfTeam);
              const tied = cell.leaders.length > 1;
              const irrelevant = columnIrrelevant(snfTeam);
              const decided = snfWinner === snfTeam && mnf.result?.winner === mnfTeam;
              return (
                <div
                  key={snfTeam}
                  className={`border-t border-l px-1.5 py-2 text-center min-w-0 ${
                    irrelevant ? "bg-gray-100 text-gray-400" : decided ? "bg-green-50" : ""
                  }`}
                >
                  <div className="flex flex-col items-stretch min-w-0 w-full">
                    {!picksKnown ? (
                      <div className="text-sm text-gray-400">—</div>
                    ) : cell.points > 0 ? (
                      <>
                        <div className={`text-[10px] mb-1 ${irrelevant ? "text-gray-400" : "text-gray-500"}`}>
                          {cell.points} pts{tied ? " · tie" : ""}
                        </div>
                        {cell.leaders.map((l, i) => (
                          <div
                            key={l.id}
                            className={`w-full min-w-0 ${tied && !irrelevant ? "text-amber-800" : ""} ${i > 0 ? "mt-1.5" : ""}`}
                          >
                            <div
                              className={`text-sm font-semibold leading-tight truncate text-center ${irrelevant ? "text-gray-400" : ""}`}
                              title={l.name}
                            >
                              {l.name}
                            </div>
                            {tied && (
                              <div className={`text-[10px] font-normal ${irrelevant ? "text-gray-400" : "text-gray-500"}`}>
                                Tiebreaker {l.guess ?? "—"}
                              </div>
                            )}
                          </div>
                        ))}
                      </>
                    ) : (
                      <div className="text-sm text-gray-400">—</div>
                    )}
                  </div>
                </div>
              );
            })}
          </React.Fragment>
        ))}
      </div>
      {!picksKnown && (
        <p className="px-3 py-1.5 text-[10px] text-gray-500 border-t">
          Sunday night and Monday night picks stay hidden until Sunday night kicks off.
        </p>
      )}
      {usingFillIns && picksKnown && (
        <p className="px-3 py-1.5 text-[10px] text-gray-500 border-t">
          Games you called yourself are counted as if that side won.
        </p>
      )}
    </div>
  );
}

// Each remaining game can go either way. A player can still win the week
// when at least one of those finishes leaves them tied for the most points.
// A tie game isn't one of the finishes: a tie scores nobody, same as the
// Sunday-night / Monday-night grid.
function whoCanStillWinWeek(
  playerIds: string[],
  base: number[],
  games: number[][][],
  breakTie: ((leaderIndexes: number[]) => number[] | null) | null
): { alive: Set<string>; ways: number } {
  const n = playerIds.length;
  const alive = new Array<boolean>(n).fill(false);
  let found = 0;
  let ways = 0;
  const scores = base.slice();
  const near = (a: number, b: number) => Math.abs(a - b) < 0.001;

  const mark = () => {
    ways += 1;
    let best = -Infinity;
    for (let i = 0; i < n; i++) if (scores[i] > best) best = scores[i];
    const leaders: number[] = [];
    for (let i = 0; i < n; i++) if (near(scores[i], best)) leaders.push(i);
    let winners = leaders;
    if (leaders.length > 1 && breakTie) {
      const broken = breakTie(leaders);
      if (broken && broken.length > 0) winners = broken;
    }
    for (const i of winners) {
      if (!alive[i]) {
        alive[i] = true;
        found += 1;
      }
    }
  };

  const walk = (gameIndex: number) => {
    if (found === n) return;
    if (gameIndex === games.length) {
      mark();
      return;
    }
    for (const delta of games[gameIndex]) {
      for (let i = 0; i < n; i++) scores[i] += delta[i];
      walk(gameIndex + 1);
      for (let i = 0; i < n; i++) scores[i] -= delta[i];
      if (found === n) return;
    }
  };

  if (games.length === 0) mark();
  else walk(0);

  const ids = new Set<string>();
  playerIds.forEach((id, i) => {
    if (alive[i]) ids.add(id);
  });
  return { alive: ids, ways };
}

function WhoCanStillWin({
  players,
  alive,
  gamesLeft,
  ways,
  gamesStillHidden,
  answerKnown,
  questionSet,
  viewerId,
}: {
  players: schema.PlayerDoc[];
  alive: Set<string>;
  gamesLeft: number;
  ways: number;
  gamesStillHidden: number;
  answerKnown: boolean;
  questionSet: boolean;
  viewerId: string | null;
}) {
  const living = players.filter((p) => alive.has(p.id));
  const out = players.filter((p) => !alive.has(p.id));
  const weekFinal = gamesLeft === 0 && gamesStillHidden === 0;
  const waitingOnLocks = gamesLeft === 0 && gamesStillHidden > 0;

  return (
    <div className="border rounded bg-white overflow-hidden mb-4 max-w-3xl">
      <div className="bg-gray-100 px-3 py-1.5 text-xs font-bold">Who can still win the week</div>
      <div className="p-3">
        {waitingOnLocks ? (
          <p className="text-sm text-gray-600">
            Picks for the games still open aren't visible yet, so this can't say who's out.
          </p>
        ) : weekFinal ? (
          <p className="text-sm">
            {living.length === 1
              ? `${living[0]?.name} won the week.`
              : `${living.map((p) => p.name).join(", ")} tied for the week.`}
          </p>
        ) : out.length === 0 ? (
          <p className="text-sm">Everyone can still win the week.</p>
        ) : (
          <>
            <p className="text-xs text-gray-500 mb-2">
              {living.length} of {players.length} still {living.length === 1 ? "wins" : "win"} the week in at least one of{" "}
              {ways.toLocaleString()} ways the {gamesLeft} remaining {gamesLeft === 1 ? "game" : "games"} can finish.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {living.map((p) => (
                <span
                  key={p.id}
                  className={`text-sm font-semibold px-2 py-0.5 rounded ${
                    p.id === viewerId ? "bg-blue-100 text-blue-900" : "bg-green-50 text-green-900"
                  }`}
                >
                  {p.name}
                </span>
              ))}
            </div>
            <p className="text-xs text-gray-400 mt-2">
              {gamesStillHidden > 0 ? "Out on the games that have locked: " : "Out: "}
              {out.map((p) => p.name).join(", ")}
            </p>
          </>
        )}
        {gamesStillHidden > 0 && !waitingOnLocks && (
          <p className="text-xs text-gray-500 mt-2">
            {gamesStillHidden} {gamesStillHidden === 1 ? "game hasn't" : "games haven't"} locked. Those picks aren't in
            this, so someone listed as out can still get back in.
          </p>
        )}
        {!weekFinal && !waitingOnLocks && (
          <p className="text-xs text-gray-400 mt-2">
            {answerKnown
              ? "The tiebreaker answer is in, so a tie for the lead goes to the closest guess."
              : questionSet
                ? "A tie for the lead still counts. The tiebreaker answer isn't in yet."
                : "A tie for the lead still counts. No tiebreaker question is set for this week."}
          </p>
        )}
      </div>
    </div>
  );
}

export function WhatIfScreen({ includeUnlocked = false }: { includeUnlocked?: boolean }) {
  const {
    leagueId,
    playerId,
    games,
    players,
    standings,
    currentWeek,
    setCurrentWeek,
    league,
    loading,
    isCommissioner,
    tiebreakerQuestion,
    tiebreakerAnswer,
    tiebreakerRule,
  } = useLeague();
  const now = useNow();
  const [picks, setPicks] = useState<schema.PickDoc[]>([]);
  const [guessByPlayer, setGuessByPlayer] = useState<Record<string, number>>({});
  const [loadingPicks, setLoadingPicks] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<{ [gameId: string]: string }>({});
  const [followedId, setFollowedId] = useState<string | null>(null);

  // Changes once, when a game's lock time passes, not on every live score tick.
  const earlyLockKey = games
    .filter((g) => !g.isLocked && !g.isManuallyLocked && isPastLock(g, games, now))
    .map((g) => g.id)
    .sort()
    .join(",");
  const rosterKey = players
    .filter((p) => !p.removedFromLeague)
    .map((p) => p.id)
    .sort()
    .join(",");

  React.useEffect(() => {
    if (!leagueId || !playerId) return;
    setLoadingPicks(true);
    setLoadError(null);
    setChosen({});
    setFollowedId(null);
    setGuessByPlayer({});
    const picksPromise =
      includeUnlocked || isCommissioner
        ? firebaseUtils.getAllPicksForWeek(leagueId, currentWeek)
        : firebaseUtils.getVisiblePicksForWeek(leagueId, currentWeek, playerId);
    const guessesPromise =
      includeUnlocked || isCommissioner
        ? firebaseUtils.getAllTiebreakerGuessesForWeek(leagueId, currentWeek)
        : firebaseUtils.getVisibleTiebreakerGuessesForWeek(leagueId, currentWeek, playerId);
    Promise.all([picksPromise, guessesPromise])
      .then(async ([picksData, guesses]) => {
        let merged = picksData;
        // Monday night locks when Sunday night kicks off, before the lock
        // job has necessarily marked those picks public. Read them by id.
        if (!includeUnlocked && !isCommissioner) {
          const roster = players.filter((p) => !p.removedFromLeague);
          const closedEarly = games.filter(
            (g) => !g.isLocked && !g.isManuallyLocked && isPastLock(g, games, new Date())
          );
          const ids = closedEarly.flatMap((g) => roster.map((p) => `${p.id}_${g.id}`));
          if (ids.length > 0) {
            const extra = await firebaseUtils.getPicksByIds(leagueId, ids);
            const byId = new Map(picksData.map((p) => [p.id, p]));
            extra.forEach((p) => byId.set(p.id, p));
            merged = Array.from(byId.values());
          }
        }
        setPicks(merged);
        const byPlayer: Record<string, number> = {};
        guesses.forEach((g) => {
          byPlayer[g.playerId] = g.guess;
        });
        setGuessByPlayer(byPlayer);
      })
      .catch((err) => setLoadError(`Failed to load picks: ${err}`))
      .finally(() => setLoadingPicks(false));
  }, [leagueId, playerId, currentWeek, includeUnlocked, isCommissioner, earlyLockKey, rosterKey]);

  const pendingGames = games
    .filter((g) => {
      if (g.result) return false;
      if (includeUnlocked) return true;
      // A future game stays off this list until it is marked locked or its
      // own kickoff passes. Otherwise the pick counts give the game away.
      return picksRevealed(g, now);
    })
    .sort((a, b) => a.order - b.order);
  // Commissioner can also flip games that already have a result. That choice
  // stays in this browser; the stored result is left alone.
  const editableGames = (
    includeUnlocked ? games : pendingGames
  ).slice().sort((a, b) => a.order - b.order);

  const picksByGame = new Map<string, schema.PickDoc[]>();
  picks.forEach((p) => {
    if (!picksByGame.has(p.gameId)) picksByGame.set(p.gameId, []);
    picksByGame.get(p.gameId)!.push(p);
  });
  const countFor = (gameId: string, team: string) =>
    (picksByGame.get(gameId) || []).filter((p) => p.pickedTeam === team).length;
  // Contrarian scoring: each correct picker gets one point per player who
  // picked the other side.
  const pointsIfWins = (g: schema.UIGame, team: string) => {
    const other = team === g.awayTeam ? g.homeTeam : g.awayTeam;
    return playoffPoints(countFor(g.id, other), g.playoffMultiplier || 1);
  };

  const extraByPlayer = new Map<string, number>();
  const addExtra = (playerId: string, pts: number) => {
    if (!pts) return;
    extraByPlayer.set(playerId, (extraByPlayer.get(playerId) || 0) + pts);
  };
  editableGames.forEach((g) => {
    const winner = chosen[g.id];
    if (!winner) return;
    const actual = g.result?.winner;
    // Leaving a final game on its real winner changes nothing. The points
    // are already in the "now" column.
    if (actual && winner === actual) return;
    if (actual && actual !== "TIE") {
      (picksByGame.get(g.id) || []).forEach((p) => addExtra(p.playerId, -(p.pointsAwarded || 0)));
    }
    const pts = pointsIfWins(g, winner);
    (picksByGame.get(g.id) || []).forEach((p) => {
      if (p.pickedTeam === winner) addExtra(p.playerId, pts);
    });
  });

  const activePlayers = players.filter((p) => !p.removedFromLeague);
  const weekNow = (id: string) =>
    picks.filter((p) => p.playerId === id).reduce((sum, p) => sum + (p.pointsAwarded || 0), 0);

  const weekRows = rankRows(
    activePlayers.map((p) => {
      const nowPts = weekNow(p.id);
      return { playerId: p.id, name: p.name, now: nowPts, then: nowPts + (extraByPlayer.get(p.id) || 0) };
    })
  );
  const seasonRows = rankRows(
    standings
      .filter((s) => activePlayers.some((p) => p.id === s.playerId))
      .map((s) => ({
        playerId: s.playerId,
        name: s.playerName,
        now: s.totalPoints,
        then: s.totalPoints + (extraByPlayer.get(s.playerId) || 0),
      }))
  );

  const pickedCount = editableGames.filter((g) => {
    const winner = chosen[g.id];
    return !!winner && winner !== g.result?.winner;
  }).length;

  const pendingKey = pendingGames.map((g) => g.id).join(",");
  const stillInIt = useMemo(() => {
    const ids = activePlayers.map((p) => p.id);
    const openIds = new Set(pendingKey ? pendingKey.split(",") : []);
    const base = ids.map((id) =>
      picks
        .filter((p) => p.playerId === id && !openIds.has(p.gameId))
        .reduce((sum, p) => sum + (p.pointsAwarded || 0), 0)
    );
    const indexOf = new Map(ids.map((id, i) => [id, i]));
    let skipped = 0;
    const branches: number[][][] = [];
    pendingGames.forEach((g) => {
      const gamePicks = picks.filter((p) => p.gameId === g.id);
      if (gamePicks.length === 0) {
        skipped += 1;
        return;
      }
      const awayPts = pointsIfWins(g, g.awayTeam);
      const homePts = pointsIfWins(g, g.homeTeam);
      const away = new Array<number>(ids.length).fill(0);
      const home = new Array<number>(ids.length).fill(0);
      gamePicks.forEach((p) => {
        const i = indexOf.get(p.playerId);
        if (i === undefined) return;
        if (p.pickedTeam === g.awayTeam) away[i] = awayPts;
        else if (p.pickedTeam === g.homeTeam) home[i] = homePts;
      });
      branches.push([away, home]);
    });
    const answerKnown = tiebreakerAnswer !== null && !!tiebreakerRule;
    const breakTie =
      !answerKnown || !tiebreakerRule || tiebreakerAnswer === null
        ? null
        : (leaderIndexes: number[]) => {
            const leaderIds = leaderIndexes.map((i) => ids[i]);
            if (leaderIds.some((id) => guessByPlayer[id] === undefined)) return null;
            const guessMap = new Map(leaderIds.map((id) => [id, guessByPlayer[id]]));
            const winners = firebaseUtils.winningTiebreakerPlayerIds(
              leaderIds,
              guessMap,
              tiebreakerAnswer,
              tiebreakerRule
            );
            if (winners.length === 0) return null;
            const winnerSet = new Set(winners);
            return leaderIndexes.filter((i) => winnerSet.has(ids[i]));
          };
    const result = whoCanStillWinWeek(ids, base, branches, breakTie);
    return {
      alive: result.alive,
      ways: result.ways * 2 ** skipped,
      gamesLeft: pendingGames.length,
    };
    // pendingKey stands in for the open games; pointsIfWins only depends on those picks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rosterKey, pendingKey, picks, guessByPlayer, tiebreakerAnswer, tiebreakerRule]);

  const gamesStillHidden = games.filter(
    (g) => !g.result && !pendingGames.some((p) => p.id === g.id)
  ).length;

  const { snf, mnf } = primetimeGames(games);
  // Once every other game is final, or the viewer has called those games,
  // Sunday night and Monday night are the only two left.
  const othersDecided =
    !!snf &&
    !!mnf &&
    games.every((g) => g.id === snf.id || g.id === mnf.id || !!g.result || !!chosen[g.id]);
  const showWeekMatrix = !!snf && !!mnf && !mnf.result && othersDecided;
  const primetimeWaiting =
    showWeekMatrix && snf && mnf
      ? [snf, mnf].filter((g) => !editableGames.some((item) => item.id === g.id))
      : [];
  const primetimePicksKnown =
    includeUnlocked ||
    isCommissioner ||
    (!!snf && !!mnf && picksRevealed(snf, now) && picksRevealed(mnf, now));

  // Clicking a player fills every open game with that player's own pick, so
  // they can see where a win-out would leave them. Clicking them again clears it.
  const followPlayer = (id: string) => {
    if (followedId === id) {
      setFollowedId(null);
      setChosen({});
      return;
    }
    const next: { [gameId: string]: string } = {};
    pendingGames.forEach((g) => {
      const pick = (picksByGame.get(g.id) || []).find((p) => p.playerId === id);
      if (pick) next[g.id] = pick.pickedTeam;
    });
    setFollowedId(id);
    setChosen(next);
  };

  return (
    <div className="p-4">
      <WeekSelector currentWeek={currentWeek} officialWeek={league?.currentWeek} onChange={setCurrentWeek} />
      <h2 className="text-2xl font-bold mb-1">{includeUnlocked ? "Commissioner What If?" : "What If?"}</h2>
      <p className="text-sm text-gray-600 mb-4">
        {includeUnlocked
          ? "Private to you: flip any game, including ones that are already final. Nothing is saved."
          : "Pick a winner for any game that's locked but not final to see where everyone would land. Just for you — nothing is saved."}
      </p>
      {loading || loadingPicks ? (
        <div className="text-sm text-gray-600">Loading...</div>
      ) : loadError ? (
        <div className="text-sm text-red-600">{loadError}</div>
      ) : (
        <>
        <WhoCanStillWin
          players={activePlayers}
          alive={stillInIt.alive}
          gamesLeft={stillInIt.gamesLeft}
          ways={stillInIt.ways}
          gamesStillHidden={gamesStillHidden}
          answerKnown={tiebreakerAnswer !== null && !!tiebreakerRule}
          questionSet={!!tiebreakerQuestion}
          viewerId={playerId}
        />
        <div className="grid grid-cols-[auto_20rem_auto] gap-3 items-start w-max max-w-full">
          <WhatIfTable
            title={`Week ${currentWeek}`}
            rows={weekRows}
            viewerId={playerId}
            followedId={followedId}
            onFollow={followPlayer}
          />

          <div className="flex flex-col gap-3 min-w-0">
          {(editableGames.length > 0 || !showWeekMatrix) && (
          <div className="border rounded bg-white overflow-hidden">
            <div className="bg-gray-100 px-2 py-1.5 text-xs font-bold flex items-center justify-between">
              <span>{includeUnlocked ? "All games" : "Locked games"}</span>
              {pickedCount > 0 && (
                <button
                  onClick={() => {
                    setChosen({});
                    setFollowedId(null);
                  }}
                  className="font-semibold text-blue-600 hover:underline"
                >
                  Reset
                </button>
              )}
            </div>
            {editableGames.length === 0 ? (
              <p className="p-3 text-xs text-gray-500">
                {includeUnlocked
                  ? "No games this week."
                  : "No games are in progress right now. Games show up here once they lock at kickoff, until they go final."}
              </p>
            ) : (
              <div className="divide-y">
                {editableGames.map((g) => (
                  <div key={g.id} className="p-2">
                    <div className="text-[10px] text-gray-500 mb-1 text-center">
                      {g.result
                        ? chosen[g.id] && chosen[g.id] !== g.result.winner
                          ? `What if · ${chosen[g.id]} (final was ${g.result.winner === "TIE" ? "a tie" : g.result.winner})`
                          : `Final · ${g.result.winner === "TIE" ? "Tie" : g.result.winner}`
                        : g.live
                        ? `Live · ${g.awayTeam} ${g.live.awayScore}–${g.live.homeScore} ${g.homeTeam}${
                            g.live.detail ? ` · ${g.live.detail}` : ""
                          }`
                        : g.gameTime
                        ? formatKickoff(new Date(g.gameTime))
                        : "Locked"}
                    </div>
                    <div className="flex gap-1.5">
                      {[g.awayTeam, g.homeTeam].map((team) => {
                        const actualWinner =
                          g.result && g.result.winner !== "TIE" ? g.result.winner : undefined;
                        const selected = (chosen[g.id] || actualWinner) === team;
                        const colors = getTeamColor(team);
                        return (
                          <button
                            key={team}
                            onClick={() => {
                              setFollowedId(null);
                              setChosen((prev) => {
                                const next = { ...prev };
                                if (selected) delete next[g.id];
                                else next[g.id] = team;
                                return next;
                              });
                            }}
                            className="flex-1 rounded py-1.5 px-1 text-center border-2 transition"
                            style={{
                              background: selected ? colors.bg : "#f3f4f6",
                              color: selected ? colors.fg : "#374151",
                              borderColor: selected ? "#16a34a" : "transparent",
                            }}
                          >
                            <div className="text-sm font-bold leading-tight">{team}</div>
                            <div className="text-[10px] leading-tight opacity-90">
                              {countFor(g.id, team)} picked · +{pointsIfWins(g, team)} each
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          )}
          {primetimeWaiting.length > 0 && (
            <div className="border rounded bg-white overflow-hidden divide-y">
              {primetimeWaiting.map((g) => (
                <div key={g.id} className="p-2 text-center">
                  <div className="text-[10px] text-gray-500 mb-0.5">
                    {g.gameTime ? formatKickoff(new Date(g.gameTime)) : "Time TBD"}
                  </div>
                  <div className="text-sm font-bold">
                    {g.awayTeam} @ {g.homeTeam}
                  </div>
                </div>
              ))}
            </div>
          )}
          {showWeekMatrix && snf && mnf && (
            <WeekWinnerMatrix
              snf={snf}
              mnf={mnf}
              games={games}
              picks={picks}
              players={players}
              guessByPlayer={guessByPlayer}
              chosen={chosen}
              picksKnown={primetimePicksKnown}
            />
          )}
          </div>

          <WhatIfTable
            title="Season"
            rows={seasonRows}
            viewerId={playerId}
            followedId={followedId}
            onFollow={followPlayer}
          />
        </div>
        </>
      )}
    </div>
  );
}

type StandingsSort =
  | { column: "season" }
  | { column: "total"; dir: "desc" | "asc" }
  | { column: "week"; week: number; dir: "desc" | "asc" };

type WeekScoreCache = {
  week: number;
  gameCount: number | null;
  gamesFinal: number | null;
  scores: { playerId: string; gamesCorrect: number; pointsAfterMultiplier: number }[];
};

export function StandingsScreen() {
  const { leagueId, playerId, standings, league, loading } = useLeague();
  // One saved sheet per week, not every pick. Opening this page used to
  // read the whole season of games and picks, which is what used up the
  // daily Firestore allowance on Sundays.
  const [weekScores, setWeekScores] = useState<WeekScoreCache[]>([]);
  const [tiebreakersByWeek, setTiebreakersByWeek] = useState<
    Map<number, schema.WeeklyTiebreakerDoc>
  >(new Map());
  const [loadingGrid, setLoadingGrid] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Default is season rank (the cached standings order). Clicking Total or
  // a week header re-sorts the rows by that column; clicking Rank returns
  // to season order. Rank numbers themselves stay season rank so you can
  // still see overall place after reordering by a week.
  const [sort, setSort] = useState<StandingsSort>({ column: "season" });
  const [tiebreakersOpen, setTiebreakersOpen] = useState(false);

  React.useEffect(() => {
    if (!leagueId || !playerId || !league) return;
    setLoadingGrid(true);
    setLoadError(null);
    const through = Math.min(18, Math.max(1, league.currentWeek || 1));
    const weeksToLoad = Array.from({ length: through }, (_, i) => i + 1);
    (async () => {
      try {
        const [scoreDocs, tiebreakerDocs] = await Promise.all([
          Promise.all(weeksToLoad.map((w) => firebaseUtils.getWeeklyScoreDoc(leagueId, w))),
          Promise.all(weeksToLoad.map((w) => firebaseUtils.getWeeklyTiebreaker(leagueId, w))),
        ]);
        setWeekScores(
          weeksToLoad.flatMap((w, i) => {
            const doc = scoreDocs[i];
            if (!doc) return [];
            return [
              {
                week: w,
                gameCount: doc.gameCount ?? null,
                gamesFinal: doc.gamesFinal ?? null,
                scores: doc.scores,
              },
            ];
          })
        );
        const tbMap = new Map<number, schema.WeeklyTiebreakerDoc>();
        weeksToLoad.forEach((w, i) => {
          const tb = tiebreakerDocs[i];
          if (tb) tbMap.set(w, tb);
        });
        setTiebreakersByWeek(tbMap);
      } catch (err) {
        setLoadError(`Failed to load standings: ${err}`);
      } finally {
        setLoadingGrid(false);
      }
    })();
  }, [leagueId, playerId, league?.currentWeek]);

  if (loading || loadingGrid) return <div className="p-4">Loading...</div>;
  if (loadError) return <div className="p-4 text-red-600 text-sm">{loadError}</div>;

  // Always the 18-week regular season. Future weeks stay blank until a
  // score sheet exists, which is the same "—" the pick-by-pick grid showed.
  const weeks = Array.from({ length: 18 }, (_, i) => i + 1);

  const pointsByPlayerWeek = new Map<string, Map<number, number>>();
  const correctByPlayerWeek = new Map<string, Map<number, number>>();
  weekScores.forEach((sheet) => {
    sheet.scores.forEach((row) => {
      if (!pointsByPlayerWeek.has(row.playerId)) pointsByPlayerWeek.set(row.playerId, new Map());
      pointsByPlayerWeek.get(row.playerId)!.set(sheet.week, row.pointsAfterMultiplier || 0);
      if (!correctByPlayerWeek.has(row.playerId)) correctByPlayerWeek.set(row.playerId, new Map());
      correctByPlayerWeek.get(row.playerId)!.set(sheet.week, row.gamesCorrect || 0);
    });
  });

  // A week pays out once every game is final. Sheets written before we
  // stored that count are finished once the league has moved past them.
  const weekIsComplete = (w: number) => {
    const sheet = weekScores.find((s) => s.week === w);
    if (!sheet) return false;
    if (sheet.gameCount && sheet.gameCount > 0 && sheet.gamesFinal === sheet.gameCount) return true;
    return sheet.gameCount == null && !!league && w < league.currentWeek;
  };

  // Weekly winnings: whoever had the most points that week wins the
  // payout. A genuine points TIE gets broken by that week's tiebreaker —
  // only if the tiebreaker hasn't actually been resolved yet (no answer
  // recorded) does it fall back to an even split, and even then only
  // among players who are BOTH tied on points AND (if they guessed)
  // matched by the tiebreaker's own resolution.
  const weeklyWinningsByPlayer = new Map<string, number>();
  // Weeks where a points tie was broken. Both leaders stay highlighted;
  // the asterisk marks who the tiebreaker paid.
  const tiebreakWinWeeks = new Set<string>();
  if (league?.regularSeasonWeeklyPayout) {
    weeks.forEach((w) => {
      if (!weekIsComplete(w)) return;

      let maxPts = 0;
      let leaders: string[] = [];
      pointsByPlayerWeek.forEach((weekMap, playerId) => {
        const pts = weekMap.get(w);
        if (pts === undefined) return;
        if (pts > maxPts) {
          maxPts = pts;
          leaders = [playerId];
        } else if (pts === maxPts && pts > 0) {
          leaders.push(playerId);
        }
      });
      if (maxPts === 0 || leaders.length === 0) return;

      let payoutTo = leaders;
      if (leaders.length > 1) {
        const tb = tiebreakersByWeek.get(w);
        const resolved = tb?.resolvedWinnerIds;
        if (resolved && resolved.length > 0) {
          // Only trust the resolution for players actually tied on points —
          // resolvedWinnerIds could in principle include someone outside
          // this particular points-tie if the tiebreaker doc's stale.
          const stillTied = resolved.filter((id) => leaders.includes(id));
          if (stillTied.length > 0) {
            payoutTo = stillTied;
            stillTied.forEach((id) => tiebreakWinWeeks.add(`${id}:${w}`));
          }
        }
        // No recorded/resolved tiebreaker for this week — fall back to
        // splitting evenly among the points-tied leaders, same as before.
      }

      const share = league.regularSeasonWeeklyPayout! / payoutTo.length;
      payoutTo.forEach((pid) => {
        weeklyWinningsByPlayer.set(pid, (weeklyWinningsByPlayer.get(pid) || 0) + share);
      });
    });
  }

  // Season winnings only appear once the regular season has actually
  // finished (every Week 18 game final) — showing "1st/2nd/3rd get paid
  // this much" while the season's still in progress implies a result that
  // hasn't actually happened yet. Standings/rank stay live throughout;
  // it's specifically the $ payout that waits.
  const seasonComplete = weekIsComplete(18);

  const seasonWinningsByPlayer = new Map<string, number>();
  if (seasonComplete && league?.regularSeasonPayouts) {
    standings.forEach((s) => {
      if (s.rank >= 1 && s.rank <= 5) {
        const amount = league.regularSeasonPayouts![s.rank - 1];
        if (amount) seasonWinningsByPlayer.set(s.playerId, amount);
      }
    });
  }
  // DFL — whoever's in last place once the season's actually over. Can be
  // negative (a penalty they owe, subtracted from their total) or positive
  // (a consolation prize), per however the commissioner entered it.
  if (seasonComplete && league?.regularSeasonDflAmount && standings.length > 0) {
    const lastPlace = standings[standings.length - 1];
    seasonWinningsByPlayer.set(
      lastPlace.playerId,
      (seasonWinningsByPlayer.get(lastPlace.playerId) || 0) + league.regularSeasonDflAmount
    );
  }

  const totalWinnings = (playerId: string) =>
    (weeklyWinningsByPlayer.get(playerId) || 0) + (seasonWinningsByPlayer.get(playerId) || 0);

  const clickSort = (next: StandingsSort) => {
    setSort((prev) => {
      if (next.column === "season") return { column: "season" };
      if (next.column === "total" && prev.column === "total") {
        return { column: "total", dir: prev.dir === "desc" ? "asc" : "desc" };
      }
      if (next.column === "week" && prev.column === "week" && prev.week === next.week) {
        return { column: "week", week: next.week, dir: prev.dir === "desc" ? "asc" : "desc" };
      }
      return next;
    });
  };

  const sortedStandings = [...standings].sort((a, b) => {
    const byRank = a.rank - b.rank;
    if (sort.column === "season") return byRank;

    const dir = sort.dir === "desc" ? -1 : 1;
    if (sort.column === "total") {
      if (a.totalPoints !== b.totalPoints) return (a.totalPoints - b.totalPoints) * dir;
      return byRank;
    }

    const aPts = pointsByPlayerWeek.get(a.playerId)?.get(sort.week);
    const bPts = pointsByPlayerWeek.get(b.playerId)?.get(sort.week);
    if (aPts === undefined && bPts === undefined) return byRank;
    if (aPts === undefined) return 1;
    if (bPts === undefined) return -1;
    if (aPts !== bPts) return (aPts - bPts) * dir;
    return byRank;
  });

  const sortMark = (active: boolean, dir?: "desc" | "asc") =>
    active ? (dir === "asc" ? " ▲" : " ▼") : "";

  // The raw weekly-high score per week, regardless of tiebreaker resolution —
  // this is a "who scored the most this week" visual, separate from (and
  // simpler than) the $ payout logic above, which can differ in a genuine tie.
  const maxPointsByWeek = new Map<number, number>();
  weeks.forEach((w) => {
    let max = 0;
    pointsByPlayerWeek.forEach((weekMap) => {
      const pts = weekMap.get(w);
      if (pts !== undefined && pts > max) max = pts;
    });
    if (max > 0) maxPointsByWeek.set(w, max);
  });

  return (
    <div className="p-4">
      <h2 className="text-2xl font-bold mb-1">Standings</h2>
      <p className="text-xs text-gray-500 mb-2">
        Tap Total or a week to sort. Rank is always season place.
      </p>
      {league?.regularSeasonPayouts && !seasonComplete && (
        <p className="text-xs text-gray-500 mb-2">
          Season-long payouts aren't awarded until Week 18 finishes — weekly winnings still show as
          each week wraps up.
        </p>
      )}
      {tiebreakWinWeeks.size > 0 && (
        <p className="text-xs text-gray-500 mb-4">* won on tiebreaker</p>
      )}

      <div className="overflow-x-auto max-w-full">
        <table className="border-collapse text-sm w-max">
          <thead>
            <tr className="border-b-2">
              <th className="text-left py-2 pr-2 sticky left-0 z-10 bg-white w-16">
                <button
                  type="button"
                  onClick={() => clickSort({ column: "season" })}
                  className={`whitespace-nowrap font-bold ${
                    sort.column === "season" ? "text-black" : "text-gray-600 hover:text-black"
                  }`}
                >
                  Rank{sort.column === "season" ? " ▼" : ""}
                </button>
              </th>
              <th className="text-left py-2 pr-3 sticky left-16 z-10 bg-white w-36 md:w-auto">Player</th>
              <th className="text-center py-2 px-3 font-bold border-l-2 border-r-2">
                <button
                  type="button"
                  onClick={() => clickSort({ column: "total", dir: "desc" })}
                  className={`whitespace-nowrap ${
                    sort.column === "total" ? "text-black" : "hover:text-black"
                  }`}
                >
                  Total{sortMark(sort.column === "total", sort.column === "total" ? sort.dir : undefined)}
                </button>
              </th>
              {weeks.map((w) => (
                <th key={w} className="text-center py-2 px-2 font-semibold text-gray-600 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => clickSort({ column: "week", week: w, dir: "desc" })}
                    className={`whitespace-nowrap ${
                      sort.column === "week" && sort.week === w
                        ? "text-black font-bold"
                        : "hover:text-black"
                    }`}
                  >
                    Wk {w}
                    {sortMark(
                      sort.column === "week" && sort.week === w,
                      sort.column === "week" && sort.week === w ? sort.dir : undefined
                    )}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedStandings.map((s) => {
              const weekMap = pointsByPlayerWeek.get(s.playerId);
              const correctMap = correctByPlayerWeek.get(s.playerId);
              const winnings = totalWinnings(s.playerId);
              return (
                <React.Fragment key={s.playerId}>
                  <tr className="bg-green-50">
                    <td className="py-2 pr-2 font-bold text-lg sticky left-0 z-10 bg-green-50 w-16">
                      {s.rank}
                    </td>
                    <td className="pt-2 pr-3 font-bold text-base sticky left-16 z-10 bg-green-50 w-36 md:w-auto">
                      {s.playerName}
                    </td>
                    <td className="text-center pt-2 px-3 font-bold text-lg border-l-2 border-r-2">
                      {s.totalPoints}
                    </td>
                    {weeks.map((w) => {
                      const pts = weekMap?.get(w);
                      const isWeeklyHigh = pts !== undefined && pts > 0 && pts === maxPointsByWeek.get(w);
                      const wonOnTiebreaker = tiebreakWinWeeks.has(`${s.playerId}:${w}`);
                      return (
                        <td
                          key={w}
                          className={`text-center pt-2 px-2 font-semibold whitespace-nowrap ${
                            isWeeklyHigh ? "bg-yellow-100 text-yellow-800 rounded" : ""
                          }`}
                        >
                          {pts !== undefined ? pts : "—"}
                          {wonOnTiebreaker && <span title="Won on tiebreaker">*</span>}
                        </td>
                      );
                    })}
                  </tr>
                  <tr className="border-b-2 border-gray-200">
                    <td className="pb-2 pr-2 sticky left-0 z-10 bg-white w-16"></td>
                    <td className="pb-2 pr-3 text-xs text-gray-500 sticky left-16 z-10 bg-white">
                      {winnings > 0 ? `$${winnings.toLocaleString()} won` : ""}
                    </td>
                    <td className="text-center whitespace-nowrap pb-2 px-3 text-xs text-gray-500 border-l-2 border-r-2">
                      {s.totalCorrect} correct
                    </td>
                    {weeks.map((w) => (
                      <td key={w} className="text-center pb-2 px-2 text-xs text-gray-400">
                        {correctMap?.get(w) !== undefined ? correctMap.get(w) : ""}
                      </td>
                    ))}
                  </tr>
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-8 border rounded overflow-hidden">
        <button
          type="button"
          onClick={() => setTiebreakersOpen((open) => !open)}
          className="w-full flex items-center justify-between bg-gray-100 px-3 py-2 text-sm font-bold text-left"
        >
          <span>Tiebreakers</span>
          <span className="text-xs font-semibold text-gray-500">{tiebreakersOpen ? "Hide" : "Show"}</span>
        </button>
        {tiebreakersOpen && (
          <div className="p-3">
            <TiebreakerRecordScreen />
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// COMMISSIONER DASHBOARD - Enter results and manage league
// ============================================================================

// ============================================================================
// SCHEDULE MANAGER - Reorder games and set/edit kickoff times (commissioner only)
// ============================================================================
//
// The real NFL schedule isn't static: Sunday games can flex into primetime,
// and the last week or two of the season often has no real days/times until
// days before kickoff. Display/pick-sheet order is controlled by `order`,
// which is independent of `gameTime` — so a TBD game still has a definite
// position on the sheet even with no known kickoff. Reordering uses simple
// up/down buttons rather than drag-and-drop: it's more reliable on mobile
// touch, and a commissioner doing this occasionally doesn't need a drag
// gesture to get it right every time.

export function ScheduleManager() {
  const { games, currentWeek, reorderGames, updateGameSchedule, setManualLock } = useLeague();
  const [editingGameId, setEditingGameId] = useState<string | null>(null);
  const [draftTime, setDraftTime] = useState("");
  const [draftTBD, setDraftTBD] = useState(false);

  const moveGame = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= games.length) return;
    const reordered = [...games];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);
    reorderGames(reordered.map((g) => g.id));
  };

  const startEditingTime = (game: (typeof games)[number]) => {
    setEditingGameId(game.id);
    setDraftTBD(game.timeTBD);
    setDraftTime(
      game.gameTime ? new Date(game.gameTime).toISOString().slice(0, 16) : ""
    );
  };

  const saveTime = async (gameId: string) => {
    if (draftTBD) {
      await updateGameSchedule(gameId, null, true);
    } else if (draftTime) {
      await updateGameSchedule(gameId, new Date(draftTime), false);
    }
    setEditingGameId(null);
  };

  return (
    <div className="mb-8 border p-4 rounded bg-gray-50">
      <h3 className="text-lg font-bold mb-1">{weekLabel(currentWeek)} Schedule</h3>
      <p className="text-sm text-gray-600 mb-4">
        Reorder games with the arrows, or set/edit a kickoff time. Games can stay
        "Time TBD" — they'll still hold their position on the pick sheet.
      </p>

      <div className="space-y-2">
        {games.map((game, index) => (
          <div key={game.id} className="border rounded bg-white p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex flex-col">
                  <button
                    onClick={() => moveGame(index, -1)}
                    disabled={index === 0}
                    className="text-xs px-2 py-0.5 border rounded disabled:opacity-30"
                    aria-label="Move up"
                  >
                    ▲
                  </button>
                  <button
                    onClick={() => moveGame(index, 1)}
                    disabled={index === games.length - 1}
                    className="text-xs px-2 py-0.5 border rounded disabled:opacity-30"
                    aria-label="Move down"
                  >
                    ▼
                  </button>
                </div>
                <div>
                  <div className="text-sm font-semibold">
                    {game.awayTeam} @ {game.homeTeam}
                  </div>
                  <div className="text-xs text-gray-600">
                    {game.timeTBD
                      ? "Time TBD"
                      : game.gameTime
                      ? formatKickoff(new Date(game.gameTime))
                      : "Time TBD"}
                    {game.isManuallyLocked && (
                      <span className="ml-2 text-red-600 font-medium">Manually locked</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {editingGameId !== game.id && (
                  <button
                    onClick={() => startEditingTime(game)}
                    className="text-xs text-blue-600 font-medium"
                  >
                    Edit time
                  </button>
                )}
                {game.timeTBD && (
                  <button
                    onClick={() => setManualLock(game.id, !game.isManuallyLocked)}
                    className="text-xs text-red-600 font-medium"
                  >
                    {game.isManuallyLocked ? "Unlock" : "Lock now"}
                  </button>
                )}
              </div>
            </div>

            {editingGameId === game.id && (
              <div className="mt-3 pt-3 border-t space-y-2">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={draftTBD}
                    onChange={(e) => setDraftTBD(e.target.checked)}
                  />
                  Time TBD (not yet announced)
                </label>
                {!draftTBD && (
                  <input
                    type="datetime-local"
                    value={draftTime}
                    onChange={(e) => setDraftTime(e.target.value)}
                    className="w-full border p-2 rounded text-sm"
                  />
                )}
                <div className="flex gap-2">
                  <button
                    onClick={() => saveTime(game.id)}
                    className="text-sm bg-green-500 hover:bg-green-600 text-white font-medium py-1 px-3 rounded"
                  >
                    Save
                  </button>
                  <button
                    onClick={() => setEditingGameId(null)}
                    className="text-sm bg-gray-200 hover:bg-gray-300 font-medium py-1 px-3 rounded"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function CommissionerDashboard() {
  const {
    games,
    players,
    currentWeek,
    loading,
    leagueId,
    league,
    setCurrentWeek,
    advanceToWeek,
    enterGameResult,
    tiebreakerQuestion,
    tiebreakerAnswer,
    tiebreakerRule: savedTiebreakerRule,
    tiebreakerLocked,
    setTiebreakerQuestion,
    setTiebreakerAnswer,
    lockTiebreaker,
    unlockTiebreaker,
    assignMissedPick,
    setLeagueMaxPlayers,
    setLeagueName,
    lockAllPassedKickoffGames,
    refreshGames,
  } = useLeague();
  const now = useNow();
  const [maxPlayersDraft, setMaxPlayersDraft] = useState<string>("");
  const [leagueNameDraft, setLeagueNameDraft] = useState<string>("");
  const [lockingAll, setLockingAll] = useState(false);
  const [lastLockResult, setLastLockResult] = useState<string | null>(null);
  const [slateBusy, setSlateBusy] = useState(false);
  const [slateNote, setSlateNote] = useState<string | null>(null);
  const [editingResultGameId, setEditingResultGameId] = useState<string | null>(null);
  const [savingResultGameId, setSavingResultGameId] = useState<string | null>(null);
  const [resultError, setResultError] = useState<string | null>(null);
  const [tiebreakerQ, setTiebreakerQ] = useState("");
  const [editingTiebreakerQuestion, setEditingTiebreakerQuestion] = useState(false);
  const [tiebreakerAnswerDraft, setTiebreakerAnswerDraft] = useState("");
  const [tiebreakerSaveError, setTiebreakerSaveError] = useState<string | null>(null);
  const [tiebreakerRule, setTiebreakerRule] = useState<"closest" | "closest_without_going_over">(
    "closest"
  );

  React.useEffect(() => {
    if (savedTiebreakerRule) setTiebreakerRule(savedTiebreakerRule);
    setEditingTiebreakerQuestion(false);
  }, [currentWeek, savedTiebreakerRule]);

  React.useEffect(() => {
    setTiebreakerAnswerDraft(
      tiebreakerAnswer === null || tiebreakerAnswer === undefined ? "" : String(tiebreakerAnswer)
    );
  }, [currentWeek, tiebreakerAnswer]);

  // Who has/hasn't picked each game, and who has/hasn't entered the
  // tiebreaker — commissioner-only data (players list has emails for the
  // per-game "copy contacts" reminder action). pickDetailsByGame keeps the
  // actual pick + whether it was wildcard-assigned, so an already-assigned
  // pick can be shown (and changed) rather than only ever tracking who's
  // picked at all.
  const [pickedByGame, setPickedByGame] = useState<{ [gameId: string]: Set<string> }>({});
  const [pickDetailsByGame, setPickDetailsByGame] = useState<{
    [gameId: string]: { [playerId: string]: { pickedTeam: string; isWildcard: boolean } };
  }>({});
  const [tiebreakerEnteredBy, setTiebreakerEnteredBy] = useState<Set<string>>(new Set());
  const [tiebreakerGuessValues, setTiebreakerGuessValues] = useState<{ [playerId: string]: number }>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [fillingGameId, setFillingGameId] = useState<string | null>(null);
  // Separate from the fill-in list on purpose. The people who already
  // picked are not on that list, so filling a blank can't overwrite them.
  const [changingGameId, setChangingGameId] = useState<string | null>(null);
  const [confirmChange, setConfirmChange] = useState<{
    gameId: string;
    playerId: string;
    from: string;
    to: string;
  } | null>(null);
  // Stays on the game after the click, so a bad change is still visible.
  const [changeLog, setChangeLog] = useState<
    { key: string; gameId: string; playerId: string; name: string; from: string | null; to: string }[]
  >([]);
  // Per-row UI state for the fill-in panel, keyed by `${gameId}_${playerId}`
  // — gives real feedback on click instead of the button silently doing
  // nothing until a page reload happened to show the result.
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [assignError, setAssignError] = useState<string | null>(null);

  const refreshPickedByGame = React.useCallback(async () => {
    if (!leagueId) return;
    const [allPicks, allGuesses] = await Promise.all([
      firebaseUtils.getAllPicksForWeek(leagueId, currentWeek),
      firebaseUtils.getAllTiebreakerGuessesForWeek(leagueId, currentWeek),
    ]);
    const byGame: { [gameId: string]: Set<string> } = {};
    const detailsByGame: {
      [gameId: string]: { [playerId: string]: { pickedTeam: string; isWildcard: boolean } };
    } = {};
    allPicks.forEach((p) => {
      if (!byGame[p.gameId]) byGame[p.gameId] = new Set();
      byGame[p.gameId].add(p.playerId);
      if (!detailsByGame[p.gameId]) detailsByGame[p.gameId] = {};
      detailsByGame[p.gameId][p.playerId] = { pickedTeam: p.pickedTeam, isWildcard: !!p.isWildcard };
    });
    setPickedByGame(byGame);
    setPickDetailsByGame(detailsByGame);
    setTiebreakerEnteredBy(new Set(allGuesses.map((g) => g.playerId)));
    const guessValues: { [playerId: string]: number } = {};
    allGuesses.forEach((g) => (guessValues[g.playerId] = g.guess));
    setTiebreakerGuessValues(guessValues);
  }, [leagueId, currentWeek]);

  React.useEffect(() => {
    refreshPickedByGame();
  }, [refreshPickedByGame]);

  // Wraps the context action with real per-row feedback: a "Saving…" state
  // while the write is in flight, a brief "✓ Saved" confirmation once the
  // refreshed data actually confirms it landed, and a visible error right
  // in this panel if it didn't — rather than the button appearing to do
  // nothing either way, which was the actual bug being fixed here.
  const handleAssignAndRefresh = async (
    gameId: string,
    forPlayerId: string,
    pickedTeam: string,
    previous: string | null
  ) => {
    const key = `${gameId}_${forPlayerId}`;
    setSavingKey(key);
    setAssignError(null);
    try {
      await assignMissedPick(gameId, forPlayerId, pickedTeam);
      await refreshPickedByGame();
      const name = players.find((p) => p.id === forPlayerId)?.name || forPlayerId;
      setChangeLog((prev) =>
        [
          {
            key: `${key}_${Date.now()}`,
            gameId,
            playerId: forPlayerId,
            name,
            from: previous,
            to: pickedTeam,
          },
          ...prev,
        ].slice(0, 20)
      );
      setConfirmChange(null);
      setSavedKey(key);
      setTimeout(() => setSavedKey((k) => (k === key ? null : k)), 2000);
    } catch (err) {
      setAssignError(`Failed to save pick: ${err}`);
    } finally {
      setSavingKey((k) => (k === key ? null : k));
    }
  };


  const copyMissingContacts = (key: string, missingPlayerIds: string[]) => {
    const emails = players
      .filter((p) => missingPlayerIds.includes(p.id) && p.email)
      .map((p) => p.email)
      .join(", ");
    if (navigator.clipboard) navigator.clipboard.writeText(emails);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleDeclareWinner = async (gameId: string, winner: string, loser: string) => {
    // The team argument is the same string printed on the button. The save
    // is checked after it reloads: if the stored winner is anything else,
    // the error stays on this game instead of quietly showing the other side.
    setSavingResultGameId(gameId);
    setResultError(null);
    try {
      await enterGameResult(gameId, winner, loser, 0, 0);
      setEditingResultGameId(null);
    } catch (err) {
      setResultError(`${err}`);
    } finally {
      setSavingResultGameId((current) => (current === gameId ? null : current));
    }
  };

  const handleSetTiebreakerQuestion = async () => {
    if (!tiebreakerQ.trim()) return;
    await setTiebreakerQuestion(currentWeek, tiebreakerQ.trim(), tiebreakerRule);
    setTiebreakerQ("");
    setEditingTiebreakerQuestion(false);
  };

  const startEditingTiebreakerQuestion = () => {
    setTiebreakerQ(tiebreakerQuestion || "");
    if (savedTiebreakerRule) setTiebreakerRule(savedTiebreakerRule);
    setEditingTiebreakerQuestion(true);
  };

  const handleSetTiebreakerAnswer = async () => {
    if (tiebreakerAnswerDraft.trim() === "" || Number.isNaN(parseFloat(tiebreakerAnswerDraft))) return;
    setTiebreakerSaveError(null);
    try {
      await setTiebreakerAnswer(currentWeek, parseFloat(tiebreakerAnswerDraft));
    } catch (err) {
      setTiebreakerSaveError(`Could not save that answer: ${err}`);
    }
  };

  const handleToggleLock = async () => {
    if (tiebreakerLocked) {
      await unlockTiebreaker(currentWeek);
    } else {
      await lockTiebreaker(currentWeek);
    }
  };

  const handleSyncSlate = async () => {
    if (!leagueId || !league) return;
    setSlateBusy(true);
    setSlateNote(null);
    try {
      const summary = await firebaseUtils.syncPlayoffSlate(leagueId, league.season);
      await refreshGames();
      const waiting = summary.waiting.map((slot) => `${slot.name} (${slot.slots})`).join(", ");
      const wrote = summary.created + summary.updated;
      if (wrote === 0) {
        setSlateNote(
          waiting
            ? `No teams posted yet. Still waiting: ${waiting}.`
            : "ESPN has no playoff games posted."
        );
      } else {
        setSlateNote(
          `Added ${summary.created}, updated ${summary.updated}` +
            (summary.skipped ? `, left ${summary.skipped} finished games alone` : "") +
            (waiting ? `. Still waiting: ${waiting}.` : ".")
        );
      }
    } catch (err) {
      setSlateNote(`Could not read ESPN: ${err}`);
    } finally {
      setSlateBusy(false);
    }
  };

  if (loading) return <div className="p-4">Loading...</div>;

  const allPlayerIds = players.filter((p) => !p.removedFromLeague).map((p) => p.id);
  const tiebreakerMissing = allPlayerIds.filter((id) => !tiebreakerEnteredBy.has(id));
  const isViewingCurrentWeek = league?.currentWeek === currentWeek;

  return (
    <div className="p-4 max-w-2xl">
      <h2 className="text-2xl font-bold mb-1">Commissioner Dashboard</h2>

      {/* Week selector — this hub always opens on the league's current week,
          but the commissioner can browse other weeks (e.g. to enter a late
          result after the pointer's already advanced) without changing what
          players see by default. Advancing is a separate, explicit action —
          each week's tiebreaker/pick-counts/results are already naturally
          "fresh" since everything is keyed by week/gameId in Firestore. */}
      <div className="flex items-center gap-3 mb-6">
        <select
          value={currentWeek}
          onChange={(e) => setCurrentWeek(parseInt(e.target.value))}
          className="border p-2 rounded text-sm font-medium"
        >
          {[0, ...Array.from({ length: 18 }, (_, i) => i + 1), ...PLAYOFF_ROUNDS.map((round) => round.week)].map((w) => (
            <option key={w} value={w}>
              {weekLabel(w)}
            </option>
          ))}
        </select>
        {isViewingCurrentWeek ? (
          <span className="text-xs font-semibold text-green-700 bg-green-100 px-2 py-1 rounded-full">
            Current week for players
          </span>
        ) : (
          <button
            onClick={() => advanceToWeek(currentWeek)}
            className="text-xs font-semibold text-white bg-blue-500 hover:bg-blue-600 px-3 py-1.5 rounded-full"
          >
            Make {weekLabel(currentWeek)} current for players
          </button>
        )}
      </div>

      {/* League Settings */}
      <div className="mb-6 border p-4 rounded bg-gray-50">
        <h3 className="text-sm font-bold mb-2">League Settings</h3>
        <div className="flex items-center gap-2 mb-3">
          <label className="text-xs text-gray-600">League name:</label>
          <input
            type="text"
            placeholder={league?.name || "League name"}
            value={leagueNameDraft}
            onChange={(e) => setLeagueNameDraft(e.target.value)}
            className="flex-1 border p-1.5 rounded text-sm"
          />
          <button
            onClick={() => {
              if (leagueNameDraft.trim()) {
                setLeagueName(leagueNameDraft.trim());
                setLeagueNameDraft("");
              }
            }}
            className="text-xs font-semibold text-white bg-blue-500 hover:bg-blue-600 px-3 py-1.5 rounded"
          >
            Save
          </button>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-gray-600">Signup cap:</label>
          <input
            type="number"
            placeholder={league?.maxPlayers != null ? String(league.maxPlayers) : "No cap"}
            value={maxPlayersDraft}
            onChange={(e) => setMaxPlayersDraft(e.target.value)}
            className="w-24 border p-1.5 rounded text-sm"
          />
          <button
            onClick={() => {
              const parsed = parseInt(maxPlayersDraft);
              setLeagueMaxPlayers(isNaN(parsed) ? null : parsed);
              setMaxPlayersDraft("");
            }}
            className="text-xs font-semibold text-white bg-blue-500 hover:bg-blue-600 px-3 py-1.5 rounded"
          >
            Save
          </button>
          {league?.maxPlayers != null && (
            <button
              onClick={() => setLeagueMaxPlayers(null)}
              className="text-xs text-gray-500 hover:text-red-600"
            >
              Remove cap
            </button>
          )}
        </div>
        <p className="text-xs text-gray-500 mt-1">
          {league?.maxPlayers != null
            ? `New signups are blocked once the league reaches ${league.maxPlayers} players.`
            : "No cap set — anyone with the link can sign up."}
        </p>
      </div>

      <div className="mb-8 border p-4 rounded bg-white">
        <h3 className="text-lg font-bold mb-1">Playoffs</h3>
        <p className="text-sm text-gray-600 mb-3">
          Wild Card pays 1x, Divisional 1.25x, Conference 1.5x, and the Super Bowl 2x.
          A correct pick scores however many people took the other side, and the fraction is
          dropped. Those points stay on their own standings. A game is added only after ESPN
          names both teams.
        </p>
        <button
          type="button"
          disabled={slateBusy || !leagueId || !league}
          onClick={handleSyncSlate}
          className="text-sm font-semibold text-white bg-blue-500 hover:bg-blue-600 disabled:opacity-50 px-3 py-1.5 rounded"
        >
          {slateBusy ? "Checking ESPN..." : "Check ESPN for the slate"}
        </button>
        {slateNote && <p className="text-sm text-gray-700 mt-2">{slateNote}</p>}
      </div>

      <ScheduleManager />

      {/* Enter Results Section */}
      <div className="mb-8 border p-4 rounded bg-blue-50">
        <h3 className="text-lg font-bold mb-1">Enter Game Results</h3>
        <p className="text-sm text-gray-600 mb-4">
          Tap the winning team so the result is logged without a constant
          scoreboard check. If the tap is the wrong team, the next check
          replaces it with the final.
        </p>

        <div className="mb-4 flex items-center gap-2">
          <button
            onClick={async () => {
              setLockingAll(true);
              const count = await lockAllPassedKickoffGames();
              setLastLockResult(
                count > 0 ? `Locked ${count} game${count === 1 ? "" : "s"}.` : "Nothing to lock right now."
              );
              setLockingAll(false);
            }}
            disabled={lockingAll}
            className="text-xs font-bold px-3 py-1.5 rounded-full bg-purple-100 text-purple-700 hover:bg-purple-200 disabled:opacity-50"
          >
            {lockingAll ? "Locking…" : "Lock all games past kickoff"}
          </button>
          <span className="text-xs text-gray-500">
            {lastLockResult ||
              "On game days a background job locks kickoffs and enters ESPN finals — this does the lock immediately."}
          </span>
        </div>

        {resultError && (
          <p className="mb-3 text-sm font-semibold text-red-700">{resultError}</p>
        )}

        <div className="space-y-3">
          {games.map((g) => {
            // Was purely `g.isLocked` — but nothing ever flips that field
            // true just because kickoff passed (that's enforced in the
            // security rules for picks, not reflected back onto the game
            // doc). Without this real-time check, results couldn't be
            // entered for a game that's already happened until someone
            // separately went to Schedule Manager and manually locked it —
            // a confusing dead end. Mirrors the same check PicksScreen
            // already does correctly.
            const isPastKickoff = isPastLock(g, games, now);
            const canDeclare = g.isLocked || isPastKickoff;
            const isEditing = editingResultGameId === g.id;

            // A decided game that's NOT being edited shows compactly, with
            // a Fix link — clicking a team here calls the exact same
            // handleDeclareWinner as a fresh decision, which overwrites
            // the previous result and correctly re-scores everyone from
            // scratch (scoreGameImmediately always recomputes fresh, so
            // fixing a fat-fingered pick is just re-declaring the actual
            // winner, no separate "undo" mechanism needed).
            if (g.result && !isEditing) {
              return (
                <div
                  key={g.id}
                  className="flex items-center justify-between border rounded bg-gray-50 px-3 py-2"
                >
                  {g.result.winner === TIE_RESULT ? (
                    <span className="text-sm">
                      <span className="font-semibold">
                        {g.awayTeam} and {g.homeTeam} tied
                      </span>
                      <span className="text-gray-500"> · nobody scores</span>
                    </span>
                  ) : (
                    <span className="text-sm">
                      <span className="font-semibold">{g.result.winner}</span>
                      <span className="text-gray-500"> beat {g.result.loser}</span>
                    </span>
                  )}
                  <button
                    onClick={() => setEditingResultGameId(g.id)}
                    className="text-xs font-semibold text-blue-600 hover:underline"
                  >
                    Wrong? Fix it
                  </button>
                </div>
              );
            }

            return (
              <div key={g.id} className="border rounded bg-white p-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs text-gray-500">
                    {g.timeTBD || !g.gameTime ? "Time TBD" : formatKickoff(new Date(g.gameTime))}
                  </span>
                  {g.result ? (
                    <button
                      onClick={() => setEditingResultGameId(null)}
                      className="text-[10px] font-semibold uppercase tracking-wide text-gray-500 hover:underline"
                    >
                      Cancel
                    </button>
                  ) : (
                    !canDeclare && (
                      <span className="text-[10px] font-semibold uppercase tracking-wide bg-gray-100 text-gray-500 rounded-full px-2 py-0.5">
                        Still open — locks at kickoff
                      </span>
                    )
                  )}
                </div>
                <div className="flex gap-2">
                  {[
                    { team: g.awayTeam, opponent: g.homeTeam },
                    { team: g.homeTeam, opponent: g.awayTeam },
                  ].map(({ team, opponent }) => (
                    <button
                      key={team}
                      onClick={() => {
                        if (!canDeclare || savingResultGameId) return;
                        handleDeclareWinner(g.id, team, opponent);
                      }}
                      disabled={!canDeclare || savingResultGameId === g.id}
                      className={`flex-1 py-2 px-3 rounded text-sm font-semibold ${
                        g.result?.winner === team
                          ? "bg-green-100 border-2 border-green-600"
                          : canDeclare
                          ? "bg-gray-100 hover:bg-green-100 hover:border-green-600 border-2 border-transparent cursor-pointer"
                          : "bg-gray-50 text-gray-400 cursor-not-allowed"
                      }`}
                    >
                      {savingResultGameId === g.id ? "Saving…" : team}
                    </button>
                  ))}
                  <button
                    onClick={() => {
                      if (!canDeclare || savingResultGameId) return;
                      handleDeclareWinner(g.id, TIE_RESULT, TIE_RESULT);
                    }}
                    disabled={!canDeclare || savingResultGameId === g.id}
                    title="Tie: nobody gets points for this game"
                    className={`py-2 px-3 rounded text-sm font-semibold ${
                      g.result?.winner === TIE_RESULT
                        ? "bg-gray-200 border-2 border-gray-500"
                        : canDeclare
                        ? "bg-gray-100 hover:bg-gray-200 hover:border-gray-500 border-2 border-transparent cursor-pointer"
                        : "bg-gray-50 text-gray-400 cursor-not-allowed"
                    }`}
                  >
                    Tie
                  </button>
                </div>
              </div>
            );
          })}
          {games.length === 0 && <p className="text-sm text-gray-500">No games this week yet.</p>}
        </div>
      </div>

      {/* Tiebreaker Section */}
      <div className="mb-8 border p-4 rounded bg-yellow-50">
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-lg font-bold">Weekly Tiebreaker</h3>
          {tiebreakerLocked ? (
            <span className="text-xs font-bold px-2 py-1 rounded-full bg-gray-200 text-gray-700">
              🔒 Locked
            </span>
          ) : tiebreakerQuestion ? (
            <span className="text-xs font-bold px-2 py-1 rounded-full bg-green-100 text-green-700">
              Open
            </span>
          ) : null}
        </div>

        <div className="space-y-3 mb-4">
          {tiebreakerQuestion && !editingTiebreakerQuestion ? (
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold">{tiebreakerQuestion}</p>
                <p className="text-xs text-gray-600 mt-1">
                  {savedTiebreakerRule === "closest_without_going_over"
                    ? "Closest without going over"
                    : "Closest"}
                </p>
              </div>
              <button
                onClick={startEditingTiebreakerQuestion}
                disabled={tiebreakerLocked}
                className="shrink-0 text-sm font-semibold px-3 py-1 rounded bg-white border hover:bg-gray-50 disabled:text-gray-400 disabled:hover:bg-white"
              >
                Edit
              </button>
            </div>
          ) : (
            <>
              {!tiebreakerQuestion && (
                <p className="text-xs text-gray-600">
                  Set the question now. You don't need the correct answer yet.
                </p>
              )}
              <div>
                <label className="block text-sm font-medium mb-2">Question</label>
                <input
                  type="text"
                  placeholder="e.g., Total combined points, Patriots @ Seahawks"
                  value={tiebreakerQ}
                  onChange={(e) => setTiebreakerQ(e.target.value)}
                  disabled={tiebreakerLocked}
                  className="w-full border p-2 rounded disabled:bg-gray-100"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">Rule</label>
                <select
                  value={tiebreakerRule}
                  onChange={(e) =>
                    setTiebreakerRule(e.target.value as "closest" | "closest_without_going_over")
                  }
                  disabled={tiebreakerLocked}
                  className="w-full border p-2 rounded disabled:bg-gray-100"
                >
                  <option value="closest">Closest</option>
                  <option value="closest_without_going_over">Closest Without Going Over</option>
                </select>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={handleSetTiebreakerQuestion}
                  disabled={tiebreakerLocked || !tiebreakerQ.trim()}
                  className="flex-1 bg-yellow-500 hover:bg-yellow-600 disabled:bg-gray-300 text-white font-bold py-2 px-4 rounded"
                >
                  {tiebreakerQuestion ? "Save" : "Set Question"}
                </button>
                {tiebreakerQuestion && (
                  <button
                    onClick={() => {
                      setEditingTiebreakerQuestion(false);
                      setTiebreakerQ("");
                    }}
                    className="px-4 py-2 rounded bg-white border font-semibold text-sm"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        <div className="border-t pt-3 space-y-2">
          <label className="block text-sm font-medium">Record Correct Answer</label>
          <p className="text-xs text-gray-500">
            Fill this in once you actually know it — usually after the relevant game
            finishes. Shown to everyone on the picks screen once you save it.
          </p>
          {tiebreakerAnswer !== null && tiebreakerAnswer !== undefined && (
            <p className="text-sm font-semibold text-green-800">
              Saved answer: {tiebreakerAnswer}
            </p>
          )}
          <div className="flex gap-2">
            <input
              type="number"
              placeholder="Actual result"
              value={tiebreakerAnswerDraft}
              onChange={(e) => setTiebreakerAnswerDraft(e.target.value)}
              className="flex-1 border p-2 rounded text-sm"
            />
            <button
              onClick={handleSetTiebreakerAnswer}
              disabled={tiebreakerAnswerDraft.trim() === "" || Number.isNaN(parseFloat(tiebreakerAnswerDraft))}
              className="bg-blue-500 hover:bg-blue-600 disabled:bg-gray-300 text-white font-semibold py-2 px-4 rounded text-sm"
            >
              Save
            </button>
          </div>
          {tiebreakerSaveError && <p className="text-sm text-red-600">{tiebreakerSaveError}</p>}
        </div>

        <div className="border-t pt-3 mt-3">
          <label className="block text-sm font-medium mb-2">
            Entries ({Object.keys(tiebreakerGuessValues).length} / {players.filter((p) => !p.removedFromLeague).length})
          </label>
          <div className="space-y-1 max-h-64 overflow-y-auto">
            {players
              .filter((p) => !p.removedFromLeague)
              .map((p) => {
                const guess = tiebreakerGuessValues[p.id];
                return (
                  <div key={p.id} className="flex justify-between text-sm px-1">
                    <span className={guess === undefined ? "text-gray-400" : ""}>{p.name}</span>
                    <span className={guess === undefined ? "text-gray-400 italic" : "font-semibold"}>
                      {guess !== undefined ? guess : "No entry"}
                    </span>
                  </div>
                );
              })}
            {players.filter((p) => !p.removedFromLeague).length === 0 && (
              <p className="text-xs text-gray-400">No active members yet.</p>
            )}
          </div>
        </div>

        <div className="border-t pt-3 mt-3">
          <button
            onClick={handleToggleLock}
            className={`w-full font-bold py-2 px-4 rounded text-sm ${
              tiebreakerLocked
                ? "bg-gray-200 hover:bg-gray-300 text-gray-800"
                : "bg-red-500 hover:bg-red-600 text-white"
            }`}
          >
            {tiebreakerLocked ? "Unlock Tiebreaker" : "Lock Tiebreaker"}
          </button>
          {!tiebreakerLocked && (
            <p className="text-xs text-gray-500 mt-1">
              Locking stops new guesses and automatically fills in a guess (carried
              forward from their last submitted week) for anyone who never entered one.
            </p>
          )}
        </div>
      </div>

      {/* Pick Counts by Game — tiebreaker status first, then every game in
          kickoff order, each with its own "copy contacts" for exactly the
          people who haven't picked THAT game yet (not a blanket reminder). */}
      <div className="mb-8 border p-4 rounded bg-gray-50">
        <h3 className="text-lg font-bold mb-1">Pick Counts by Game</h3>
        <p className="text-sm text-gray-600 mb-4">
          Reminders are per-game — someone who's locked in Thursday's pick but is still
          deciding Sunday's won't get pulled into a Sunday reminder.
        </p>

        <div className="space-y-2">
          {/* Tiebreaker row */}
          <div className="flex items-center justify-between border rounded bg-white px-3 py-2 border-dashed">
            <div>
              <div className="text-xs text-gray-500">This week</div>
              <div className="text-sm font-semibold">Tiebreaker entered</div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`text-xs font-bold px-2 py-1 rounded-full ${
                  tiebreakerMissing.length === 0
                    ? "bg-green-100 text-green-700"
                    : "bg-red-100 text-red-700"
                }`}
              >
                {allPlayerIds.length - tiebreakerMissing.length} / {allPlayerIds.length}
              </span>
              {tiebreakerMissing.length === 0 ? (
                <span className="text-xs text-gray-400">All set</span>
              ) : (
                <button
                  onClick={() => copyMissingContacts("tiebreaker", tiebreakerMissing)}
                  className="text-xs font-semibold text-blue-600"
                >
                  {copiedKey === "tiebreaker" ? "Copied!" : "Copy contacts"}
                </button>
              )}
            </div>
          </div>

          {/* One row per game, in kickoff/display order */}
          {games.map((game) => {
            const picked = pickedByGame[game.id] || new Set<string>();
            const missing = allPlayerIds.filter((id) => !picked.has(id));
            const isComplete = missing.length === 0;
            const key = `game-${game.id}`;
            const isFilling = fillingGameId === game.id;
            const isChanging = changingGameId === game.id;
            // Only makes sense to fill in a missed pick once the game's
            // actually locked — before that, the player can still just pick
            // it themselves. Same real-time check as the results-entry
            // section above: g.isLocked alone doesn't reflect kickoff
            // having passed, only an explicit lock/result action.
            const gameIsPastKickoff = isPastLock(game, games, now);
            const gameDetails = pickDetailsByGame[game.id] || {};
            // After kickoff the player can no longer change their own pick,
            // so this is the place to fill a blank or switch one they saved.
            const canEditPicks = game.isLocked || gameIsPastKickoff;
            const existingIds = allPlayerIds.filter((id) => picked.has(id));
            const gameLog = changeLog.filter((entry) => entry.gameId === game.id);
            const awayColors = getTeamColor(game.awayTeam);
            const homeColors = getTeamColor(game.homeTeam);
            return (
              <div key={game.id} className="border rounded bg-white px-3 py-2 mb-1">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs text-gray-500">
                      {game.timeTBD || !game.gameTime
                        ? "Time TBD"
                        : formatKickoff(new Date(game.gameTime))}
                    </div>
                    <div className="text-sm font-semibold">
                      {game.awayTeam} @ {game.homeTeam}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap justify-end">
                    <span
                      className={`text-xs font-bold px-2 py-1 rounded-full ${
                        isComplete ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"
                      }`}
                    >
                      {allPlayerIds.length - missing.length} / {allPlayerIds.length}
                    </span>
                    {isComplete ? (
                      <span className="text-xs text-gray-400">All set</span>
                    ) : (
                      <button
                        onClick={() => copyMissingContacts(key, missing)}
                        className="text-xs font-semibold text-blue-600"
                      >
                        {copiedKey === key ? "Copied!" : "Copy contacts"}
                      </button>
                    )}
                    {canEditPicks && missing.length > 0 && (
                      <button
                        onClick={() => {
                          setConfirmChange(null);
                          setChangingGameId(null);
                          setFillingGameId(isFilling ? null : game.id);
                        }}
                        className="text-xs font-semibold text-purple-600"
                      >
                        {isFilling ? "Close" : "Fill in"}
                      </button>
                    )}
                    {canEditPicks && existingIds.length > 0 && (
                      <button
                        onClick={() => {
                          setConfirmChange(null);
                          setFillingGameId(null);
                          setChangingGameId(isChanging ? null : game.id);
                        }}
                        className="text-xs font-semibold text-amber-800"
                      >
                        {isChanging ? "Close" : "Change picks"}
                      </button>
                    )}
                  </div>
                </div>

                {gameLog.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {gameLog.map((entry) => (
                      <li key={entry.key} className="text-xs text-gray-700 flex items-center gap-2">
                        <span>
                          {entry.from
                            ? `Changed ${entry.name} from ${entry.from} to ${entry.to}`
                            : `Assigned ${entry.name} to ${entry.to}`}
                        </span>
                        {entry.from && (
                          <button
                            onClick={() => handleAssignAndRefresh(game.id, entry.playerId, entry.from as string, entry.to)}
                            className="font-semibold text-amber-800 underline"
                          >
                            Undo
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                {isFilling && canEditPicks && (
                  <div className="mt-2 pt-2 border-t space-y-2">
                    <p className="text-xs text-gray-500">
                      Only people with no pick. A blank is marked as an assigned pick.
                    </p>
                    {assignError && (
                      <p className="text-xs text-red-600 font-semibold">{assignError}</p>
                    )}
                    {missing.length === 0 && (
                      <p className="text-xs text-gray-500">Everyone has a pick.</p>
                    )}
                    {missing.map((ePlayerId) => {
                      const player = players.find((p) => p.id === ePlayerId);
                      const rowKey = `${game.id}_${ePlayerId}`;
                      const isSaving = savingKey === rowKey;
                      const justSaved = savedKey === rowKey;
                      return (
                        <div key={ePlayerId} className="flex items-center gap-2">
                          <span className="text-xs flex-1 truncate">{player?.name || ePlayerId}</span>
                          {justSaved && <span className="text-xs text-green-600 font-semibold">✓</span>}
                          {isSaving && <span className="text-xs text-gray-400">Saving…</span>}
                          <button
                            onClick={() => handleAssignAndRefresh(game.id, ePlayerId, game.awayTeam, null)}
                            disabled={isSaving}
                            style={{ background: awayColors.bg, color: awayColors.fg }}
                            className="text-xs font-bold px-2 py-1 rounded disabled:opacity-50"
                          >
                            {game.awayTeam}
                          </button>
                          <button
                            onClick={() => handleAssignAndRefresh(game.id, ePlayerId, game.homeTeam, null)}
                            disabled={isSaving}
                            style={{ background: homeColors.bg, color: homeColors.fg }}
                            className="text-xs font-bold px-2 py-1 rounded disabled:opacity-50"
                          >
                            {game.homeTeam}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {isChanging && canEditPicks && (
                  <div className="mt-2 pt-2 border-t border-amber-300 space-y-2">
                    <p className="text-xs text-amber-900">
                      These picks are already in. Nothing changes until you confirm it.
                    </p>
                    {assignError && (
                      <p className="text-xs text-red-600 font-semibold">{assignError}</p>
                    )}
                    {existingIds.map((ePlayerId) => {
                      const player = players.find((p) => p.id === ePlayerId);
                      const current = gameDetails[ePlayerId]?.pickedTeam;
                      const other = current === game.awayTeam ? game.homeTeam : game.awayTeam;
                      const rowKey = `${game.id}_${ePlayerId}`;
                      const isSaving = savingKey === rowKey;
                      const pending =
                        confirmChange?.gameId === game.id && confirmChange.playerId === ePlayerId
                          ? confirmChange
                          : null;
                      const name = player?.name || ePlayerId;
                      return (
                        <div key={ePlayerId} className="flex items-center gap-2">
                          <span className="text-xs flex-1 truncate">
                            {name}
                            {current && <span className="text-gray-500"> · {current}</span>}
                            {gameDetails[ePlayerId]?.isWildcard && (
                              <span className="text-gray-400"> · assigned</span>
                            )}
                          </span>
                          {isSaving && <span className="text-xs text-gray-400">Saving…</span>}
                          {pending ? (
                            <span className="flex items-center gap-2 text-xs">
                              <span>
                                Change {name} from {pending.from} to {pending.to}?
                              </span>
                              <button
                                onClick={() =>
                                  handleAssignAndRefresh(game.id, ePlayerId, pending.to, pending.from)
                                }
                                disabled={isSaving}
                                className="font-bold text-red-700 disabled:opacity-50"
                              >
                                Confirm
                              </button>
                              <button
                                onClick={() => setConfirmChange(null)}
                                className="text-gray-500"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              onClick={() =>
                                current &&
                                setConfirmChange({
                                  gameId: game.id,
                                  playerId: ePlayerId,
                                  from: current,
                                  to: other,
                                })
                              }
                              disabled={isSaving || !current}
                              className="text-xs font-semibold text-amber-800 underline disabled:opacity-50"
                            >
                              Change to {other}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// WEEKLY SUMMARY - What you screenshot and send out
// ============================================================================
//
// Matches the format from the real message snapshot: a colored grid of every
// player's picks for the week that just locked (with points on correct
// cells), a weekly-results table and a separate season-standings table, and
// the commissioner's own picks for the NEXT week as compact chips. Built to
// be screenshotted and emailed.

// ============================================================================
// EVERYONE'S PICKS - The genuinely player-facing "who picked what" view.
// Separate from WeeklySummary (which is the commissioner's screenshot-and-
// send recap tool, with scoring/rank baggage that isn't the point here).
// This is just: for each game this week, who picked which team — visible
// exactly per the same reveal rules as everywhere else (a game's picks
// show once it locks; the commissioner's own may show earlier if they've
// locked their week). Tiebreaker guesses get their own row, tied to the
// last game on the pick sheet — that row only appears once that game
// locks, same moment those last-game picks become public.
// ============================================================================

function formatTiebreakerNumber(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return String(rounded);
}

// Signed miss: positive means the guess was over the answer.
function formatTiebreakerDiff(guess: number, answer: number): string {
  const diff = Math.round((guess - answer) * 100) / 100;
  if (diff === 0) return "0";
  const body = String(Math.abs(diff));
  return diff > 0 ? `+${body}` : `−${body}`;
}

function absoluteTiebreakerDiff(guess: number, answer: number): number {
  return Math.abs(Math.round((guess - answer) * 100) / 100);
}

// Columns run highest score to lowest. The person looking is always the
// leftmost column, even when they aren't leading.
function compareWeeklyColumns(
  a: { id: string; name: string },
  b: { id: string; name: string },
  pointsOf: (id: string) => number,
  viewerId: string | null
) {
  if (viewerId && a.id === viewerId && b.id !== viewerId) return -1;
  if (viewerId && b.id === viewerId && a.id !== viewerId) return 1;
  const diff = pointsOf(b.id) - pointsOf(a.id);
  if (diff !== 0) return diff;
  return a.name.localeCompare(b.name);
}

export function EveryonesPicksScreen() {
  const {
    leagueId,
    playerId,
    games,
    players,
    currentWeek,
    setCurrentWeek,
    league,
    loading,
    isCommissioner,
    refreshGames,
  } = useLeague();
  const now = useNow();
  const [picks, setPicks] = useState<schema.PickDoc[]>([]);
  const [tiebreaker, setTiebreaker] = useState<schema.WeeklyTiebreakerDoc | null>(null);
  const [tiebreakerGuesses, setTiebreakerGuesses] = useState<schema.TiebreakerGuessDoc[]>([]);
  const [loadingPicks, setLoadingPicks] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadedWeek = React.useRef("");

  const revealedKey = games
    .filter((g) => picksRevealed(g, now))
    .map((g) => g.id)
    .sort()
    .join(",");
  const rosterKey = players
    .filter((p) => !p.removedFromLeague)
    .map((p) => p.id)
    .sort()
    .join(",");

  React.useEffect(() => {
    if (!leagueId || !playerId) return;
    let cancelled = false;
    const weekToken = `${leagueId}:${playerId}:${currentWeek}`;
    const firstLook = loadedWeek.current !== weekToken;
    if (firstLook) {
      setLoadingPicks(true);
      setLoadError(null);
    }
    const rosterIds = rosterKey ? rosterKey.split(",") : [];
    (async () => {
      try {
        const picksData = await firebaseUtils.getPicksVisibleNow(
          leagueId,
          currentWeek,
          playerId,
          games,
          rosterIds,
          new Date()
        );
        if (cancelled) return;
        setPicks(picksData);
        const clock = new Date();
        if (games.some((g) => picksRevealed(g, clock) && !g.isLocked && !g.result)) {
          refreshGames();
        }
        const tb = await firebaseUtils.getWeeklyTiebreaker(leagueId, currentWeek);
        if (cancelled) return;
        setTiebreaker(tb);
        try {
          const guesses = isCommissioner
            ? await firebaseUtils.getAllTiebreakerGuessesForWeek(leagueId, currentWeek)
            : await firebaseUtils.getVisibleTiebreakerGuessesForWeek(leagueId, currentWeek, playerId);
          if (!cancelled) setTiebreakerGuesses(guesses);
        } catch {
          // Guess list needs the new visibleToAll rule/index. Don't blank
          // the whole summary if that query isn't allowed yet.
          if (!cancelled) setTiebreakerGuesses([]);
        }
      } catch (err) {
        if (!cancelled) setLoadError(`Failed to load picks: ${err}`);
      } finally {
        if (!cancelled) {
          loadedWeek.current = weekToken;
          setLoadingPicks(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // revealedKey changes when a kickoff passes, which is when this grid
    // has to go get those picks. `games` changing on its own (a live score)
    // should not blank and reload the grid.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leagueId, playerId, currentWeek, isCommissioner, revealedKey, rosterKey]);

  if (loading || loadingPicks) return <div className="p-4">Loading...</div>;
  if (loadError) return <div className="p-4 text-red-600 text-sm">{loadError}</div>;

  // Same visual pattern as My Summary's grid, pivoted: columns are players
  // instead of weeks, since this is one week at a time rather than one
  // player across the whole season. A cell with no data means either the
  // player hasn't picked, or they have but it isn't revealed to this
  // viewer yet (their own picks always come through; everyone else's only
  // once locked) — deliberately indistinguishable, same "—" placeholder
  // either way, since that's the honest amount of information to show.
  const pickByPlayerGame = new Map<string, schema.PickDoc>();
  picks.forEach((p) => pickByPlayerGame.set(`${p.playerId}_${p.gameId}`, p));

  const guessByPlayer = new Map<string, schema.TiebreakerGuessDoc>();
  tiebreakerGuesses.forEach((g) => guessByPlayer.set(g.playerId, g));

  const sortedGames = [...games].sort((a, b) => a.order - b.order); // pick-sheet order
  const lastGame = sortedGames.length > 0 ? sortedGames[sortedGames.length - 1] : null;
  const lastGamePastKickoff = !!lastGame && isPastLock(lastGame, sortedGames, now);
  // TB row is tied to the last pick-sheet game: hidden until that game
  // has locked, same moment that game's picks become public.
  const showTiebreakerRow =
    !!lastGame && (lastGame.isLocked || lastGame.isManuallyLocked || lastGamePastKickoff);

  const activePlayers = players.filter((p) => !p.removedFromLeague);
  const pointsByPlayer = new Map<string, number>();
  activePlayers.forEach((p) => {
    const total = sortedGames.reduce((sum, g) => {
      const pick = pickByPlayerGame.get(`${p.id}_${g.id}`);
      return sum + (pick?.isCorrect ? pick.pointsAwarded || 0 : 0);
    }, 0);
    pointsByPlayer.set(p.id, total);
  });
  const sortedPlayers = [...activePlayers].sort((a, b) =>
    compareWeeklyColumns(a, b, (id) => pointsByPlayer.get(id) || 0, playerId)
  );
  const maxPoints = Math.max(0, ...Array.from(pointsByPlayer.values()));
  const weeklyLeaders = sortedPlayers
    .filter((p) => maxPoints > 0 && pointsByPlayer.get(p.id) === maxPoints)
    .map((p) => p.id);

  const guessValues = new Map<string, number>();
  tiebreakerGuesses.forEach((g) => guessValues.set(g.playerId, g.guess));

  // Only a real points-tie makes the TB matter. Closest guess in the whole
  // field is not a week win — yellow is reserved for "broke the tie."
  const wonWeekOnTiebreaker =
    showTiebreakerRow &&
    weeklyLeaders.length > 1 &&
    tiebreaker?.answer !== null &&
    tiebreaker?.answer !== undefined
      ? new Set(
          firebaseUtils.winningTiebreakerPlayerIds(
            weeklyLeaders,
            guessValues,
            tiebreaker.answer,
            tiebreaker.rule ?? "closest"
          )
        )
      : new Set<string>();

  return (
    <div className="p-4">
      <WeekSelector currentWeek={currentWeek} officialWeek={league?.currentWeek} onChange={setCurrentWeek}>
        {tiebreaker?.question && (
          <span className="text-sm text-gray-700 leading-snug pt-1">
            {tiebreaker.question}
          </span>
        )}
      </WeekSelector>
      <h2 className="text-2xl font-bold mb-1">Weekly Summary</h2>
      <p className="text-sm text-gray-600 mb-4">
        Who picked what this week. A game's picks show up once it locks at kickoff — until then
        it's still private, same as everywhere else.
      </p>

      {sortedGames.length === 0 || sortedPlayers.length === 0 ? (
        <p className="text-sm text-gray-500">No games or members yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="border-collapse mx-auto text-center">
            <thead>
              <tr>
                <th className="w-24 min-w-[6rem] text-xs font-bold text-gray-600 px-1 pb-2 whitespace-nowrap bg-white align-bottom text-center">
                  Game
                </th>
                {sortedPlayers.map((p) => (
                  <th key={p.id} className="w-20 px-0 pb-2 align-bottom">
                    <div
                      className="text-xs font-bold text-gray-600 whitespace-nowrap mx-auto"
                      style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
                    >
                      {p.name}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sortedGames.map((g) => (
                <tr key={g.id}>
                  <td className="w-24 min-w-[6rem] p-0.5 text-xs text-gray-600 bg-white" style={{ textAlign: "center" }}>
                    <div className="flex flex-col items-center justify-center min-h-[2.25rem] leading-tight py-0.5">
                      <div className="whitespace-nowrap">{g.awayTeam} @ {g.homeTeam}</div>
                      {g.result && (g.result.winnerScore > 0 || g.result.loserScore > 0) && (
                        <div className="text-[10px] font-semibold text-gray-800">
                          {g.result.winner === g.awayTeam ? g.result.winnerScore : g.result.loserScore}
                          –
                          {g.result.winner === g.homeTeam ? g.result.winnerScore : g.result.loserScore}
                        </div>
                      )}
                    </div>
                  </td>
                  {sortedPlayers.map((p) => {
                    const pick = pickByPlayerGame.get(`${p.id}_${g.id}`);
                    if (!pick) {
                      return (
                        <td key={p.id} className="p-0.5">
                          <div className="w-20 h-9 rounded flex items-center justify-center text-xs text-gray-300 border border-dashed mx-auto">
                            —
                          </div>
                        </td>
                      );
                    }
                    const isFinal = !!g.result;
                    const isCorrect = pick.isCorrect === true;
                    const colors = getTeamColor(pick.pickedTeam);
                    const showColor = !isFinal || isCorrect;
                    return (
                      <td key={p.id} className="p-0.5">
                        <div
                          className="w-20 h-9 rounded flex items-center justify-center text-center text-xs font-bold mx-auto"
                          style={{
                            background: showColor ? colors.bg : "#e5e7eb",
                            color: showColor ? colors.fg : "#6b7280",
                          }}
                        >
                          {pick.pickedTeam}
                          {isFinal && isCorrect && pick.pointsAwarded !== undefined && (
                            <span>&nbsp;({pick.pointsAwarded})</span>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
              {showTiebreakerRow && lastGame && (
                <tr>
                  <td className="w-24 min-w-[6rem] p-0.5 text-xs text-gray-600 bg-white" style={{ textAlign: "center" }}>
                    <div className="flex flex-col items-center justify-center min-h-[2.25rem] leading-tight">
                      <div className="font-bold text-gray-700 whitespace-nowrap">Tiebreaker</div>
                      {tiebreaker?.answer !== null && tiebreaker?.answer !== undefined && (
                        <div className="text-[10px] font-bold text-green-700">
                          Answer: {tiebreaker.answer}
                        </div>
                      )}
                      {wonWeekOnTiebreaker.size > 0 && (
                        <div className="text-[10px] font-semibold text-yellow-800">
                          Broke the tie
                        </div>
                      )}
                    </div>
                  </td>
                  {sortedPlayers.map((p) => {
                    const guess = guessByPlayer.get(p.id);
                    if (!guess) {
                      return (
                        <td key={p.id} className="p-0.5">
                          <div className="w-20 h-9 rounded flex items-center justify-center text-xs text-gray-300 border border-dashed mx-auto">
                            —
                          </div>
                        </td>
                      );
                    }
                    const brokeTheTie = wonWeekOnTiebreaker.has(p.id);
                    return (
                      <td key={p.id} className="p-0.5">
                        <div
                          className={`w-20 min-h-[2.25rem] rounded flex flex-col items-center justify-center text-center text-xs font-bold mx-auto px-0.5 ${
                            brokeTheTie
                              ? "bg-yellow-100 text-yellow-800"
                              : "bg-gray-100 text-gray-800"
                          }`}
                        >
                          {guess.guess}
                          {brokeTheTie && (
                            <span className="text-[9px] font-semibold leading-none mt-0.5">Won TB</span>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              )}
              <tr className="border-t-2">
                <td className="w-24 min-w-[6rem] p-1 text-xs font-bold text-gray-700 bg-white" style={{ textAlign: "center" }}>
                  Total
                </td>
                {sortedPlayers.map((p) => {
                  const total = sortedGames.reduce((sum, g) => {
                    const pick = pickByPlayerGame.get(`${p.id}_${g.id}`);
                    return sum + (pick?.isCorrect ? pick.pointsAwarded || 0 : 0);
                  }, 0);
                  return (
                    <td key={p.id} className="p-1 text-xs font-bold text-gray-700 text-center">
                      {total}
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Distinct, print/email-friendly line colors for the Weekly Recap progress
// chart. Assigned by roster order so a player's color stays put when the
// weekly ranking reshuffles.
const PLAYER_LINE_COLORS = [
  "#1d4ed8",
  "#dc2626",
  "#15803d",
  "#b45309",
  "#7c3aed",
  "#0e7490",
  "#be185d",
  "#374151",
  "#ca8a04",
  "#0f766e",
  "#9333ea",
  "#c2410c",
  "#2563eb",
  "#166534",
  "#9f1239",
  "#0369a1",
  "#3f6212",
  "#9a3412",
  "#5b21b6",
  "#115e59",
];

function niceChartMax(value: number): number {
  if (value <= 5) return 5;
  if (value <= 10) return 10;
  if (value <= 15) return 15;
  if (value <= 20) return 20;
  if (value <= 30) return 30;
  if (value <= 40) return 40;
  if (value <= 50) return 50;
  if (value <= 80) return 80;
  if (value <= 100) return 100;
  return Math.ceil(value / 25) * 25;
}

function chartYTicks(max: number): number[] {
  let step = 5;
  if (max <= 5) step = 1;
  else if (max <= 10) step = 2;
  else if (max <= 20) step = 5;
  else if (max <= 40) step = 10;
  else if (max <= 80) step = 20;
  else step = 25;
  const ticks: number[] = [];
  for (let v = 0; v <= max; v += step) ticks.push(v);
  if (ticks[ticks.length - 1] !== max) ticks.push(max);
  return ticks;
}

/** Catmull-Rom spline as cubic Bézier — keeps the chart a plain SVG. */
function smoothLinePath(xs: number[], ys: number[], tension = 0.5): string {
  if (xs.length === 0) return "";
  const pts = xs.map((x, i) => ({ x, y: ys[i] }));
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  if (pts.length === 1) return d;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const k = tension / 6;
    const c1x = p1.x + (p2.x - p0.x) * k;
    const c1y = p1.y + (p2.y - p0.y) * k;
    const c2x = p2.x - (p3.x - p1.x) * k;
    const c2y = p2.y - (p3.y - p1.y) * k;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

type RecapPickCell = { pickedTeam: string; isCorrect?: boolean; pointsAwarded?: number };

type ProgressSeries = {
  id: string;
  color: string;
  values: number[];
  label: string;
  total: number;
};

function progressSeries(
  player: schema.PlayerDoc,
  color: string,
  values: number[]
): ProgressSeries {
  return {
    id: player.id,
    color,
    values,
    label: player.name.length > 18 ? `${player.name.slice(0, 17)}…` : player.name,
    total: values[values.length - 1] ?? 0,
  };
}

function WeeklyProgressChart({
  games,
  rankedPlayers,
  pickLookup,
  colorByPlayerId,
  width,
  height,
  startingPoints,
}: {
  games: schema.UIGame[];
  rankedPlayers: schema.PlayerDoc[];
  pickLookup: { [playerId: string]: { [gameId: string]: RecapPickCell } };
  colorByPlayerId: { [playerId: string]: string };
  width: number;
  height: number;
  startingPoints?: { [playerId: string]: number };
}) {
  const finalGames = games.filter((g) => g.result).sort((a, b) => a.order - b.order);
  if (finalGames.length === 0 || rankedPlayers.length === 0) return null;

  const series = rankedPlayers.map((player) => {
    let cum = startingPoints?.[player.id] || 0;
    const values = [
      cum,
      ...finalGames.map((g) => {
        cum += pickLookup[player.id]?.[g.id]?.pointsAwarded || 0;
        return cum;
      }),
    ];
    return progressSeries(player, colorByPlayerId[player.id] || PLAYER_LINE_COLORS[0], values);
  });

  return (
    <ProgressLineChart
      series={series}
      xLabels={[
        "Start",
        ...finalGames.map((g) => g.result?.winner || `${g.awayTeam}@${g.homeTeam}`),
      ]}
      fromZero={!startingPoints}
      width={width}
      height={height}
      ariaLabel="Cumulative weekly points after each final, in pick-sheet order"
    />
  );
}

function ProgressLineChart({
  series,
  xLabels,
  fromZero,
  width,
  height,
  ariaLabel,
}: {
  series: ProgressSeries[];
  xLabels: string[];
  fromZero: boolean;
  width: number;
  height: number;
  ariaLabel: string;
}) {
  if (series.length === 0 || xLabels.length < 2) return null;

  // Players with identical point paths draw exactly on top of each other,
  // so each one in a shared path gets an interleaved dash of its own color.
  const DASH = 8;
  const sharedPaths = new Map<string, string[]>();
  series.forEach((s) => {
    const key = s.values.join(",");
    sharedPaths.set(key, [...(sharedPaths.get(key) || []), s.id]);
  });
  const dashFor = (s: ProgressSeries) => {
    const group = sharedPaths.get(s.values.join(",")) || [];
    if (group.length < 2) return null;
    const idx = group.indexOf(s.id);
    return {
      dasharray: `${DASH} ${DASH * (group.length - 1)}`,
      dashoffset: -idx * DASH,
    };
  };

  // Season-within-a-week starts everyone at their prior total, so the axis
  // floor follows the lowest starting point instead of wasting space down to 0.
  const allValues = series.flatMap((s) => s.values);
  const lo = fromZero ? 0 : Math.min(...allValues);
  const hi = Math.max(lo + 1, ...allValues);
  const rangeTicks = chartYTicks(niceChartMax(hi - lo));
  const yStep = rangeTicks.length > 1 ? rangeTicks[1] - rangeTicks[0] : 1;
  const yMin = Math.floor(lo / yStep) * yStep;
  const yMax = yMin + Math.ceil((hi - yMin) / yStep) * yStep;
  const yTicks: number[] = [];
  for (let v = yMin; v <= yMax; v += yStep) yTicks.push(v);

  const W = width;
  const H = height;
  const padL = 48;
  const padR = 230;
  const padT = 20;
  const padB = 40;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const xStep = innerW / (xLabels.length - 1);

  const xAt = (i: number) => padL + i * xStep;
  const yAt = (v: number) => padT + innerH - ((v - yMin) / (yMax - yMin)) * innerH;

  // End-of-line name labels sit as close to each player's last dot as they
  // can: labels that would collide merge into a block centered on the
  // average of their dots, so the nudge is split up and down evenly.
  const LABEL_GAP = 20;
  const lastIdx = xLabels.length - 1;
  const endLabels = series
    .map((s) => ({ s, dotY: yAt(s.total), y: yAt(s.total) }))
    .sort((a, b) => a.dotY - b.dotY || b.s.total - a.s.total);
  const labelTop = padT;
  const labelBottom = H - padB;
  type LabelBlock = { items: typeof endLabels; top: number };
  const placeBlock = (items: typeof endLabels): LabelBlock => {
    const center = items.reduce((sum, l) => sum + l.dotY, 0) / items.length;
    const span = (items.length - 1) * LABEL_GAP;
    const top = Math.min(Math.max(center - span / 2, labelTop), labelBottom - span);
    return { items, top };
  };
  const blocks: LabelBlock[] = [];
  endLabels.forEach((label) => {
    blocks.push(placeBlock([label]));
    while (blocks.length > 1) {
      const cur = blocks[blocks.length - 1];
      const prev = blocks[blocks.length - 2];
      if (prev.top + prev.items.length * LABEL_GAP <= cur.top) break;
      blocks.splice(-2, 2, placeBlock([...prev.items, ...cur.items]));
    }
  });
  blocks.forEach((b) => b.items.forEach((l, i) => (l.y = b.top + i * LABEL_GAP)));

  return (
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          className="block"
          role="img"
          aria-label={ariaLabel}
        >
          <title>{ariaLabel}</title>
          {yTicks.map((tick) => {
            const y = yAt(tick);
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  y1={y}
                  x2={W - padR}
                  y2={y}
                  stroke="#e5e7eb"
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="#6b7280"
                  fontSize={14}
                  fontFamily="system-ui, sans-serif"
                >
                  {tick}
                </text>
              </g>
            );
          })}
          {/* Draw lower-ranked lines first so the leader sits on top. */}
          {[...series].reverse().map((s) => {
            const xs = s.values.map((_, i) => xAt(i));
            const ys = s.values.map((v) => yAt(v));
            const dash = dashFor(s);
            return (
              <g key={s.id}>
                {s.values.length > 1 && (
                  <path
                    d={smoothLinePath(xs, ys)}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={dash ? 4 : 3}
                    strokeLinejoin="round"
                    strokeLinecap="butt"
                    strokeDasharray={dash?.dasharray}
                    strokeDashoffset={dash?.dashoffset}
                  />
                )}
                {s.values.map((v, i) =>
                  i === 0 && fromZero ? null : (
                    <circle key={i} cx={xAt(i)} cy={yAt(v)} r={4} fill={s.color} />
                  )
                )}
              </g>
            );
          })}
          {fromZero && <circle cx={xAt(0)} cy={yAt(0)} r={3.5} fill="#6b7280" />}
          {xLabels.map((label, i) => (
            <text
              key={`${label}-${i}`}
              x={xAt(i)}
              y={H - 12}
              textAnchor="middle"
              fill={i === 0 ? "#6b7280" : "#374151"}
              fontSize={i === 0 ? 13 : 14}
              fontWeight={i === 0 ? 400 : 600}
              fontFamily="system-ui, sans-serif"
            >
              {label}
            </text>
          ))}
          {endLabels.map(({ s, dotY, y }) => {
            const x = xAt(lastIdx);
            return (
              <g key={s.id}>
                {Math.abs(y - dotY) > 1 && (
                  <line x1={x + 6} y1={dotY} x2={x + 30} y2={y} stroke={s.color} strokeWidth={1.25} />
                )}
                <text
                  x={x + 34}
                  y={y + 5}
                  fill={s.color}
                  fontSize={15}
                  fontWeight={600}
                  fontFamily="system-ui, sans-serif"
                >
                  {s.label}
                  <tspan fill="#111827" fontWeight={700} dx={5}>
                    {s.total}
                  </tspan>
                </text>
              </g>
            );
          })}
        </svg>
  );
}

export function WeekProgressScreen() {
  const { leagueId, playerId, games, players, currentWeek, setCurrentWeek, league, loading } = useLeague();
  const [picks, setPicks] = useState<schema.PickDoc[]>([]);
  const [loadingPicks, setLoadingPicks] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [chartBox, setChartBox] = useState<HTMLDivElement | null>(null);
  const [chartSize, setChartSize] = useState({ width: 0, height: 0 });

  React.useEffect(() => {
    if (!chartBox) return;
    const measure = () =>
      setChartSize({
        width: chartBox.clientWidth,
        height: Math.max(2400, Math.round(window.innerHeight * 2.2)),
      });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(chartBox);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [chartBox]);

  React.useEffect(() => {
    if (!leagueId || !playerId) return;
    setLoadingPicks(true);
    setLoadError(null);
    firebaseUtils
      .getVisiblePicksForWeek(leagueId, currentWeek, playerId)
      .then(setPicks)
      .catch((err) => setLoadError(`Failed to load picks: ${err}`))
      .finally(() => setLoadingPicks(false));
  }, [leagueId, playerId, currentWeek]);

  const [mode, setMode] = useState<"week" | "season" | "weeks">("week");
  const [priorTotals, setPriorTotals] = useState<{ [playerId: string]: number } | null>(null);
  const [weeklyByWeek, setWeeklyByWeek] = useState<Map<number, Map<string, number>> | null>(null);

  React.useEffect(() => {
    if (!leagueId || mode !== "season") return;
    setPriorTotals(null);
    // Week 0 is the test slate and never counts toward the season.
    const priorWeeks = Array.from({ length: Math.max(0, Math.min(currentWeek, 19) - 1) }, (_, i) => i + 1);
    Promise.all(priorWeeks.map((w) => firebaseUtils.getWeeklyScores(leagueId, w)))
      .then((weeks) => {
        const totals: { [playerId: string]: number } = {};
        weeks.flat().forEach((s) => {
          totals[s.playerId] = (totals[s.playerId] || 0) + (s.pointsAfterMultiplier || 0);
        });
        setPriorTotals(totals);
      })
      .catch((err) => setLoadError(`Failed to load prior weeks: ${err}`));
  }, [leagueId, currentWeek, mode]);

  React.useEffect(() => {
    if (!leagueId || mode !== "weeks") return;
    let cancelled = false;
    setWeeklyByWeek(null);
    const priorWeeks = Array.from({ length: Math.max(0, Math.min(currentWeek, 19) - 1) }, (_, i) => i + 1);
    if (priorWeeks.length === 0) {
      setWeeklyByWeek(new Map());
      return;
    }
    Promise.all(priorWeeks.map((w) => firebaseUtils.getWeeklyScores(leagueId, w)))
      .then((weeks) => {
        if (cancelled) return;
        const map = new Map<number, Map<string, number>>();
        weeks.forEach((scores, i) => {
          const byPlayer = new Map<string, number>();
          scores.forEach((s: { playerId: string; pointsAfterMultiplier?: number }) => {
            byPlayer.set(s.playerId, s.pointsAfterMultiplier || 0);
          });
          map.set(priorWeeks[i], byPlayer);
        });
        setWeeklyByWeek(map);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(`Failed to load weekly scores: ${err}`);
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId, currentWeek, mode]);

  const activePlayers = players.filter((p) => !p.removedFromLeague);
  const colorByPlayerId: { [playerId: string]: string } = {};
  activePlayers.forEach((p, i) => {
    colorByPlayerId[p.id] = PLAYER_LINE_COLORS[i % PLAYER_LINE_COLORS.length];
  });

  const pickLookup: { [playerId: string]: { [gameId: string]: RecapPickCell } } = {};
  picks.forEach((p) => {
    if (!pickLookup[p.playerId]) pickLookup[p.playerId] = {};
    pickLookup[p.playerId][p.gameId] = {
      pickedTeam: p.pickedTeam,
      isCorrect: p.isCorrect,
      pointsAwarded: p.pointsAwarded,
    };
  });

  const weekPoints = (id: string) =>
    Object.values(pickLookup[id] || {}).reduce((sum, p) => sum + (p.pointsAwarded || 0), 0);
  const startingPoints = mode === "season" ? priorTotals ?? undefined : undefined;
  const endPoints = (id: string) => (startingPoints?.[id] || 0) + weekPoints(id);
  const rankedPlayers = [...activePlayers].sort(
    (a, b) => endPoints(b.id) - endPoints(a.id) || a.name.localeCompare(b.name)
  );
  const hasFinals = games.some((g) => g.result);
  // Through the selected week, but stop before a week that has no finals yet.
  const endWeek = hasFinals ? currentWeek : currentWeek - 1;
  const weekNums = Array.from({ length: Math.max(0, endWeek) }, (_, i) => i + 1);
  const pointsInWeek = (id: string, week: number) => {
    if (week === currentWeek) return weekPoints(id);
    return weeklyByWeek?.get(week)?.get(id) || 0;
  };
  const weekSeries = [...activePlayers]
    .sort((a, b) => {
      const total = (id: string) => weekNums.reduce((sum, w) => sum + pointsInWeek(id, w), 0);
      return total(b.id) - total(a.id) || a.name.localeCompare(b.name);
    })
    .map((player) => {
      let cum = 0;
      const values = [
        0,
        ...weekNums.map((w) => {
          cum += pointsInWeek(player.id, w);
          return cum;
        }),
      ];
      return progressSeries(player, colorByPlayerId[player.id] || PLAYER_LINE_COLORS[0], values);
    });
  const blurb =
    mode === "weeks"
      ? endWeek < 1
        ? "No weeks scored yet."
        : `Cumulative points after each week, through Week ${endWeek}.`
      : mode === "week"
      ? "Running point totals after each final, in pick-sheet order."
      : currentWeek <= 1
      ? "Season totals. Week 1 is the first week, so everyone starts at 0."
      : `Season totals, starting from where everyone stood after Week ${currentWeek - 1}.`;

  return (
    <div className="p-4">
      <WeekSelector currentWeek={currentWeek} officialWeek={league?.currentWeek} onChange={setCurrentWeek} />
      <h2 className="text-2xl font-bold mb-1">
        {mode === "weeks" ? "Week by Week" : `Week ${currentWeek} Progress`}
      </h2>
      <div className="flex items-center gap-3 mb-4">
        <div className="inline-flex rounded border overflow-hidden text-sm">
          {(
            [
              ["week", "This week"],
              ["season", "Season standings"],
              ["weeks", "Week by week"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              onClick={() => setMode(value)}
              className={`px-3 py-1.5 font-medium transition ${
                mode === value ? "bg-blue-500 text-white" : "bg-white hover:bg-gray-100"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-sm text-gray-600">{blurb}</p>
      </div>
      {loading ||
      loadingPicks ||
      (mode === "season" && !priorTotals && !loadError) ||
      (mode === "weeks" && !weeklyByWeek && !loadError) ? (
        <div className="text-sm text-gray-600">Loading...</div>
      ) : loadError ? (
        <div className="text-sm text-red-600">{loadError}</div>
      ) : mode === "weeks" && endWeek < 1 ? (
        <div className="text-sm text-gray-600">No weeks scored yet.</div>
      ) : mode !== "weeks" && !hasFinals ? (
        <div className="text-sm text-gray-600">No finals yet this week.</div>
      ) : (
        <div ref={setChartBox} className="border rounded bg-white overflow-hidden">
          {chartSize.width > 0 &&
            (mode === "weeks" ? (
              <ProgressLineChart
                series={weekSeries}
                xLabels={["Start", ...weekNums.map((w) => `Wk ${w}`)]}
                fromZero
                width={chartSize.width}
                height={chartSize.height}
                ariaLabel={`Cumulative points after each week, through Week ${endWeek}`}
              />
            ) : (
              <WeeklyProgressChart
                games={games}
                rankedPlayers={rankedPlayers}
                pickLookup={pickLookup}
                colorByPlayerId={colorByPlayerId}
                width={chartSize.width}
                height={chartSize.height}
                startingPoints={startingPoints}
              />
            ))}
        </div>
      )}
    </div>
  );
}

export function WeeklySummary() {
  const { leagueId, playerId, players, standings, currentWeek, league } = useLeague();
  // What players open to — not whichever week the commissioner is browsing.
  const playerWeek = league?.currentWeek ?? currentWeek;
  const now = useNow();
  const [summaryWeek, setSummaryWeek] = useState(() => Math.max(1, playerWeek - 1));
  const [followDefault, setFollowDefault] = useState(true);
  const [playerWeekLockGames, setPlayerWeekLockGames] = useState<
    Array<{ timeTBD: boolean; isLocked: boolean; isManuallyLocked: boolean; gameTime: Date | null }>
  >([]);
  // Only trust lock games once they match playerWeek — otherwise advancing
  // reuses last week's locked slate and the recap jumps forward early.
  const [lockGamesForWeek, setLockGamesForWeek] = useState<number | null>(null);
  const [summaryGames, setSummaryGames] = useState<schema.UIGame[]>([]);
  const [summaryPicks, setSummaryPicks] = useState<schema.PickDoc[]>([]);
  const [nextWeekGames, setNextWeekGames] = useState<schema.UIGame[]>([]);
  const [nextWeekPickByGame, setNextWeekPickByGame] = useState<{ [gameId: string]: string }>({});
  const [weekTiebreaker, setWeekTiebreaker] = useState<schema.WeeklyTiebreakerDoc | null>(null);
  const [weekTbGuesses, setWeekTbGuesses] = useState<schema.TiebreakerGuessDoc[]>([]);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const nextWeek = summaryWeek + 1;

  const recapDefault = defaultRecapWeek(
    playerWeek,
    lockGamesForWeek === playerWeek ? playerWeekLockGames : [],
    now,
  );

  // Stay on last week after "Make Week N current for players" until that
  // week's first kickoff (TNF) locks — then the recap opens on week N.
  React.useEffect(() => {
    if (!leagueId || playerWeek == null) return;
    let cancelled = false;
    setLockGamesForWeek(null);
    (async () => {
      try {
        const gamesData = await firebaseUtils.getGamesForWeek(leagueId, playerWeek);
        if (cancelled) return;
        setPlayerWeekLockGames(
          gamesData.map((g) => ({
            timeTBD: !!g.timeTBD,
            isLocked: !!g.isLocked,
            isManuallyLocked: !!g.isManuallyLocked,
            gameTime: g.gameTime ? g.gameTime.toDate() : null,
          })),
        );
        setLockGamesForWeek(playerWeek);
      } catch {
        if (cancelled) return;
        setPlayerWeekLockGames([]);
        setLockGamesForWeek(playerWeek);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [leagueId, playerWeek]);

  React.useEffect(() => {
    if (followDefault) setSummaryWeek(recapDefault);
  }, [recapDefault, followDefault]);

  function selectSummaryWeek(week: number) {
    setSummaryWeek(week);
    setFollowDefault(week === recapDefault);
  }

  React.useEffect(() => {
    if (!leagueId) return;
    setLoadingSummary(true);
    (async () => {
      try {
      const [gamesData, picksData, upcomingGames, myUpcomingPicks, tb, guesses] = await Promise.all([
        firebaseUtils.getGamesForWeek(leagueId, summaryWeek),
        firebaseUtils.getAllPicksForWeek(leagueId, summaryWeek),
        firebaseUtils.getGamesForWeek(leagueId, nextWeek),
        playerId
          ? firebaseUtils.getPlayerWeeklyPicks(leagueId, playerId, nextWeek)
          : Promise.resolve([] as schema.PickDoc[]),
        firebaseUtils.getWeeklyTiebreaker(leagueId, summaryWeek),
        firebaseUtils.getAllTiebreakerGuessesForWeek(leagueId, summaryWeek).catch(() => [] as schema.TiebreakerGuessDoc[]),
      ]);
      const toUIGame = (g: schema.GameDoc): schema.UIGame => ({
        id: g.id,
        week: g.week,
        order: g.order,
        playoffMultiplier: g.playoffMultiplier,
        homeTeam: g.homeTeam,
        awayTeam: g.awayTeam,
        gameTime: g.gameTime ? g.gameTime.toDate() : null,
        timeTBD: g.timeTBD,
        isLocked: g.isLocked,
        result: g.result,
      });
      setSummaryGames(gamesData.map(toUIGame).sort((a, b) => a.order - b.order));
      setSummaryPicks(picksData);
      setNextWeekGames(upcomingGames.map(toUIGame).sort((a, b) => a.order - b.order));
      const upcomingMap: { [gameId: string]: string } = {};
      myUpcomingPicks.forEach((p) => {
        upcomingMap[p.gameId] = p.pickedTeam;
      });
      setNextWeekPickByGame(upcomingMap);
      setWeekTiebreaker(tb);
      setWeekTbGuesses(guesses);
    } catch (err) {
      console.error("Failed to load the weekly recap", err);
    } finally {
      setLoadingSummary(false);
    }
    })();
  }, [leagueId, playerId, summaryWeek, nextWeek]);

  const recapPlayers = players.filter((p) => !p.removedFromLeague);

  const pickLookup: {
    [playerId: string]: {
      [gameId: string]: { pickedTeam: string; isCorrect?: boolean; pointsAwarded?: number };
    };
  } = {};
  summaryPicks.forEach((p) => {
    if (!pickLookup[p.playerId]) pickLookup[p.playerId] = {};
    pickLookup[p.playerId][p.gameId] = {
      pickedTeam: p.pickedTeam,
      isCorrect: p.isCorrect,
      pointsAwarded: p.pointsAwarded,
    };
  });

  const tbGuessByPlayer = new Map<string, number>();
  weekTbGuesses.forEach((g) => tbGuessByPlayer.set(g.playerId, g.guess));

  function tiebreakerDistance(playerId: string): number {
    const answer = weekTiebreaker?.answer;
    if (answer === null || answer === undefined) return Number.POSITIVE_INFINITY;
    const guess = tbGuessByPlayer.get(playerId);
    if (guess === undefined) return Number.POSITIVE_INFINITY;
    if (weekTiebreaker?.rule === "closest_without_going_over") {
      if (guess <= answer) return answer - guess;
      return 1_000_000 + (guess - answer);
    }
    return Math.abs(guess - answer);
  }

  const weeklyResults = recapPlayers.map((player) => {
    const theirPicks = summaryPicks.filter((p) => p.playerId === player.id);
    const points = theirPicks.reduce((sum, p) => sum + (p.pointsAwarded || 0), 0);
    const correct = theirPicks.filter((p) => p.isCorrect).length;
    return { player, points, correct };
  });
  weeklyResults.sort(
    (a, b) =>
      b.points - a.points ||
      tiebreakerDistance(a.player.id) - tiebreakerDistance(b.player.id) ||
      b.correct - a.correct ||
      a.player.name.localeCompare(b.player.name)
  );
  const pointsByRecapPlayer = new Map(weeklyResults.map((r) => [r.player.id, r.points]));
  const recapColumns = [...recapPlayers].sort((a, b) =>
    compareWeeklyColumns(a, b, (id) => pointsByRecapPlayer.get(id) || 0, playerId)
  );

  const answer: number | null =
    weekTiebreaker?.answer === null || weekTiebreaker?.answer === undefined
      ? null
      : weekTiebreaker.answer;
  const closestGuessIds = new Set<string>();
  if (answer !== null) {
    const guessers = recapPlayers.filter((p) => tbGuessByPlayer.has(p.id)).map((p) => p.id);
    firebaseUtils
      .winningTiebreakerPlayerIds(
        guessers,
        tbGuessByPlayer,
        answer,
        weekTiebreaker?.rule ?? "closest"
      )
      .forEach((id) => closestGuessIds.add(id));
  }

  const tiedAtTop =
    weeklyResults.length >= 2 &&
    weeklyResults[0].points > 0 &&
    weeklyResults[0].points === weeklyResults[1].points;
  const tbWinnerIds = new Set<string>();
  if (tiedAtTop) {
    const topPoints = weeklyResults[0].points;
    const tiedIds = weeklyResults.filter((r) => r.points === topPoints).map((r) => r.player.id);
    const fromGuesses =
      weekTiebreaker?.answer !== null && weekTiebreaker?.answer !== undefined
        ? firebaseUtils.winningTiebreakerPlayerIds(
            tiedIds,
            tbGuessByPlayer,
            weekTiebreaker.answer,
            weekTiebreaker.rule ?? "closest"
          )
        : [];
    const fromDoc = weekTiebreaker?.resolvedWinnerIds || [];
    [...fromGuesses, ...fromDoc, weeklyResults[0].player.id].forEach((id) => {
      if (tiedIds.includes(id)) tbWinnerIds.add(id);
    });
  }

  const seasonRows = standings.filter((s) => recapPlayers.some((p) => p.id === s.playerId));
  const nextWeekPickedGames = nextWeekGames.filter((g) => nextWeekPickByGame[g.id]);

  return (
    <div className="p-4 max-w-6xl">
      <h2 className="text-2xl font-bold mb-3">Weekly Recap</h2>

      <WeekSelector currentWeek={summaryWeek} officialWeek={recapDefault} onChange={selectSummaryWeek} />

      {loadingSummary ? (
        <div className="text-sm text-gray-600 mb-6">Loading...</div>
      ) : (
        <>
          {weekTiebreaker?.question ? (
            <p className="text-sm text-gray-700 mb-2">
              {weekTiebreaker.question}
              {answer !== null && (
                <span className="font-semibold"> · Answer {formatTiebreakerNumber(answer)}</span>
              )}
            </p>
          ) : (
            <p className="text-sm font-semibold text-amber-800 mb-2">
              No tiebreaker question is set for Week {summaryWeek}.
            </p>
          )}

          {/* Everyone's picks, color-coded, for the week that just locked */}
          <div className="mb-6 overflow-x-auto border rounded">
            <table className="w-full text-xs border-collapse table-fixed">
              <thead>
                <tr>
                  <th className="p-1 bg-gray-100 sticky left-0 text-left w-20">Game</th>
                  {recapColumns.map((p) => (
                    <th
                      key={p.id}
                      className="px-0 py-1 bg-gray-100 text-center whitespace-nowrap overflow-hidden"
                      title={p.name}
                    >
                      {p.shortName || p.name.slice(0, 5)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {summaryGames.map((g) => (
                  <tr key={g.id}>
                    <td className="p-1 font-semibold whitespace-nowrap sticky left-0 bg-white">
                      {g.awayTeam}@{g.homeTeam}
                    </td>
                    {recapColumns.map((p) => {
                      const pick = pickLookup[p.id]?.[g.id];
                      if (!pick) {
                        return (
                          <td key={p.id} className="p-0.5">
                            <div className="w-full h-9 box-border border-2 border-dashed border-gray-200 rounded flex items-center justify-center text-[10px] text-gray-300 mx-auto">
                              —
                            </div>
                          </td>
                        );
                      }
                      const colors = getTeamColor(pick.pickedTeam);
                      const isFinal = !!g.result;
                      const showPoints =
                        isFinal && pick.isCorrect === true && pick.pointsAwarded !== undefined;
                      const borderColor =
                        pick.isCorrect === true
                          ? "#16a34a"
                          : pick.isCorrect === false
                          ? "#dc2626"
                          : "transparent";
                      const isLoss = pick.isCorrect === false;
                      return (
                        <td key={p.id} className="p-0.5">
                          <div
                            className="w-full h-9 box-border border-2 rounded flex flex-col items-center justify-center leading-none mx-auto"
                            style={{
                              background: isLoss ? "#ffffff" : colors.bg,
                              color: isLoss ? "#6b7280" : colors.fg,
                              borderColor,
                            }}
                          >
                            <span className="text-[10px] font-bold">{pick.pickedTeam}</span>
                            {showPoints && (
                              <span className="text-[9px] font-semibold">({pick.pointsAwarded})</span>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr className="border-t">
                  <td className="p-1 font-semibold whitespace-nowrap sticky left-0 bg-white">
                    <div>TB</div>
                    {answer !== null && (
                      <div className="text-[10px] font-bold text-green-700">
                        {formatTiebreakerNumber(answer)}
                      </div>
                    )}
                  </td>
                  {recapColumns.map((p) => {
                    const guess = tbGuessByPlayer.get(p.id);
                    if (guess === undefined) {
                      return (
                        <td key={p.id} className="p-0.5">
                          <div className="w-full h-9 box-border border-2 border-dashed border-gray-200 rounded flex items-center justify-center text-[10px] text-gray-300 mx-auto">
                            —
                          </div>
                        </td>
                      );
                    }
                    const closest = closestGuessIds.has(p.id);
                    const carried = weekTbGuesses.find((g) => g.playerId === p.id)?.carriedForward;
                    return (
                      <td key={p.id} className="p-0.5">
                        <div
                          className={`w-full h-9 box-border border-2 rounded flex flex-col items-center justify-center leading-none mx-auto ${
                            closest ? "bg-green-50 border-green-600" : "bg-gray-50 border-transparent"
                          }`}
                          title={carried ? "Carried forward from an earlier week" : undefined}
                        >
                          <span className="text-[10px] font-bold text-gray-800">
                            {formatTiebreakerNumber(guess)}
                          </span>
                          {answer !== null && (
                            <span className={`text-[9px] font-semibold ${closest ? "text-green-700" : "text-gray-500"}`}>
                              {formatTiebreakerDiff(guess, answer)}
                            </span>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>

          <div className="mb-8 grid grid-cols-2 gap-3 items-start">
            <div className="border rounded overflow-hidden min-w-0">
              <div className="bg-gray-100 px-2 py-1.5 text-xs font-bold">Week {summaryWeek} results</div>
              <table className="w-full text-xs">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="text-left p-1.5 w-6">#</th>
                    <th className="text-left p-1.5">Player</th>
                    <th className="text-right p-1.5">Pts</th>
                    <th className="text-right p-1.5">W</th>
                  </tr>
                </thead>
                <tbody>
                  {weeklyResults.map((r, i) => (
                    <tr key={r.player.id} className="border-t">
                      <td className="p-1.5 text-gray-500">{i + 1}</td>
                      <td className="p-1.5 max-w-[9rem]">
                        <div className="truncate" title={r.player.name}>
                          {r.player.name}
                        </div>
                        {tbWinnerIds.has(r.player.id) && (
                          <div className="text-[10px] font-bold text-gray-800 leading-tight whitespace-nowrap">
                            Won on tiebreaker
                          </div>
                        )}
                      </td>
                      <td className="p-1.5 text-right font-semibold">{r.points}</td>
                      <td className="p-1.5 text-right">{r.correct}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="border rounded overflow-hidden min-w-0">
              <div className="bg-gray-100 px-2 py-1.5 text-xs font-bold">Season standings</div>
              <table className="w-full text-xs">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="text-left p-1.5 w-6">#</th>
                    <th className="text-left p-1.5">Player</th>
                    <th className="text-right p-1.5">Pts</th>
                    <th className="text-right p-1.5">W</th>
                  </tr>
                </thead>
                <tbody>
                  {seasonRows.map((s) => (
                    <tr key={s.playerId} className="border-t">
                      <td className="p-1.5 text-gray-500">{s.rank}</td>
                      <td className="p-1.5 max-w-[7.5rem] truncate" title={s.playerName}>
                        {s.playerName}
                      </td>
                      <td className="p-1.5 text-right font-semibold">{s.totalPoints}</td>
                      <td className="p-1.5 text-right">{s.totalCorrect}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <h3 className="text-sm font-bold mb-1">My Week {nextWeek} Picks</h3>
      {nextWeekPickedGames.length === 0 ? (
        <div className="text-xs text-gray-500 mb-4">
          {nextWeekGames.length === 0
            ? `No Week ${nextWeek} games yet.`
            : `No picks made yet for Week ${nextWeek}.`}
        </div>
      ) : (
        <div className="flex flex-col gap-px w-20 mb-4">
          {nextWeekPickedGames.map((g) => {
            const pick = nextWeekPickByGame[g.id];
            const colors = getTeamColor(pick);
            return (
              <div
                key={g.id}
                className="text-[11px] font-bold text-center py-0.5"
                style={{ background: colors.bg, color: colors.fg }}
                title={`${g.awayTeam} @ ${g.homeTeam}`}
              >
                {pick}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// TIEBREAKER RECORD - season-long, how close each guess was
// ============================================================================

export function TiebreakerRecordScreen() {
  const { leagueId, playerId, players } = useLeague();
  const [weeks, setWeeks] = useState<schema.WeeklyTiebreakerDoc[]>([]);
  const [guesses, setGuesses] = useState<schema.TiebreakerGuessDoc[]>([]);
  const [loadingRecord, setLoadingRecord] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  React.useEffect(() => {
    if (!leagueId) return;
    setLoadingRecord(true);
    setLoadError(null);
    Promise.all([
      firebaseUtils.getWeeklyTiebreakers(leagueId),
      firebaseUtils.getVisibleTiebreakerGuesses(leagueId),
    ])
      .then(([weekDocs, guessDocs]) => {
        setWeeks(weekDocs);
        setGuesses(guessDocs);
      })
      .catch((err) => setLoadError(`Failed to load tiebreakers: ${err}`))
      .finally(() => setLoadingRecord(false));
  }, [leagueId]);

  const roster = players.filter((p) => !p.removedFromLeague);
  const guessAt = new Map<string, schema.TiebreakerGuessDoc>();
  guesses.forEach((g) => guessAt.set(`${g.playerId}_${g.week}`, g));

  const scoredWeeks = weeks
    .filter((w) => w.answer !== null && w.answer !== undefined)
    .filter((w) => roster.some((p) => guessAt.has(`${p.id}_${w.week}`)))
    .sort((a, b) => a.week - b.week);

  const rows = roster.map((player) => {
    let totalOff = 0;
    let weeksGuessed = 0;
    let timesClosest = 0;
    scoredWeeks.forEach((week) => {
      const guess = guessAt.get(`${player.id}_${week.week}`);
      if (!guess || week.answer === null || week.answer === undefined) return;
      weeksGuessed += 1;
      totalOff += absoluteTiebreakerDiff(guess.guess, week.answer);
      const guessers = roster.filter((p) => guessAt.has(`${p.id}_${week.week}`)).map((p) => p.id);
      const values = new Map<string, number>();
      guessers.forEach((id) => {
        const g = guessAt.get(`${id}_${week.week}`);
        if (g) values.set(id, g.guess);
      });
      const closest = firebaseUtils.winningTiebreakerPlayerIds(
        guessers,
        values,
        week.answer,
        week.rule ?? "closest"
      );
      if (closest.includes(player.id)) timesClosest += 1;
    });
    return {
      player,
      weeksGuessed,
      totalOff: Math.round(totalOff * 100) / 100,
      avgOff: weeksGuessed === 0 ? null : Math.round((totalOff / weeksGuessed) * 10) / 10,
      timesClosest,
    };
  });
  rows.sort(
    (a, b) =>
      (a.avgOff ?? Number.POSITIVE_INFINITY) - (b.avgOff ?? Number.POSITIVE_INFINITY) ||
      b.timesClosest - a.timesClosest ||
      a.player.name.localeCompare(b.player.name)
  );

  return (
    <div>
      <p className="text-xs text-gray-500 mb-3">
        How far off each guess was, once that week's answer is in. Closest follows that week's rule.
        Avg off is the average distance, over or under.
      </p>
      {loadingRecord ? (
        <div className="text-sm text-gray-600">Loading...</div>
      ) : loadError ? (
        <div className="text-sm text-red-600">{loadError}</div>
      ) : scoredWeeks.length === 0 ? (
        <div className="text-sm text-gray-600">No tiebreaker answers yet.</div>
      ) : (
        <>
          <div className="border rounded overflow-hidden mb-6">
            <table className="w-full text-xs">
              <thead className="bg-gray-50">
                <tr>
                  <th className="text-left p-1.5 w-6">#</th>
                  <th className="text-left p-1.5">Player</th>
                  <th className="text-right p-1.5">Weeks</th>
                  <th className="text-right p-1.5">Avg off</th>
                  <th className="text-right p-1.5">Total off</th>
                  <th className="text-right p-1.5" title="Weeks they had the closest guess in the league">
                    Closest
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr
                    key={r.player.id}
                    className={`border-t ${r.player.id === playerId ? "bg-blue-50 font-semibold" : ""}`}
                  >
                    <td className="p-1.5 text-gray-500">{r.weeksGuessed === 0 ? "—" : i + 1}</td>
                    <td className="p-1.5">{r.player.name}</td>
                    <td className="p-1.5 text-right">{r.weeksGuessed}</td>
                    <td className="p-1.5 text-right">{r.avgOff === null ? "—" : r.avgOff.toFixed(1)}</td>
                    <td className="p-1.5 text-right">{r.weeksGuessed === 0 ? "—" : r.totalOff}</td>
                    <td className="p-1.5 text-right">{r.timesClosest}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="overflow-x-auto border rounded">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr>
                  <th className="p-1 bg-gray-100 sticky left-0 text-left min-w-[7rem]">Week</th>
                  {rows.map((r) => (
                    <th
                      key={r.player.id}
                      className={`px-0.5 py-1 text-center whitespace-nowrap ${
                        r.player.id === playerId ? "bg-blue-50" : "bg-gray-100"
                      }`}
                      title={r.player.name}
                    >
                      {r.player.shortName || r.player.name.slice(0, 5)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {scoredWeeks.map((week) => {
                  const weekAnswer = week.answer as number;
                  const guessers = roster.filter((p) => guessAt.has(`${p.id}_${week.week}`)).map((p) => p.id);
                  const values = new Map<string, number>();
                  guessers.forEach((id) => {
                    const g = guessAt.get(`${id}_${week.week}`);
                    if (g) values.set(id, g.guess);
                  });
                  const closest = new Set(
                    firebaseUtils.winningTiebreakerPlayerIds(
                      guessers,
                      values,
                      weekAnswer,
                      week.rule ?? "closest"
                    )
                  );
                  return (
                    <tr key={week.week} className="border-t">
                      <td className="p-1 sticky left-0 bg-white" title={week.question}>
                        <div className="font-semibold whitespace-nowrap">Week {week.week}</div>
                        <div className="text-[10px] text-gray-500 truncate max-w-[9rem]">{week.question}</div>
                        <div className="text-[10px] font-bold text-green-700">
                          {formatTiebreakerNumber(weekAnswer)}
                        </div>
                      </td>
                      {rows.map((r) => {
                        const guess = guessAt.get(`${r.player.id}_${week.week}`);
                        if (!guess) {
                          return (
                            <td key={r.player.id} className="p-0.5 text-center text-gray-300">
                              —
                            </td>
                          );
                        }
                        const isClosest = closest.has(r.player.id);
                        return (
                          <td key={r.player.id} className="p-0.5">
                            <div
                              className={`rounded px-0.5 py-0.5 text-center leading-none ${
                                isClosest ? "bg-green-50 text-green-800" : "text-gray-700"
                              }`}
                              title={guess.carriedForward ? "Carried forward from an earlier week" : undefined}
                            >
                              <div className="text-[10px] font-bold">{formatTiebreakerNumber(guess.guess)}</div>
                              <div className={`text-[9px] font-semibold ${isClosest ? "text-green-700" : "text-gray-500"}`}>
                                {formatTiebreakerDiff(guess.guess, weekAnswer)}
                              </div>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

// ============================================================================
// MAIN APP COMPONENT
// ============================================================================

type ViewType = "picks" | "mysummary" | "everyonespicks" | "progress" | "whatif" | "commishwhatif" | "standings" | "payouts" | "playoffs" | "commissioner" | "summary" | "members" | "polls" | "dfl";

function PlayoffsScreen() {
  const { leagueId, league } = useLeague();
  const [playoffStandings, setPlayoffStandings] = useState<schema.UIStanding[]>([]);

  React.useEffect(() => {
    if (!leagueId || !league) return;
    firebaseUtils
      .getPlayoffStandings(leagueId, league.season)
      .then(setPlayoffStandings)
      .catch(() => setPlayoffStandings([]));
  }, [leagueId, league?.season]);

  return (
    <div>
      <div className="p-4 pb-0">
        <h2 className="text-2xl font-bold mb-1">Playoffs</h2>
        <p className="text-sm text-gray-600 mb-4 max-w-2xl">
          Same contrarian count as the regular season. Wild Card pays 1x, Divisional 1.25x,
          Conference 1.5x, and the Super Bowl 2x. The fraction is dropped, and these points
          stay off the regular-season table. Bingo is part of this page.
        </p>
        <div className="border rounded bg-white max-w-md">
          <div className="px-3 py-2 border-b text-sm font-bold">Standings</div>
          {playoffStandings.length === 0 ? (
            <p className="px-3 py-2 text-xs text-gray-500">No playoff games scored yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-gray-500">
                  <th className="text-left px-3 py-1 font-semibold">Rank</th>
                  <th className="text-left py-1 font-semibold">Player</th>
                  <th className="text-right px-3 py-1 font-semibold">Points</th>
                  <th className="text-right px-3 py-1 font-semibold">Behind</th>
                </tr>
              </thead>
              <tbody>
                {playoffStandings.map((row) => (
                  <tr key={row.playerId} className="border-t">
                    <td className="px-3 py-1">{row.rank}</td>
                    <td className="py-1">{row.playerName}</td>
                    <td className="text-right px-3 py-1 font-semibold">{row.totalPoints}</td>
                    <td className="text-right px-3 py-1">
                      {row.rank === 1 ? "–" : playoffStandings[0].totalPoints - row.totalPoints}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      <BingoScreen />
    </div>
  );
}

// A blank scores nothing, which would help someone finish last. On this
// board a miss counts as the points that game paid the correct side, whichever
// team was filled in. A fill-in marked late keeps that player's own result.

type DflGame = {
  id: string;
  week: number;
  order: number;
  awayTeam: string;
  homeTeam: string;
};

export function DflScoreboardScreen() {
  const { leagueId, playerId, players, standings, loading } = useLeague();
  const [picks, setPicks] = useState<schema.PickDoc[]>([]);
  const [closed, setClosed] = useState<DflGame[]>([]);
  const [loadingBoard, setLoadingBoard] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingPickId, setSavingPickId] = useState<string | null>(null);

  useEffect(() => {
    if (!leagueId) return;
    let cancelled = false;
    (async () => {
      setLoadingBoard(true);
      setLoadError(null);
      try {
        const [games, loadedPicks] = await Promise.all([
          firebaseUtils.getAllGamesForLeague(leagueId),
          firebaseUtils.getAllPicksForLeague(leagueId),
        ]);
        if (cancelled) return;
        const now = new Date();
        const lockable = games.map((g) => ({
          gameTime: g.gameTime ? g.gameTime.toDate() : null,
          timeTBD: g.timeTBD,
          isLocked: g.isLocked,
          isManuallyLocked: g.isManuallyLocked,
          result: g.result,
          id: g.id,
          week: g.week,
          order: g.order,
          awayTeam: g.awayTeam,
          homeTeam: g.homeTeam,
        }));
        setClosed(
          lockable.filter(
            (g) =>
              g.week > 0 &&
              g.week < 19 &&
              (!!g.result || g.isLocked || !!g.isManuallyLocked || isPastLock(g, lockable, now))
          )
        );
        setPicks(loadedPicks);
      } catch (err) {
        if (!cancelled) setLoadError(`Failed to load the DFL board: ${err}`);
      } finally {
        if (!cancelled) setLoadingBoard(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [leagueId]);

  const nameById = useMemo(() => {
    const names = new Map<string, string>();
    players.forEach((p) => names.set(p.id, p.name.trim()));
    return names;
  }, [players]);

  const gamePaid = useMemo(() => {
    const paid = new Map<string, number>();
    const closedIds = new Set(closed.map((g) => g.id));
    picks.forEach((p) => {
      if (!closedIds.has(p.gameId) || p.week === 0) return;
      const points = p.pointsAwarded || 0;
      if (points > (paid.get(p.gameId) || 0)) paid.set(p.gameId, points);
    });
    return paid;
  }, [closed, picks]);

  const board = useMemo(() => {
    const closedIds = new Set(closed.map((g) => g.id));
    const ownGames = new Map<string, Set<string>>();
    const randomOutcome = new Map<string, number>();
    picks.forEach((p) => {
      if (!closedIds.has(p.gameId) || p.week === 0) return;
      const countsAsOwn = !p.isWildcard || p.dflCountsAs === "late";
      if (countsAsOwn) {
        if (!ownGames.has(p.playerId)) ownGames.set(p.playerId, new Set());
        ownGames.get(p.playerId)!.add(p.gameId);
        return;
      }
      randomOutcome.set(p.playerId, (randomOutcome.get(p.playerId) || 0) + (p.pointsAwarded || 0));
    });
    const seasonPts = new Map(standings.map((s) => [s.playerId, s.totalPoints]));
    const rows = players
      .filter((p) => !p.removedFromLeague)
      .map((p) => {
        const own = ownGames.get(p.id) || new Set<string>();
        const missedGames = closed.filter((g) => !own.has(g.id));
        const missPoints = missedGames.reduce((sum, g) => sum + (gamePaid.get(g.id) || 0), 0);
        const season = seasonPts.get(p.id) || 0;
        return {
          id: p.id,
          name: p.name,
          season,
          missed: missedGames.length,
          missPoints,
          total: season - (randomOutcome.get(p.id) || 0) + missPoints,
        };
      })
      .sort((a, b) => a.total - b.total || a.season - b.season || a.name.localeCompare(b.name));
    return { rows };
  }, [closed, gamePaid, picks, players, standings]);

  const fillIns = useMemo(() => {
    const gameById = new Map(closed.map((g) => [g.id, g]));
    return picks
      .filter((p) => p.isWildcard && p.week > 0 && gameById.has(p.gameId))
      .map((p) => {
        const game = gameById.get(p.gameId)!;
        return {
          id: p.id,
          week: p.week,
          order: game.order,
          matchup: `${game.awayTeam} @ ${game.homeTeam}`,
          playerId: p.playerId,
          playerName: nameById.get(p.playerId) || "Unknown",
          pickedTeam: p.pickedTeam,
          points: p.pointsAwarded || 0,
          gamePaid: gamePaid.get(p.gameId) || 0,
          countsAs: p.dflCountsAs === "late" ? ("late" as const) : ("random" as const),
        };
      })
      .sort(
        (a, b) =>
          a.week - b.week ||
          a.order - b.order ||
          a.matchup.localeCompare(b.matchup) ||
          a.playerName.localeCompare(b.playerName)
      );
  }, [closed, gamePaid, picks, nameById]);

  const setTreatment = async (pickId: string, countsAs: "random" | "late") => {
    if (!leagueId) return;
    const previous = picks;
    setPicks((current) =>
      current.map((p) => (p.id === pickId ? { ...p, dflCountsAs: countsAs } : p))
    );
    setSavingPickId(pickId);
    setLoadError(null);
    try {
      await firebaseUtils.setPickDflTreatment(leagueId, pickId, countsAs);
    } catch (err) {
      setPicks(previous);
      setLoadError(`Could not save that: ${err}`);
    } finally {
      setSavingPickId((current) => (current === pickId ? null : current));
    }
  };

  if (loading || loadingBoard) return <div className="p-4">Loading...</div>;

  return (
    <div className="p-4">
      <h2 className="text-2xl font-bold mb-1">DFL Scoreboard</h2>
      <p className="text-sm text-gray-600 mb-4 max-w-xl">
        Lowest total is last place. A missed pick counts as the points that game paid, whichever
        side was filled in. Mark it Late if they got the pick in, and it scores like their own.
        This does not change the real standings. {closed.length} games are closed.
      </p>
      {loadError && <p className="text-sm text-red-600 mb-3">{loadError}</p>}
      <table className="border-collapse text-sm mb-8">
        <thead>
          <tr className="border-b-2 text-left">
            <th className="py-2 pr-3">#</th>
            <th className="py-2 pr-4">Player</th>
            <th className="py-2 pr-4 text-right">Season</th>
            <th className="py-2 pr-4 text-right">Missed</th>
            <th className="py-2 pr-4 text-right">Miss pts</th>
            <th className="py-2 text-right">DFL total</th>
          </tr>
        </thead>
        <tbody>
          {board.rows.map((row, i) => (
            <tr key={row.id} className={`border-b ${row.id === playerId ? "bg-blue-50" : ""}`}>
              <td className="py-1.5 pr-3 text-gray-500">{i + 1}</td>
              <td className="py-1.5 pr-4 font-medium">{row.name.trim()}</td>
              <td className="py-1.5 pr-4 text-right">{row.season}</td>
              <td className="py-1.5 pr-4 text-right">{row.missed}</td>
              <td className="py-1.5 pr-4 text-right">{row.missPoints}</td>
              <td className="py-1.5 text-right font-semibold">{row.total}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3 className="text-lg font-bold mb-1">Fill-ins</h3>
      <p className="text-sm text-gray-600 mb-3 max-w-xl">
        {fillIns.length} picks you entered. Random gives them what that game paid. Late means they
        got it in.
      </p>
      {fillIns.length === 0 ? (
        <p className="text-sm text-gray-500">No fill-ins on closed games.</p>
      ) : (
        <div className="max-w-xl border rounded bg-white divide-y">
          {fillIns.map((pick, index) => {
            const previous = fillIns[index - 1];
            const showGame = !previous || previous.week !== pick.week || previous.matchup !== pick.matchup;
            const saving = savingPickId === pick.id;
            return (
              <div key={pick.id}>
                {showGame && (
                  <div className="bg-gray-100 px-3 py-1.5 text-xs font-bold">
                    Week {pick.week} · {pick.matchup}
                  </div>
                )}
                <div className="flex items-center gap-2 px-3 py-1.5">
                  <span className="text-sm flex-1 min-w-0 truncate">{pick.playerName}</span>
                  <span className="text-xs text-gray-500 whitespace-nowrap">
                    {pick.pickedTeam} · game paid {pick.gamePaid}
                  </span>
                  <button
                    onClick={() => pick.countsAs !== "random" && setTreatment(pick.id, "random")}
                    disabled={saving}
                    className={`text-xs font-semibold px-2 py-1 rounded ${
                      pick.countsAs === "random"
                        ? "bg-amber-200 text-amber-950"
                        : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                    }`}
                  >
                    Random
                  </button>
                  <button
                    onClick={() => pick.countsAs !== "late" && setTreatment(pick.id, "late")}
                    disabled={saving}
                    className={`text-xs font-semibold px-2 py-1 rounded ${
                      pick.countsAs === "late"
                        ? "bg-blue-500 text-white"
                        : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                    }`}
                  >
                    Late
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// MEMBERS SCREEN - Roster with contact info and dues tracking (commissioner only)
// ============================================================================

export function MembersScreen() {
  const { players, setPlayerPaid, removePlayer, restorePlayer, updatePlayerPhone, updatePlayerShortName } =
    useLeague();
  const [confirmingRemove, setConfirmingRemove] = useState<string | null>(null);
  const [confirmingUnpay, setConfirmingUnpay] = useState<string | null>(null);
  const [editingPhone, setEditingPhone] = useState<string | null>(null);
  const [phoneDraft, setPhoneDraft] = useState("");
  const [editingShortName, setEditingShortName] = useState<string | null>(null);
  const [shortNameDraft, setShortNameDraft] = useState("");

  const activePlayers = players.filter((p) => !p.removedFromLeague);
  const removedPlayers = players.filter((p) => p.removedFromLeague);
  const paidCount = activePlayers.filter((p) => p.hasPaid).length;

  const startEditingPhone = (p: schema.PlayerDoc) => {
    setPhoneDraft(p.phone || "");
    setEditingPhone(p.id);
  };
  const savePhone = (playerId: string) => {
    updatePlayerPhone(playerId, phoneDraft.trim());
    setEditingPhone(null);
  };

  const startEditingShortName = (p: schema.PlayerDoc) => {
    setShortNameDraft(p.shortName || "");
    setEditingShortName(p.id);
  };
  const saveShortName = (playerId: string) => {
    updatePlayerShortName(playerId, shortNameDraft.trim());
    setEditingShortName(null);
  };

  return (
    <div className="p-4 max-w-2xl">
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-2xl font-bold">Members</h2>
        <span className="text-xs font-bold px-2 py-1 rounded-full bg-gray-100 text-gray-700">
          {paidCount} / {activePlayers.length} paid
        </span>
      </div>
      <p className="text-sm text-gray-600 mb-4">
        Names, emails, and phone numbers for everyone in the league, and who's paid their dues. The
        short nickname (max 5 characters) is only used to keep compact grids like Weekly Recap
        readable.
      </p>

      <div className="space-y-2">
        {activePlayers.map((p) => (
          <div
            key={p.id}
            className="flex items-center justify-between border rounded bg-white px-3 py-2"
          >
            <div>
              <div className="text-sm font-semibold">{p.name}</div>
              <div className="text-xs text-gray-500">{p.email}</div>
              {editingPhone === p.id ? (
                <div className="flex items-center gap-1 mt-1">
                  <input
                    type="tel"
                    value={phoneDraft}
                    onChange={(e) => setPhoneDraft(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && savePhone(p.id)}
                    placeholder="(555) 555-5555"
                    autoFocus
                    className="text-xs border rounded px-2 py-1 w-32"
                  />
                  <button
                    onClick={() => savePhone(p.id)}
                    className="text-xs font-semibold text-green-600"
                  >
                    Save
                  </button>
                  <button
                    onClick={() => setEditingPhone(null)}
                    className="text-xs text-gray-400"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => startEditingPhone(p)}
                  className="text-xs text-gray-500 hover:underline mt-0.5"
                >
                  {p.phone || <span className="text-gray-400 italic">Add phone number</span>}
                  {p.phone && <span className="text-gray-400"> ✎</span>}
                </button>
              )}
              {editingShortName === p.id ? (
                <div className="flex items-center gap-1 mt-1">
                  <input
                    type="text"
                    value={shortNameDraft}
                    onChange={(e) => setShortNameDraft(e.target.value.slice(0, 5))}
                    onKeyDown={(e) => e.key === "Enter" && saveShortName(p.id)}
                    placeholder="5 chars"
                    maxLength={5}
                    autoFocus
                    className="text-xs border rounded px-2 py-1 w-20"
                  />
                  <button
                    onClick={() => saveShortName(p.id)}
                    className="text-xs font-semibold text-green-600"
                  >
                    Save
                  </button>
                  <button
                    onClick={() => setEditingShortName(null)}
                    className="text-xs text-gray-400"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => startEditingShortName(p)}
                  className="text-xs text-gray-500 hover:underline mt-0.5 block"
                >
                  {p.shortName ? (
                    <>Nickname: {p.shortName}</>
                  ) : (
                    <span className="text-gray-400 italic">Add short nickname</span>
                  )}
                  {p.shortName && <span className="text-gray-400"> ✎</span>}
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              {p.hasPaid && confirmingUnpay === p.id ? (
                <div className="flex items-center gap-1">
                  <span className="text-xs text-gray-500">Mark unpaid?</span>
                  <button
                    onClick={() => {
                      setPlayerPaid(p.id, false);
                      setConfirmingUnpay(null);
                    }}
                    className="text-xs font-bold px-2 py-1.5 rounded bg-red-600 text-white"
                  >
                    Confirm
                  </button>
                  <button
                    onClick={() => setConfirmingUnpay(null)}
                    className="text-xs text-gray-500 px-1"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => (p.hasPaid ? setConfirmingUnpay(p.id) : setPlayerPaid(p.id, true))}
                  className={`text-xs font-bold px-3 py-1.5 rounded-full ${
                    p.hasPaid
                      ? "bg-green-100 text-green-700"
                      : "bg-red-100 text-red-700"
                  }`}
                >
                  {p.hasPaid ? "✓ Paid" : "Not paid"}
                </button>
              )}
              {/* Remove is only offered for someone who hasn't paid — booting
                  a paid member risks losing track of money already collected;
                  if that's genuinely needed, mark them unpaid first (its own
                  confirm step) so it's a deliberate two-step action. */}
              {!p.hasPaid &&
                (confirmingRemove === p.id ? (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => {
                        removePlayer(p.id);
                        setConfirmingRemove(null);
                      }}
                      className="text-xs font-bold px-2 py-1.5 rounded bg-red-600 text-white"
                    >
                      Confirm
                    </button>
                    <button
                      onClick={() => setConfirmingRemove(null)}
                      className="text-xs text-gray-500 px-1"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => setConfirmingRemove(p.id)}
                    className="text-xs text-gray-400 hover:text-red-600"
                    title="Remove from league"
                  >
                    Remove
                  </button>
                ))}
            </div>
          </div>
        ))}
        {activePlayers.length === 0 && (
          <p className="text-sm text-gray-500">No members yet.</p>
        )}
      </div>

      {removedPlayers.length > 0 && (
        <div className="mt-6">
          <h3 className="text-sm font-semibold text-gray-500 mb-2">
            Removed ({removedPlayers.length})
          </h3>
          <div className="space-y-2">
            {removedPlayers.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between border rounded bg-gray-50 px-3 py-2"
              >
                <div>
                  <div className="text-sm font-semibold text-gray-500">{p.name}</div>
                  <div className="text-xs text-gray-400">{p.email}</div>
                </div>
                <button
                  onClick={() => restorePlayer(p.id)}
                  className="text-xs font-semibold text-blue-600"
                >
                  Restore
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// POLLS - one vote per member, visible to the whole league
// ============================================================================

function PollsScreen() {
  const { leagueId, playerId, isCommissioner, players } = useLeague();
  const [polls, setPolls] = useState<schema.PollDoc[]>([]);
  const [votesByPoll, setVotesByPoll] = useState<
    Record<string, { voterId: string; optionIndex: number }[]>
  >({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [question, setQuestion] = useState("");
  const [optionDrafts, setOptionDrafts] = useState(["", ""]);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);

  const nameById = new Map(players.map((p) => [p.id, p.name]));
  const memberCount = players.filter((p) => !p.removedFromLeague).length;

  const load = async () => {
    if (!leagueId) return;
    const list = await firebaseUtils.getPolls(leagueId);
    const votes = await Promise.all(list.map((p) => firebaseUtils.getPollVotes(leagueId, p.id)));
    const byPoll: Record<string, { voterId: string; optionIndex: number }[]> = {};
    list.forEach((p, i) => {
      byPoll[p.id] = votes[i];
    });
    setPolls(list);
    setVotesByPoll(byPoll);
  };

  useEffect(() => {
    load().catch((err) => setError(`Failed to load polls: ${err}`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leagueId]);

  const vote = async (pollId: string, optionIndex: number) => {
    if (!leagueId || !playerId || busy) return;
    setBusy(true);
    setError(null);
    try {
      await firebaseUtils.castPollVote(leagueId, pollId, playerId, optionIndex);
      await load();
    } catch (err) {
      setError(`Failed to save vote: ${err}`);
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    if (!leagueId || !playerId) return;
    const options = optionDrafts.map((o) => o.trim()).filter(Boolean);
    if (!question.trim() || options.length < 2) {
      setError("A poll needs a question and at least two options.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await firebaseUtils.createPoll(leagueId, playerId, question, options);
      setQuestion("");
      setOptionDrafts(["", ""]);
      setShowNew(false);
      await load();
    } catch (err) {
      setError(`Failed to create poll: ${err}`);
    } finally {
      setBusy(false);
    }
  };

  const toggleClosed = async (poll: schema.PollDoc) => {
    if (!leagueId) return;
    setBusy(true);
    setError(null);
    try {
      await firebaseUtils.setPollClosed(leagueId, poll.id, !poll.closed);
      await load();
    } catch (err) {
      setError(`Failed to update poll: ${err}`);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (pollId: string) => {
    if (!leagueId) return;
    setBusy(true);
    setError(null);
    try {
      await firebaseUtils.deletePoll(leagueId, pollId);
      setConfirmingDelete(null);
      await load();
    } catch (err) {
      setError(`Failed to delete poll: ${err}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4 max-w-2xl">
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-2xl font-bold">Polls</h2>
        {isCommissioner && (
          <button
            onClick={() => setShowNew((v) => !v)}
            className="text-sm font-semibold text-blue-600"
          >
            {showNew ? "Cancel" : "New poll"}
          </button>
        )}
      </div>
      <p className="text-sm text-gray-600 mb-4">
        One vote per manager. Tap an option to vote, or tap a different one to change it.
      </p>

      {error && (
        <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2 mb-3">
          {error}
        </div>
      )}

      {showNew && isCommissioner && (
        <div className="border rounded bg-white p-3 mb-4 space-y-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Question"
            className="w-full border p-2 rounded text-sm"
          />
          {optionDrafts.map((draft, i) => (
            <input
              key={i}
              type="text"
              value={draft}
              onChange={(e) =>
                setOptionDrafts((prev) => prev.map((d, j) => (j === i ? e.target.value : d)))
              }
              placeholder={`Option ${i + 1}`}
              className="w-full border p-2 rounded text-sm"
            />
          ))}
          <div className="flex items-center gap-3">
            <button
              onClick={() => setOptionDrafts((prev) => [...prev, ""])}
              className="text-xs font-semibold text-blue-600"
            >
              Add option
            </button>
            <button
              onClick={create}
              disabled={busy}
              className="ml-auto bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white text-sm font-bold py-1.5 px-3 rounded"
            >
              Create poll
            </button>
          </div>
        </div>
      )}

      {polls.length === 0 && (
        <p className="text-sm text-gray-500">No polls yet.</p>
      )}

      <div className="space-y-4">
        {polls.map((poll) => {
          const votes = votesByPoll[poll.id] || [];
          const mine = votes.find((v) => v.voterId === playerId);
          return (
            <div key={poll.id} className="border rounded bg-white p-3">
              <div className="flex items-start justify-between gap-3 mb-1">
                <h3 className="text-base font-bold">{poll.question}</h3>
                {poll.closed && (
                  <span className="text-xs font-bold px-2 py-1 rounded-full bg-gray-100 text-gray-600 shrink-0">
                    Closed
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-500 mb-3">
                {votes.length} of {memberCount} voted
              </p>
              <div className="space-y-2">
                {poll.options.map((option, i) => {
                  const chosen = votes.filter((v) => v.optionIndex === i);
                  const pct = votes.length === 0 ? 0 : Math.round((chosen.length / votes.length) * 100);
                  const selected = mine?.optionIndex === i;
                  return (
                    <button
                      key={i}
                      onClick={() => !poll.closed && vote(poll.id, i)}
                      disabled={poll.closed || busy}
                      className={`w-full text-left border rounded p-2 ${
                        selected ? "border-blue-500 bg-blue-50" : "border-gray-200 bg-white"
                      } ${poll.closed ? "cursor-default" : "hover:border-blue-300"}`}
                    >
                      <div className="flex items-center justify-between text-sm">
                        <span className={selected ? "font-semibold" : ""}>
                          {selected ? "✓ " : ""}
                          {option}
                        </span>
                        <span className="text-gray-500 text-xs">
                          {chosen.length} · {pct}%
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 rounded bg-gray-100 overflow-hidden">
                        <div className="h-full bg-blue-500" style={{ width: `${pct}%` }} />
                      </div>
                      {chosen.length > 0 && (
                        <div className="mt-1 text-xs text-gray-500">
                          {chosen.map((v) => nameById.get(v.voterId) || "Unknown").join(", ")}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
              {isCommissioner && (
                <div className="flex items-center gap-3 mt-3">
                  <button
                    onClick={() => toggleClosed(poll)}
                    disabled={busy}
                    className="text-xs font-semibold text-blue-600"
                  >
                    {poll.closed ? "Reopen" : "Close poll"}
                  </button>
                  {confirmingDelete === poll.id ? (
                    <>
                      <button
                        onClick={() => remove(poll.id)}
                        disabled={busy}
                        className="text-xs font-semibold text-red-600"
                      >
                        Confirm delete
                      </button>
                      <button
                        onClick={() => setConfirmingDelete(null)}
                        className="text-xs text-gray-400"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => setConfirmingDelete(poll.id)}
                      className="text-xs text-gray-400"
                    >
                      Delete
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function App() {
  const { leagueId, playerId, league, players, loading, error, isCommissioner, updateMyName, updatePlayerPhone } =
    useLeague();
  const { signOut } = useAuth();
  const [view, setView] = useState<ViewType>("picks");

  const myName = players.find((p) => p.id === playerId)?.name || "Signed in";
  const myEmail = players.find((p) => p.id === playerId)?.email || "";
  const myPhone = players.find((p) => p.id === playerId)?.phone || "";
  const playoffsLive = isPlayoffWeek(league?.currentWeek || 0);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [editingPhone, setEditingPhone] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState("");

  const startEditingMyPhone = () => {
    setPhoneDraft(myPhone);
    setEditingPhone(true);
  };
  const saveMyPhone = () => {
    if (playerId) updatePlayerPhone(playerId, phoneDraft.trim());
    setEditingPhone(false);
  };

  const startEditingName = () => {
    setNameDraft(myName);
    setEditingName(true);
  };

  const saveNameEdit = () => {
    if (nameDraft.trim() && nameDraft.trim() !== myName) {
      updateMyName(nameDraft.trim());
    }
    setEditingName(false);
  };

  if (!leagueId || !playerId) {
    return (
      <div className="p-4">
        <h1 className="text-2xl font-bold mb-4">Contrarian Pick 'Em</h1>
        <p className="text-gray-600">Please initialize with a league ID and player ID</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 bg-red-100 border border-red-400 rounded">
        <p className="text-red-700">{error}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white border-b">
        <div className="max-w-5xl mx-auto px-4 py-4">
          <div className="flex items-start justify-between mb-2">
            <h1 className="text-3xl font-bold">
              {league?.name || "Pick 'Em"} ({league?.season})
            </h1>
            <div className="flex items-center gap-3">
              <div className="text-right">
                {editingName ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && saveNameEdit()}
                      autoFocus
                      className="text-sm border rounded px-2 py-1 w-40"
                    />
                    <button
                      onClick={saveNameEdit}
                      className="text-xs font-semibold text-green-600 px-1"
                    >
                      Save
                    </button>
                    <button
                      onClick={() => setEditingName(false)}
                      className="text-xs text-gray-400 px-1"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={startEditingName}
                    className="text-sm font-semibold text-gray-800 hover:underline"
                    title="Click to edit your display name"
                  >
                    {myName} <span className="text-gray-400 font-normal">✎</span>
                  </button>
                )}
                {myEmail && <div className="text-xs text-gray-500">{myEmail}</div>}
                {editingPhone ? (
                  <div className="flex items-center gap-1 mt-0.5">
                    <input
                      type="tel"
                      value={phoneDraft}
                      onChange={(e) => setPhoneDraft(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && saveMyPhone()}
                      placeholder="(555) 555-5555"
                      autoFocus
                      className="text-xs border rounded px-2 py-1 w-32"
                    />
                    <button onClick={saveMyPhone} className="text-xs font-semibold text-green-600">
                      Save
                    </button>
                    <button onClick={() => setEditingPhone(false)} className="text-xs text-gray-400">
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={startEditingMyPhone}
                    className="text-xs text-gray-500 hover:underline block"
                    title="Click to add/edit your phone number"
                  >
                    {myPhone || <span className="text-gray-400 italic">Add phone number</span>}
                    {myPhone && <span className="text-gray-400"> ✎</span>}
                  </button>
                )}
                {isCommissioner && (
                  <div className="text-xs font-medium text-blue-600">Commissioner</div>
                )}
              </div>
              <button
                onClick={() => signOut()}
                className="text-xs font-medium text-gray-500 hover:text-gray-800 border border-gray-300 rounded px-2 py-1"
              >
                Sign out
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-2 text-sm">
          <div className="flex gap-2 flex-wrap">
            <button
              onClick={() => setView("picks")}
              className={`py-2 px-4 rounded font-medium transition ${
                view === "picks"
                  ? "bg-blue-500 text-white"
                  : "bg-gray-200 hover:bg-gray-300"
              }`}
            >
              My Picks
            </button>
            <button
              onClick={() => setView("mysummary")}
              className={`py-2 px-4 rounded font-medium transition ${
                view === "mysummary"
                  ? "bg-blue-500 text-white"
                  : "bg-gray-200 hover:bg-gray-300"
              }`}
            >
              My Summary
            </button>
            <button
              onClick={() => setView("everyonespicks")}
              className={`py-2 px-4 rounded font-medium transition ${
                view === "everyonespicks"
                  ? "bg-blue-500 text-white"
                  : "bg-gray-200 hover:bg-gray-300"
              }`}
            >
              Weekly Summary
            </button>
            <button
              onClick={() => setView("standings")}
              className={`py-2 px-4 rounded font-medium transition ${
                view === "standings"
                  ? "bg-blue-500 text-white"
                  : "bg-gray-200 hover:bg-gray-300"
              }`}
            >
              Standings
            </button>
            <button
              onClick={() => setView("whatif")}
              className={`py-2 px-4 rounded font-medium transition ${
                view === "whatif"
                  ? "bg-blue-500 text-white"
                  : "bg-gray-200 hover:bg-gray-300"
              }`}
            >
              What If?
            </button>
            <button
              onClick={() => setView("payouts")}
              className={`py-2 px-4 rounded font-medium transition ${
                view === "payouts"
                  ? "bg-blue-500 text-white"
                  : "bg-gray-200 hover:bg-gray-300"
              }`}
            >
              Payouts
            </button>
            {playoffsLive && (
              <button
                onClick={() => setView("playoffs")}
                className={`py-2 px-4 rounded font-medium transition ${
                  view === "playoffs"
                    ? "bg-blue-500 text-white"
                    : "bg-gray-200 hover:bg-gray-300"
                }`}
              >
                Playoffs
              </button>
            )}
            <button
              onClick={() => setView("polls")}
              className={`py-2 px-4 rounded font-medium transition ${
                view === "polls"
                  ? "bg-blue-500 text-white"
                  : "bg-gray-200 hover:bg-gray-300"
              }`}
            >
              Polls
            </button>
            <button
              onClick={() => setView("progress")}
              className={`py-2 px-4 rounded font-medium transition ${
                view === "progress"
                  ? "bg-blue-500 text-white"
                  : "bg-gray-200 hover:bg-gray-300"
              }`}
            >
              Week Progress
            </button>
          </div>
          {isCommissioner && (
          <div className="flex gap-2 flex-wrap">
            {isCommissioner && (
              <button
                onClick={() => setView("commissioner")}
                className={`py-2 px-4 rounded font-medium transition ${
                  view === "commissioner"
                    ? "bg-blue-500 text-white"
                    : "bg-gray-200 hover:bg-gray-300"
                }`}
              >
                Commissioner
              </button>
            )}
            {isCommissioner && (
              <button
                onClick={() => setView("summary")}
                className={`py-2 px-4 rounded font-medium transition ${
                  view === "summary"
                    ? "bg-blue-500 text-white"
                    : "bg-gray-200 hover:bg-gray-300"
                }`}
              >
                Weekly Recap
              </button>
            )}
            {isCommissioner && (
              <button
                onClick={() => setView("members")}
                className={`py-2 px-4 rounded font-medium transition ${
                  view === "members"
                    ? "bg-blue-500 text-white"
                    : "bg-gray-200 hover:bg-gray-300"
                }`}
              >
                Members
              </button>
            )}
            {isCommissioner && (
              <button
                onClick={() => setView("commishwhatif")}
                className={`py-2 px-4 rounded font-medium transition ${
                  view === "commishwhatif"
                    ? "bg-blue-500 text-white"
                    : "bg-gray-200 hover:bg-gray-300"
                }`}
              >
                Commish What If?
              </button>
            )}
            {isCommissioner && (
              <button
                onClick={() => setView("dfl")}
                className={`py-2 px-4 rounded font-medium transition ${
                  view === "dfl"
                    ? "bg-blue-500 text-white"
                    : "bg-gray-200 hover:bg-gray-300"
                }`}
              >
                DFL
              </button>
            )}
            {!playoffsLive && (
              <button
                onClick={() => setView("playoffs")}
                className={`py-2 px-4 rounded font-medium transition ${
                  view === "playoffs"
                    ? "bg-blue-500 text-white"
                    : "bg-gray-200 hover:bg-gray-300"
                }`}
              >
                Playoffs
              </button>
            )}
          </div>
          )}
        </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto">
        {loading && <div className="p-4 text-gray-600">Loading...</div>}
        {!loading && view === "picks" && <PicksScreen />}
        {!loading && view === "mysummary" && <MySummaryScreen />}
        {!loading && view === "everyonespicks" && <EveryonesPicksScreen />}
        {!loading && view === "standings" && <StandingsScreen />}
        {!loading && view === "payouts" && <PayoutsScreen />}
        {!loading && view === "playoffs" && (isCommissioner || playoffsLive) && <PlayoffsScreen />}
        {!loading && view === "commissioner" && isCommissioner && <CommissionerDashboard />}
        {!loading && view === "summary" && isCommissioner && <WeeklySummary />}
        {!loading && view === "members" && isCommissioner && <MembersScreen />}
        {!loading && view === "whatif" && <WhatIfScreen />}
        {!loading && view === "commishwhatif" && isCommissioner && <WhatIfScreen includeUnlocked />}
        {!loading && view === "dfl" && isCommissioner && <DflScoreboardScreen />}
        {!loading && view === "polls" && <PollsScreen />}
        {!loading && view === "progress" && <WeekProgressScreen />}
      </div>
    </div>
  );
}
