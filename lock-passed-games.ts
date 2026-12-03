/**
 * Auto-lock + free ESPN scoreboard sync
 *
 * 1. Locks any game whose kickoff has passed (or that ESPN already shows
 *    as in-progress / final) and marks that game's picks visibleToAll.
 * 2. When ESPN reports a game FINAL, writes the winner/score and scores
 *    picks — same outcome as the commissioner tapping the winning team.
 * 3. Stores an optional live score on the game doc while it's in progress.
 * 4. On the Tuesday run (SYNC_KICKOFFS=1), when ESPN's kickoff differs and
 *    the game has not started, writes that time. That is the flex check.
 *    Anything that changes later in the week is edited by hand. Monday's
 *    early lock is recomputed from the new Sunday kickoff. The same run
 *    pulls the playoff slate (weeks 19–22) and writes a game only after
 *    ESPN names both teams.
 *
 * ESPN here is the unofficial public scoreboard JSON (no key, no fee).
 * If that fetch fails, kickoff-based locking still runs so Weekly Summary
 * isn't blocked on ESPN being up.
 *
 * Ties are a wash: the result is saved with winner/loser "TIE", so no pick
 * matches and nobody gets points for that game.
 *
 * A tap logs the winner early so this job does not have to poll all day.
 * Once ESPN marks the game complete, a tap that names the wrong team is
 * replaced and the game is re-scored.
 *
 * Run:
 *   npm run lock:passed-games
 */

import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore, Timestamp, FieldValue } from "firebase-admin/firestore";
import * as path from "path";
import * as engine from "./pick-em-engine";
import { PLAYOFF_ROUNDS, parsePlayoffScoreboard } from "./src/playoffs";

const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
if (!serviceAccountPath) {
  console.error("Missing FIREBASE_SERVICE_ACCOUNT_PATH. See WEEK0_SETUP.md.");
  process.exit(1);
}

const resolvedServiceAccountPath = path.resolve(process.cwd(), serviceAccountPath);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const serviceAccount = require(resolvedServiceAccountPath);

if (getApps().length === 0) {
  initializeApp({ credential: cert(serviceAccount) });
}

const db = getFirestore();
const LEAGUE_ID = process.env.REACT_APP_LEAGUE_ID || "week0-test-league";
const ESPN_ENTERED_BY = "espn-scoreboard";
const SYNC_KICKOFFS = process.env.SYNC_KICKOFFS === "1";

function etWeekday(ms: number): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(new Date(ms));
}

type GameClock = { week: number; timeTBD: boolean; gameTimeMs: number | null };

// Monday games lock at the latest Sunday kickoff that week.
function lockMillis(own: GameClock, clocks: Iterable<GameClock>): number | null {
  if (own.timeTBD || own.gameTimeMs === null) return null;
  if (etWeekday(own.gameTimeMs) !== "Mon") return own.gameTimeMs;
  let latestSunday: number | null = null;
  for (const other of clocks) {
    if (other.week !== own.week || other.timeTBD || other.gameTimeMs === null) continue;
    if (etWeekday(other.gameTimeMs) !== "Sun") continue;
    if (latestSunday === null || other.gameTimeMs > latestSunday) latestSunday = other.gameTimeMs;
  }
  return latestSunday ?? own.gameTimeMs;
}

function formatKickoff(ms: number): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(ms));
}
const TIE = "TIE";

const ESPN_SCOREBOARD_URLS = [
  "https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
  "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
];

const TEAM_CODE_ALIASES: Record<string, string> = {
  WSH: "WAS",
  JAC: "JAX",
  LA: "LAR",
};

function normalizeTeam(code: string): string {
  const upper = (code || "").toUpperCase();
  return TEAM_CODE_ALIASES[upper] || upper;
}

function matchKey(away: string, home: string): string {
  return `${normalizeTeam(away)}@${normalizeTeam(home)}`;
}

type EspnGame = {
  away: string;
  home: string;
  awayScore: number;
  homeScore: number;
  state: "pre" | "in" | "post";
  completed: boolean;
  detail: string;
  kickoffMs: number | null;
};

async function fetchEspnScoreboard(week: number, seasonType: number): Promise<EspnGame[]> {
  const params = `week=${week}&seasontype=${seasonType}`;
  let lastError: Error | null = null;

  for (const base of ESPN_SCOREBOARD_URLS) {
    try {
      const res = await fetch(`${base}?${params}`, {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; pickem-app score sync)",
          Accept: "application/json",
        },
      });
      if (!res.ok) {
        lastError = new Error(`${base} → ${res.status}`);
        continue;
      }
      const data = (await res.json()) as {
        events?: Array<{
          date?: string;
          competitions?: Array<{
            date?: string;
            status?: {
              type?: { state?: string; completed?: boolean; shortDetail?: string; detail?: string };
            };
            competitors?: Array<{
              homeAway?: string;
              score?: string | number;
              team?: { abbreviation?: string };
            }>;
          }>;
        }>;
      };
      const games: EspnGame[] = [];
      for (const event of data.events || []) {
        const comp = event.competitions?.[0];
        if (!comp) continue;
        const home = (comp.competitors || []).find((c) => c.homeAway === "home");
        const away = (comp.competitors || []).find((c) => c.homeAway === "away");
        if (!home?.team?.abbreviation || !away?.team?.abbreviation) continue;
        const status = comp.status?.type || {};
        const state = (status.state === "in" || status.state === "post" ? status.state : "pre") as
          | "pre"
          | "in"
          | "post";
        const rawKickoff = comp.date || event.date;
        const parsedKickoff = rawKickoff ? Date.parse(rawKickoff) : NaN;
        games.push({
          away: normalizeTeam(away.team.abbreviation),
          home: normalizeTeam(home.team.abbreviation),
          awayScore: Number(away.score || 0),
          homeScore: Number(home.score || 0),
          state,
          completed: !!status.completed,
          detail: status.shortDetail || status.detail || "",
          kickoffMs: Number.isFinite(parsedKickoff) ? parsedKickoff : null,
        });
      }
      return games;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastError || new Error("ESPN scoreboard fetch failed");
}

async function hidePicks(gameId: string) {
  const picksSnap = await db
    .collection("leagues")
    .doc(LEAGUE_ID)
    .collection("picks")
    .where("gameId", "==", gameId)
    .get();
  const hidden = picksSnap.docs.filter((d) => d.data().visibleToAll === true);
  if (hidden.length === 0) return;
  const batch = db.batch();
  hidden.forEach((d) => batch.update(d.ref, { visibleToAll: false }));
  await batch.commit();
}

async function markPicksVisible(gameId: string) {
  const picksSnap = await db
    .collection("leagues")
    .doc(LEAGUE_ID)
    .collection("picks")
    .where("gameId", "==", gameId)
    .get();
  if (picksSnap.empty) return picksSnap;
  const batch = db.batch();
  picksSnap.docs.forEach((pickDoc) => {
    batch.update(pickDoc.ref, { visibleToAll: true });
  });
  await batch.commit();
  return picksSnap;
}

async function writePickCounts(gameId: string, picks: FirebaseFirestore.QueryDocumentSnapshot[]): Promise<void> {
  const counts: { [team: string]: number } = {};
  picks.forEach((d) => {
    const team = d.data().pickedTeam as string;
    counts[team] = (counts[team] || 0) + 1;
  });
  await db
    .collection("leagues")
    .doc(LEAGUE_ID)
    .collection("gamePickCounts")
    .doc(gameId)
    .set({
      gameId,
      leagueId: LEAGUE_ID,
      counts,
      updatedAt: Timestamp.now(),
    });
}

type GameDelta = { playerId: string; points: number; correct: boolean };

// The tapped winner lost. Replace it with the scoreboard winner and move
// the points by the difference, so a game that was already scored is not
// added a second time.
async function correctStoredWinner(
  gameId: string,
  week: number,
  season: number,
  winner: string,
  loser: string,
  winnerScore: number,
  loserScore: number,
  multiplier: number
) {
  const leagueRef = db.collection("leagues").doc(LEAGUE_ID);
  const gameRef = leagueRef.collection("games").doc(gameId);
  await gameRef.update({
    isLocked: true,
    "result.winner": winner,
    "result.loser": loser,
    "result.winnerScore": winnerScore,
    "result.loserScore": loserScore,
    "result.resultEnteredAt": Timestamp.now(),
    "result.resultEnteredBy": ESPN_ENTERED_BY,
    live: FieldValue.delete(),
  });

  const picksSnap = await leagueRef.collection("picks").where("gameId", "==", gameId).get();
  const picksByTeam = new Map<string, number>();
  picksSnap.docs.forEach((d) => {
    const team = d.data().pickedTeam as string;
    picksByTeam.set(team, (picksByTeam.get(team) || 0) + 1);
  });
  const points = engine.scoreGame(
    gameId,
    { gameId, winner, loser, winnerScore: 0, loserScore: 0 },
    picksByTeam,
    multiplier || 1
  );

  const deltas = picksSnap.docs.map((pickDoc) => {
    const data = pickDoc.data();
    const correct = data.pickedTeam === winner;
    const newPoints = correct ? points : 0;
    const oldPoints = data.pointsAwarded || 0;
    const oldCorrect = data.isCorrect === true ? 1 : 0;
    return {
      playerId: data.playerId as string,
      points: newPoints - oldPoints,
      correctDelta: (correct ? 1 : 0) - oldCorrect,
      isCorrect: correct,
      pointsAwarded: newPoints,
      ref: pickDoc.ref,
    };
  });

  if (deltas.length > 0) {
    const batch = db.batch();
    deltas.forEach((d) => {
      batch.update(d.ref, {
        isCorrect: d.isCorrect,
        pointsAwarded: d.pointsAwarded,
        visibleToAll: true,
      });
    });
    await batch.commit();
  }

  const weekRef = leagueRef.collection("weeklyScores").doc(String(week));
  const weekSnap = await weekRef.get();
  if (weekSnap.exists) {
    const scores = weekSnap.data()!.scores.map((s: any) => ({ ...s }));
    const byId = new Map(scores.map((s: any) => [s.playerId as string, s]));
    deltas.forEach((d) => {
      const row = byId.get(d.playerId) as any;
      if (!row) return;
      row.pointsRaw = (row.pointsRaw || 0) + d.points;
      row.pointsAfterMultiplier = (row.pointsAfterMultiplier || 0) + d.points;
      row.gamesCorrect = (row.gamesCorrect || 0) + d.correctDelta;
    });
    await weekRef.update({ scores, scoredAt: Timestamp.now() });
  }

  const standingsRef = leagueRef
    .collection("standings")
    .doc(week >= 19 ? `${season}-playoffs` : String(season));
  const standingsSnap = await standingsRef.get();
  if (standingsSnap.exists) {
    const standings = standingsSnap.data()!.standings.map((s: any) => ({ ...s }));
    const byId = new Map(standings.map((s: any) => [s.playerId as string, s]));
    deltas.forEach((d) => {
      const row = byId.get(d.playerId) as any;
      if (!row) return;
      row.totalPoints = (row.totalPoints || 0) + d.points;
      row.totalCorrect = (row.totalCorrect || 0) + d.correctDelta;
    });
    standings.sort((a: any, b: any) => b.totalPoints - a.totalPoints || b.totalCorrect - a.totalCorrect);
    standings.forEach((s: any, i: number) => (s.rank = i + 1));
    await standingsRef.update({ standings, lastUpdatedAt: Timestamp.now() });
  }
}

async function scoreGameAndRefresh(
  gameId: string,
  week: number,
  season: number,
  winner: string,
  loser: string,
  multiplier: number,
  progress: { gameCount: number; gamesFinal: number }
) {
  const leagueRef = db.collection("leagues").doc(LEAGUE_ID);
  const picksSnap = await leagueRef.collection("picks").where("gameId", "==", gameId).get();
  const picksByTeam = new Map<string, number>();
  picksSnap.docs.forEach((d) => {
    const team = d.data().pickedTeam as string;
    picksByTeam.set(team, (picksByTeam.get(team) || 0) + 1);
  });
  const points = engine.scoreGame(
    gameId,
    { gameId, winner, loser, winnerScore: 0, loserScore: 0 },
    picksByTeam,
    multiplier || 1
  );

  const deltas: GameDelta[] = picksSnap.docs.map((pickDoc) => {
    const correct = pickDoc.data().pickedTeam === winner;
    return { playerId: pickDoc.data().playerId as string, points: correct ? points : 0, correct };
  });

  if (!picksSnap.empty) {
    const batch = db.batch();
    picksSnap.docs.forEach((pickDoc, i) => {
      batch.update(pickDoc.ref, {
        isCorrect: deltas[i].correct,
        pointsAwarded: deltas[i].points,
        visibleToAll: true,
      });
    });
    await batch.commit();
  }

  await writePickCounts(gameId, picksSnap.docs);
  // Add this game onto the totals already stored. Re-reading every pick in
  // the season here was most of the daily Firestore quota.
  await addGameToWeeklyScores(week, deltas, progress);
  await addGameToStandings(season, week, deltas);
}

function weekFinalProgress(
  gamesSnap: FirebaseFirestore.QuerySnapshot,
  week: number,
  finalizedThisRun: Set<string>
): { gameCount: number; gamesFinal: number } {
  const weekGames = gamesSnap.docs.filter((d) => d.data().week === week);
  // The snapshot was taken before this run wrote results, so a game scored
  // earlier in the same pass still looks unfinished there.
  const gamesFinal = weekGames.filter(
    (d) => !!d.data().result || finalizedThisRun.has(d.id)
  ).length;
  return { gameCount: weekGames.length, gamesFinal };
}

async function addGameToWeeklyScores(
  week: number,
  deltas: GameDelta[],
  progress: { gameCount: number; gamesFinal: number }
) {
  const leagueRef = db.collection("leagues").doc(LEAGUE_ID);
  const ref = leagueRef.collection("weeklyScores").doc(String(week));
  const snap = await ref.get();
  const scores: any[] = snap.exists ? snap.data()!.scores.map((s: any) => ({ ...s })) : [];
  if (!snap.exists) {
    const playersSnap = await leagueRef.collection("players").get();
    playersSnap.docs.forEach((playerDoc) => {
      scores.push({
        playerId: playerDoc.id,
        playerName: playerDoc.data().name,
        gamesCorrect: 0,
        pointsRaw: 0,
        pointsAfterMultiplier: 0,
      });
    });
  }
  const byId = new Map(scores.map((s) => [s.playerId as string, s]));
  deltas.forEach((d) => {
    const row = byId.get(d.playerId);
    if (!row) return;
    row.pointsRaw += d.points;
    row.pointsAfterMultiplier += d.points;
    if (d.correct) row.gamesCorrect += 1;
  });
  await ref.set({
    leagueId: LEAGUE_ID,
    week,
    scoredAt: Timestamp.now(),
    gameCount: progress.gameCount,
    gamesFinal: progress.gamesFinal,
    scores,
  });
}

async function addGameToStandings(season: number, week: number, deltas: GameDelta[]) {
  const playoff = week >= 19;
  const ref = db
    .collection("leagues")
    .doc(LEAGUE_ID)
    .collection("standings")
    .doc(playoff ? `${season}-playoffs` : String(season));
  const snap = await ref.get();
  let standings: any[];
  if (!snap.exists) {
    if (!playoff) {
      console.warn("No standings doc yet; this final was not added to season totals.");
      return;
    }
    const playersSnap = await db.collection("leagues").doc(LEAGUE_ID).collection("players").get();
    standings = playersSnap.docs.map((playerDoc) => ({
      rank: 0,
      playerId: playerDoc.id,
      playerName: playerDoc.data().name,
      totalPoints: 0,
      totalCorrect: 0,
      highestWeek: null,
      secondHighestWeek: null,
    }));
  } else {
    standings = snap.data()!.standings.map((s: any) => ({ ...s }));
  }
  const byId = new Map(standings.map((s) => [s.playerId as string, s]));
  deltas.forEach((d) => {
    const row = byId.get(d.playerId);
    if (!row) return;
    row.totalPoints += d.points;
    if (d.correct) row.totalCorrect += 1;
  });
  standings.sort((a, b) => b.totalPoints - a.totalPoints || b.totalCorrect - a.totalCorrect);
  standings.forEach((s, i) => (s.rank = i + 1));
  await ref.set({
    leagueId: LEAGUE_ID,
    season,
    lastUpdatedAt: Timestamp.now(),
    standings,
  });
}

async function revealTiebreakerGuesses(
  gamesSnap: FirebaseFirestore.QuerySnapshot,
  extraLockedIds: Set<string>,
  reopenedIds: Set<string>
) {
  let revealedWeeks = 0;
  const allWeeks = new Set(gamesSnap.docs.map((d) => d.data().week as number));
  for (const week of allWeeks) {
    const weekGames = gamesSnap.docs.filter((d) => d.data().week === week);
    if (weekGames.length === 0) continue;
    const last = weekGames.reduce((best, d) =>
      (d.data().order ?? 0) >= (best.data().order ?? 0) ? d : best
    );
    const lastLocked =
      (last.data().isLocked || extraLockedIds.has(last.id)) && !reopenedIds.has(last.id);
    if (!lastLocked) continue;

    const guessesSnap = await db
      .collection("leagues")
      .doc(LEAGUE_ID)
      .collection("tiebreakerGuesses")
      .where("week", "==", week)
      .get();
    if (guessesSnap.empty) continue;
    const hidden = guessesSnap.docs.filter((guessDoc) => guessDoc.data().visibleToAll !== true);
    if (hidden.length === 0) continue;
    const tbBatch = db.batch();
    hidden.forEach((guessDoc) => {
      tbBatch.update(guessDoc.ref, { visibleToAll: true });
    });
    await tbBatch.commit();
    revealedWeeks++;
  }
  return revealedWeeks;
}

async function syncPlayoffSlate(season: number) {
  const leagueRef = db.collection("leagues").doc(LEAGUE_ID);
  let created = 0;
  let updated = 0;
  let waiting = 0;
  for (const round of PLAYOFF_ROUNDS) {
    let events: unknown[] | null = null;
    for (const base of ESPN_SCOREBOARD_URLS) {
      try {
        const res = await fetch(`${base}?week=${round.espnWeek}&seasontype=3&dates=${season}`, {
          headers: {
            "User-Agent": "Mozilla/5.0 (compatible; pickem-app score sync)",
            Accept: "application/json",
          },
        });
        if (!res.ok) continue;
        const data = (await res.json()) as { events?: unknown[] };
        events = data.events || [];
        break;
      } catch {
        continue;
      }
    }
    if (!events) {
      console.warn(`ESPN ${round.name} was not reachable.`);
      continue;
    }
    const parsed = parsePlayoffScoreboard(round, events as Parameters<typeof parsePlayoffScoreboard>[1]);
    waiting += parsed.waiting;
    for (const seed of parsed.games) {
      const ref = leagueRef.collection("games").doc(seed.id);
      const snap = await ref.get();
      const payload = {
        id: seed.id,
        leagueId: LEAGUE_ID,
        week: seed.week,
        order: seed.order,
        homeTeam: seed.homeTeam,
        awayTeam: seed.awayTeam,
        gameTime: seed.gameTimeMs ? Timestamp.fromDate(new Date(seed.gameTimeMs)) : null,
        timeTBD: seed.timeTBD,
        isPlayoff: true,
        playoffRound: seed.round,
        playoffMultiplier: seed.multiplier,
      };
      if (!snap.exists) {
        await ref.set({ ...payload, isLocked: false, isManuallyLocked: false });
        created += 1;
      } else if (snap.data()!.result || snap.data()!.isLocked || snap.data()!.isManuallyLocked) {
        continue;
      } else {
        await ref.update(payload);
        updated += 1;
      }
    }
  }
  console.log(
    `Playoff slate: created ${created}, updated ${updated}, ${waiting} slot(s) still waiting on teams.`
  );
}

async function lockPassedGames() {
  const leagueRef = db.collection("leagues").doc(LEAGUE_ID);
  const leagueSnap = await leagueRef.get();
  if (!leagueSnap.exists) throw new Error(`League ${LEAGUE_ID} not found`);
  const currentWeek = leagueSnap.data()!.currentWeek as number;
  const season = leagueSnap.data()!.season as number;
  // Kickoffs are compared to ESPN once a week. The game-day runs only
  // lock and score the current week. A full-season read every 15 minutes
  // was enough on its own to burn through the free daily quota.
  if (SYNC_KICKOFFS) {
    try {
      await syncPlayoffSlate(season);
    } catch (err) {
      console.warn("Playoff slate sync failed:", err);
    }
  }
  const weeks = (SYNC_KICKOFFS ? [currentWeek, currentWeek + 1] : [currentWeek]).filter(
    (week) => week >= 1 && week <= 22
  );
  const weekSnaps = await Promise.all(
    weeks.map((week) => leagueRef.collection("games").where("week", "==", week).get())
  );
  const gamesSnap = weekSnaps[0];
  if (!gamesSnap) {
    console.log("No current week to sync.");
    return;
  }
  const scheduleDocs = weekSnaps.flatMap((snap) => snap.docs);
  console.log(
    `Week ${currentWeek}: ${gamesSnap.size} game(s)` +
      (scheduleDocs.length > gamesSnap.size ? `; week ${currentWeek + 1}: ${scheduleDocs.length - gamesSnap.size}` : "")
  );
  const now = Timestamp.now();
  const extraLockedIds = new Set<string>();
  const reopenedIds = new Set<string>();

  const clocks = new Map<string, GameClock>();
  scheduleDocs.forEach((doc) => {
    const g = doc.data();
    clocks.set(doc.id, {
      week: g.week,
      timeTBD: !!g.timeTBD,
      gameTimeMs: g.gameTime?.toMillis?.() ?? null,
    });
  });

  const nflWeeks = new Set<number>();
  scheduleDocs.forEach((doc) => {
    const g = doc.data();
    if (g.week <= 0) return;
    const missingResult = !g.result;
    const missingScores =
      !!g.result && (g.result.winnerScore || 0) === 0 && (g.result.loserScore || 0) === 0;
    if (missingResult || missingScores || !g.isLocked) nflWeeks.add(g.week);
  });

  const espnByMatch = new Map<string, EspnGame>();
  for (const week of nflWeeks) {
    const seasonType = week >= 19 ? 3 : 2;
    const espnWeek = week >= 19 ? week - 18 : week;
    try {
      const espnGames = await fetchEspnScoreboard(espnWeek, seasonType);
      console.log(`ESPN week ${week}: ${espnGames.length} game(s)`);
      espnGames.forEach((eg) => espnByMatch.set(matchKey(eg.away, eg.home), eg));
    } catch (err) {
      console.warn(`ESPN fetch failed for week ${week}:`, err instanceof Error ? err.message : err);
    }
  }

  let timesUpdated = 0;
  if (SYNC_KICKOFFS) for (const doc of scheduleDocs) {
    const g = doc.data();
    if (g.week === 0 || g.result) continue;
    const espn = espnByMatch.get(matchKey(g.awayTeam, g.homeTeam));
    if (!espn || espn.state !== "pre" || espn.kickoffMs === null) continue;
    const stored = g.gameTime?.toMillis?.() as number | undefined;
    if (stored !== undefined && Math.abs(stored - espn.kickoffMs) < 60_000) continue;

    const clock = clocks.get(doc.id);
    if (clock) {
      clock.gameTimeMs = espn.kickoffMs;
      clock.timeTBD = false;
    }
    const movedLater = espn.kickoffMs > now.toMillis();
    const unlock = !!g.isLocked && !g.isManuallyLocked && movedLater;
    await doc.ref.update({
      gameTime: Timestamp.fromMillis(espn.kickoffMs),
      timeTBD: false,
      ...(unlock ? { isLocked: false } : {}),
    });
    if (unlock) {
      reopenedIds.add(doc.id);
      await hidePicks(doc.id);
    }
    timesUpdated++;
    console.log(
      `  ${g.awayTeam} @ ${g.homeTeam} (week ${g.week}): kickoff ` +
        `${stored === undefined ? "TBD" : formatKickoff(stored)} → ${formatKickoff(espn.kickoffMs)}` +
        (unlock ? " — was locked on the old time, reopened" : "")
    );
  }

  for (const doc of scheduleDocs) {
    const g = doc.data();
    const clock = clocks.get(doc.id);
    if (!clock) continue;
    const locks = lockMillis(clock, clocks.values());
    const own = clock.gameTimeMs;
    if (locks === null || own === null || locks >= own) continue;
    if (g.locksAt?.toMillis?.() === locks) continue;
    await doc.ref.update({ locksAt: Timestamp.fromMillis(locks) });
    console.log(`  ${g.awayTeam} @ ${g.homeTeam} (week ${g.week}) locks at Sunday night`);
  }

  const toLock: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  for (const doc of gamesSnap.docs) {
    const g = doc.data();
    if (g.isLocked) continue;
    const espn = espnByMatch.get(matchKey(g.awayTeam, g.homeTeam));
    const espnStarted = !!espn && espn.state !== "pre";
    const clock = clocks.get(doc.id);
    const locks = clock ? lockMillis(clock, clocks.values()) : null;
    const kickoffPassed = locks !== null && locks <= now.toMillis();
    if (espnStarted || kickoffPassed) {
      toLock.push(doc);
    }
  }

  if (toLock.length > 0) {
    const batch = db.batch();
    toLock.forEach((doc) => {
      const g = doc.data();
      console.log(`  Locking ${g.awayTeam} @ ${g.homeTeam} (week ${g.week})`);
      batch.update(doc.ref, { isLocked: true });
      extraLockedIds.add(doc.id);
    });
    await batch.commit();
    for (const gameDoc of toLock) {
      const picksSnap = await markPicksVisible(gameDoc.id);
      await writePickCounts(gameDoc.id, picksSnap.docs);
    }
  }

  let finalsEntered = 0;
  let scoresFilled = 0;
  let tiesEntered = 0;
  let corrected = 0;
  const finalizedThisRun = new Set<string>();
  for (const doc of gamesSnap.docs) {
    const g = doc.data();
    if (g.week === 0) continue;
    const espn = espnByMatch.get(matchKey(g.awayTeam, g.homeTeam));
    if (!espn) continue;

    // Re-read immediately before a final is written. This loop holds the
    // snapshot from the start of the run, so a winner the commissioner
    // tapped while the job was already going would otherwise be replaced.
    const freshSnap = await doc.ref.get();
    const fresh = freshSnap.data();
    if (!fresh) continue;

    if (espn.state === "in" && !fresh.result) {
      await doc.ref.update({
        isLocked: true,
        live: {
          awayScore: espn.awayScore,
          homeScore: espn.homeScore,
          status: "in_progress",
          detail: espn.detail,
          updatedAt: Timestamp.now(),
        },
      });
      extraLockedIds.add(doc.id);
      continue;
    }

    // `state === "post"` is not enough. A postponed or not-yet-official
    // game can sit there with a score that is not the final.
    if (!espn.completed) continue;

    const isTie = espn.awayScore === espn.homeScore;
    const homeWon = espn.homeScore > espn.awayScore;
    const espnWinner = isTie ? TIE : homeWon ? fresh.homeTeam : fresh.awayTeam;
    const espnLoser = isTie ? TIE : homeWon ? fresh.awayTeam : fresh.homeTeam;

    if (fresh.result) {
      const winner = fresh.result.winner as string;
      if (winner !== espnWinner) {
        console.log(
          `  Correcting ${fresh.awayTeam} @ ${fresh.homeTeam}: saved ${winner}, scoreboard ${espnWinner}`
        );
        await correctStoredWinner(
          doc.id,
          fresh.week,
          season,
          espnWinner,
          espnLoser,
          homeWon ? espn.homeScore : espn.awayScore,
          homeWon ? espn.awayScore : espn.homeScore,
          fresh.playoffMultiplier || 1
        );
        corrected++;
        continue;
      }
      const missingScores = (fresh.result.winnerScore || 0) === 0 && (fresh.result.loserScore || 0) === 0;
      if (!missingScores) continue;
      if (winner === TIE && !isTie) continue;
      const winnerScore = winner === fresh.homeTeam ? espn.homeScore : espn.awayScore;
      const loserScore = winner === fresh.homeTeam ? espn.awayScore : espn.homeScore;
      console.log(
        `  Filling score ${fresh.awayTeam} @ ${fresh.homeTeam}: ${winner} ${winnerScore}-${loserScore}`
      );
      await doc.ref.update({
        "result.winnerScore": winnerScore,
        "result.loserScore": loserScore,
        live: FieldValue.delete(),
      });
      scoresFilled++;
      continue;
    }

    const winnerScore = homeWon ? espn.homeScore : espn.awayScore;
    const loserScore = homeWon ? espn.awayScore : espn.homeScore;

    console.log(
      isTie
        ? `  Final ${fresh.awayTeam} @ ${fresh.homeTeam}: tie ${winnerScore}-${loserScore}, nobody scores`
        : `  Final ${fresh.awayTeam} @ ${fresh.homeTeam}: ${espnWinner} ${winnerScore}-${loserScore}`
    );
    if (isTie) tiesEntered++;
    await doc.ref.update({
      isLocked: true,
      "result.winner": espnWinner,
      "result.loser": espnLoser,
      "result.winnerScore": winnerScore,
      "result.loserScore": loserScore,
      "result.resultEnteredAt": Timestamp.now(),
      "result.resultEnteredBy": ESPN_ENTERED_BY,
      live: FieldValue.delete(),
    });
    extraLockedIds.add(doc.id);
    finalizedThisRun.add(doc.id);
    await scoreGameAndRefresh(
      doc.id,
      g.week,
      season,
      espnWinner,
      espnLoser,
      g.playoffMultiplier || 1,
      weekFinalProgress(gamesSnap, g.week, finalizedThisRun)
    );
    finalsEntered++;
  }

  const revealedWeeks = await revealTiebreakerGuesses(gamesSnap, extraLockedIds, reopenedIds);

  if (
    toLock.length === 0 &&
    revealedWeeks === 0 &&
    finalsEntered === 0 &&
    scoresFilled === 0 &&
    corrected === 0 &&
    timesUpdated === 0
  ) {
    console.log("No games need locking, scoring, or a new kickoff.");
    return;
  }

  console.log(
    `\nMoved ${timesUpdated} kickoff(s). Locked ${toLock.length} game(s). Entered ${finalsEntered} final(s). ` +
      `Corrected ${corrected} saved winner(s) to match the scoreboard. ` +
      `Filled scores on ${scoresFilled} existing result(s). ` +
      `Revealed tiebreaker guesses for ${revealedWeeks} week(s).` +
      (tiesEntered ? ` ${tiesEntered} of those finals were ties (nobody scores).` : "")
  );
}

lockPassedGames().catch((err) => {
  console.error("Lock / score sync failed:", err);
  process.exit(1);
});
