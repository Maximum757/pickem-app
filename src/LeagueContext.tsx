/**
 * React Context and Hooks for league state
 */

import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import * as firebaseUtils from "./firebase-utils";
import * as schema from "./firestore-schema";

interface LeagueContextType {
  leagueId: string | null;
  playerId: string | null;
  isCommissioner: boolean;
  league: schema.UILeague | null;
  players: schema.PlayerDoc[];
  games: schema.UIGame[];
  standings: schema.UIStanding[];
  currentWeek: number;
  userPicks: { [gameId: string]: string };
  userPickResults: { [gameId: string]: { isCorrect?: boolean; pointsAwarded?: number } };
  tiebreakerQuestion: string | null;
  tiebreakerRule: "closest" | "closest_without_going_over" | null;
  tiebreakerAnswer: number | null;
  myTiebreakerGuess: number | null;
  weeklyLeader: { playerId: string; name: string; points: number } | null;
  leagueMaxWeeklyPoints: number | null;
  loading: boolean;
  error: string | null;

  // Actions
  setLeagueId: (id: string) => void;
  setPlayerId: (id: string) => void;
  setCurrentWeek: (week: number) => void;
  advanceToWeek: (week: number) => Promise<void>;
  updateMyName: (name: string) => Promise<void>;
  updatePlayerPhone: (playerId: string, phone: string) => Promise<void>;
  updatePlayerShortName: (playerId: string, shortName: string) => Promise<void>;
  assignMissedPick: (gameId: string, playerId: string, pickedTeam: string) => Promise<void>;
  lockAllPassedKickoffGames: () => Promise<number>;
  refreshGames: () => Promise<void>;
  setPlayerPaid: (playerId: string, hasPaid: boolean) => Promise<void>;
  removePlayer: (playerId: string) => Promise<void>;
  restorePlayer: (playerId: string) => Promise<void>;
  setLeagueMaxPlayers: (maxPlayers: number | null) => Promise<void>;
  setLeagueName: (name: string) => Promise<void>;
  setRegularSeasonPayoutSettings: (settings: {
    entryFee: number | null;
    weeklyPayout: number | null;
    payouts: (number | null)[];
    dflAmount: number | null;
  }) => Promise<void>;
  setPlayoffPayoutSettings: (settings: {
    entryFee: number | null;
    payouts: (number | null)[];
  }) => Promise<void>;
  myWeekLocked: boolean;
  setMyWeekLocked: (locked: boolean) => Promise<void>;
  submitPicks: (picks: Array<{ gameId: string; pickedTeam: string }>) => Promise<void>;
  submitSinglePick: (gameId: string, pickedTeam: string) => Promise<void>;
  submitMyTiebreakerGuess: (guess: number) => Promise<void>;
  enterGameResult: (gameId: string, winner: string, loser: string, winnerScore: number, loserScore: number) => Promise<void>;
  scoreWeek: (week: number) => Promise<void>;
  setTiebreakerQuestion: (
    week: number,
    question: string,
    rule: "closest" | "closest_without_going_over"
  ) => Promise<void>;
  setTiebreakerAnswer: (week: number, answer: number) => Promise<void>;
  lockTiebreaker: (week: number) => Promise<void>;
  unlockTiebreaker: (week: number) => Promise<void>;
  tiebreakerLocked: boolean;
  reorderGames: (orderedGameIds: string[]) => Promise<void>;
  updateGameSchedule: (gameId: string, gameTime: Date | null, timeTBD: boolean) => Promise<void>;
  setManualLock: (gameId: string, locked: boolean) => Promise<void>;
}

const LeagueContext = createContext<LeagueContextType | undefined>(undefined);

// Shared GameDoc -> UIGame mapper, used everywhere games are (re)loaded so the
// order/timeTBD/isManuallyLocked fields stay consistent in one place.
function mapGameDocToUIGame(
  g: schema.GameDoc,
  pickCounts?: { [team: string]: number }
): schema.UIGame {
  return {
    id: g.id,
    week: g.week,
    order: g.order,
    homeTeam: g.homeTeam,
    awayTeam: g.awayTeam,
    gameTime: g.gameTime ? g.gameTime.toDate() : null,
    timeTBD: g.timeTBD,
    isLocked: g.isLocked,
    isManuallyLocked: g.isManuallyLocked,
    playoffMultiplier: g.playoffMultiplier,
    awaySpread: g.awaySpread,
    homeSpread: g.homeSpread,
    pickCounts,
    live: g.live
      ? {
          awayScore: g.live.awayScore,
          homeScore: g.live.homeScore,
          status: g.live.status,
          detail: g.live.detail,
        }
      : undefined,
    result: g.result
      ? {
          winner: g.result.winner,
          loser: g.result.loser,
          winnerScore: g.result.winnerScore,
          loserScore: g.result.loserScore,
        }
      : undefined,
  };
}

// Fetches a week's games AND their public pick-count splits in one call, so
// every place that loads games (initial load, after reorder, after a result
// is entered, after scoring) shows counts consistently instead of five
// slightly different fetch patterns.
async function loadGamesWithCounts(leagueId: string, week: number): Promise<schema.UIGame[]> {
  const gamesData = await firebaseUtils.getGamesForWeek(leagueId, week);
  const counts = await firebaseUtils.getGamePickCountsForWeek(
    leagueId,
    gamesData.map((g) => g.id)
  );
  return gamesData.map((g) => mapGameDocToUIGame(g, counts[g.id]));
}

function buildPicksMap(picksData: schema.PickDoc[]): { [gameId: string]: string } {
  const map: { [gameId: string]: string } = {};
  picksData.forEach((p) => {
    map[p.gameId] = p.pickedTeam;
  });
  return map;
}

function buildPickResultsMap(
  picksData: schema.PickDoc[]
): { [gameId: string]: { isCorrect?: boolean; pointsAwarded?: number } } {
  const map: { [gameId: string]: { isCorrect?: boolean; pointsAwarded?: number } } = {};
  picksData.forEach((p) => {
    map[p.gameId] = { isCorrect: p.isCorrect, pointsAwarded: p.pointsAwarded };
  });
  return map;
}

// The cached standings doc only reflects whoever existed the last time a
// game was scored — a brand-new signup after that point won't be in it
// until the next scoring run, which might not happen for a while (or ever,
// if nobody's entered a result yet). Rather than have new players simply
// missing from Standings until then, merge in anyone from the live roster
// who isn't already in the cached list, at 0 points, then re-sort/re-rank
// using the same tiebreak order the real scoring uses (points, then correct
// picks, then best week, then second-best week).
function mergeStandingsWithRoster(
  cached: schema.UIStanding[],
  players: schema.PlayerDoc[]
): schema.UIStanding[] {
  const activePlayers = players.filter((p) => !p.removedFromLeague);
  const activeIds = new Set(activePlayers.map((p) => p.id));
  // Drop anyone booted from the league, even if they're already in the
  // cached doc from before they were removed — a boot should actually
  // disappear them from standings, not just stop new points accruing.
  const present = new Set<string>();
  const withMissing: schema.UIStanding[] = [];
  cached.forEach((s) => {
    if (activeIds.has(s.playerId)) {
      withMissing.push(s);
      present.add(s.playerId);
    }
  });
  activePlayers.forEach((p) => {
    if (!present.has(p.id)) {
      withMissing.push({
        rank: 0,
        playerId: p.id,
        playerName: p.name,
        totalPoints: 0,
        totalCorrect: 0,
        highestWeek: null,
        secondHighestWeek: null,
      });
    }
  });

  withMissing.sort((a, b) => {
    if (a.totalPoints !== b.totalPoints) return b.totalPoints - a.totalPoints;
    if (a.totalCorrect !== b.totalCorrect) return b.totalCorrect - a.totalCorrect;
    const aHigh = a.highestWeek ?? 0;
    const bHigh = b.highestWeek ?? 0;
    if (aHigh !== bHigh) return bHigh - aHigh;
    return (b.secondHighestWeek ?? 0) - (a.secondHighestWeek ?? 0);
  });

  return withMissing.map((s, i) => ({ ...s, rank: i + 1 }));
}


export function LeagueProvider({ children }: { children: React.ReactNode }) {
  const [leagueId, setLeagueId] = useState<string | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [league, setLeague] = useState<schema.UILeague | null>(null);
  const [players, setPlayers] = useState<schema.PlayerDoc[]>([]);
  const [games, setGames] = useState<schema.UIGame[]>([]);
  const [standings, setStandings] = useState<schema.UIStanding[]>([]);
  const [currentWeek, setCurrentWeek] = useState(1);
  const currentWeekRef = useRef(currentWeek);
  currentWeekRef.current = currentWeek;
  // True only once the league doc's real currentWeek has actually loaded
  // and been applied. Games/picks fetches wait on this specifically —
  // currentWeek's hardcoded initial value of 1 was previously enough on
  // its own to trigger a fetch, meaning a games/picks fetch could fire
  // using that guess before the real value came back from Firestore. If
  // that first fetch happened to run before the league doc resolved (a
  // real possibility depending on network timing), whatever it fetched
  // just sat there — nothing re-fetched afterward unless currentWeek's
  // real value happened to differ from the guess, since React skips a
  // state update (and any effect depending on it) when the new value
  // matches the old one. Gating on this removes that whole class of race
  // rather than relying on the guess and the real value happening to
  // match.
  const [leagueLoaded, setLeagueLoaded] = useState(false);
  const [userPicks, setUserPicks] = useState<{ [gameId: string]: string }>({});
  const [userPickResults, setUserPickResults] = useState<{
    [gameId: string]: { isCorrect?: boolean; pointsAwarded?: number };
  }>({});
  const [tiebreakerQuestion, setTiebreakerQuestion] = useState<string | null>(null);
  const [tiebreakerLocked, setTiebreakerLocked] = useState(false);
  const [tiebreakerRule, setTiebreakerRule] = useState<
    "closest" | "closest_without_going_over" | null
  >(null);
  const [tiebreakerAnswer, setTiebreakerAnswerState] = useState<number | null>(null);
  const [weeklyLeader, setWeeklyLeader] = useState<
    { playerId: string; name: string; points: number } | null
  >(null);
  const [myTiebreakerGuess, setMyTiebreakerGuess] = useState<number | null>(null);
  const [myWeekLocked, setMyWeekLockedState] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load league and players
  useEffect(() => {
    if (!leagueId) return;

    (async () => {
      setLoading(true);
      try {
        const leagueData = await firebaseUtils.getLeague(leagueId);
        if (leagueData) {
          setLeague({
            id: leagueData.id,
            name: leagueData.name,
            season: leagueData.season,
            playerCount: leagueData.playerCount,
            maxPlayers: leagueData.maxPlayers ?? null,
            regularSeasonEntryFee: leagueData.regularSeasonEntryFee ?? null,
            regularSeasonWeeklyPayout: leagueData.regularSeasonWeeklyPayout ?? null,
            regularSeasonPayouts: leagueData.regularSeasonPayouts ?? [null, null, null, null, null],
            playoffEntryFee: leagueData.playoffEntryFee ?? null,
            playoffPayouts: leagueData.playoffPayouts ?? [null, null, null, null, null],
            bingoHits: leagueData.bingoHits || {},
            commissionerId: leagueData.commissionerId,
            currentWeek: leagueData.currentWeek,
          });
          // Default every page open to the league's current week — not a
          // hardcoded Week 1. Only runs once on league load, so it never
          // fights with someone manually browsing to a different week.
          setCurrentWeek(leagueData.currentWeek ?? 0);
        }
        setLeagueLoaded(true);

        const playersData = await firebaseUtils.getPlayers(leagueId);
        setPlayers(playersData);

        const standingsData = await firebaseUtils.getStandings(leagueId, leagueData?.season || new Date().getFullYear());
        setStandings(mergeStandingsWithRoster(standingsData, playersData));
      } catch (err) {
        setError(`Failed to load league: ${err}`);
      } finally {
        setLoading(false);
      }
    })();
  }, [leagueId]);

  // Load games for current week
  useEffect(() => {
    if (!leagueId || !leagueLoaded || currentWeek == null) return;

    (async () => {
      setLoading(true);
      try {
        setGames(await loadGamesWithCounts(leagueId, currentWeek));
      } catch (err) {
        setError(`Failed to load games: ${err}`);
      } finally {
        setLoading(false);
      }
    })();
  }, [leagueId, leagueLoaded, currentWeek]);

  // Load user picks for current week
  useEffect(() => {
    if (!leagueId || !leagueLoaded || !playerId || currentWeek == null) return;

    (async () => {
      try {
        const picksData = await firebaseUtils.getPlayerWeeklyPicks(leagueId, playerId, currentWeek);
        setUserPicks(buildPicksMap(picksData));
        setUserPickResults(buildPickResultsMap(picksData));
      } catch (err) {
        setError(`Failed to load picks: ${err}`);
      }
    })();
  }, [leagueId, leagueLoaded, playerId, currentWeek]);

  // Load this week's tiebreaker — question always, answer once the
  // commissioner has actually recorded it (previously withheld from
  // players entirely; now shown so anyone can verify the resolution
  // themselves once it's knowable).
  useEffect(() => {
    if (!leagueId || !leagueLoaded || !playerId || currentWeek == null) return;

    (async () => {
      try {
        const tb = await firebaseUtils.getWeeklyTiebreaker(leagueId, currentWeek);
        setTiebreakerQuestion(tb?.question ?? null);
        setTiebreakerLocked(tb?.locked ?? false);
        setTiebreakerRule(tb?.rule ?? null);
        setTiebreakerAnswerState(tb?.answer ?? null);

        const myGuess = await firebaseUtils.getPlayerTiebreakerGuess(leagueId, playerId, currentWeek);
        setMyTiebreakerGuess(myGuess?.guess ?? null);

        const myLock = await firebaseUtils.getPlayerWeekLock(leagueId, playerId, currentWeek);
        setMyWeekLockedState(myLock?.locked ?? false);
      } catch (err) {
        setError(`Failed to load tiebreaker: ${err}`);
      }
    })();
  }, [leagueId, leagueLoaded, playerId, currentWeek]);

  // Load this week's public per-player point totals so the picks screen can
  // show a live "weekly leader" — the aggregate is public the same way
  // season standings are; it just never reveals what anyone actually picked.
  useEffect(() => {
    if (!leagueId || !leagueLoaded || currentWeek == null) return;

    (async () => {
      try {
        const scores = await firebaseUtils.getWeeklyScores(leagueId, currentWeek);
        if (!scores || scores.length === 0) {
          setWeeklyLeader(null);
          return;
        }
        const top = scores.reduce((best: any, s: any) =>
          !best || s.pointsAfterMultiplier > best.pointsAfterMultiplier ? s : best
        );
        if (top && top.pointsAfterMultiplier > 0) {
          setWeeklyLeader({ playerId: top.playerId, name: top.playerName, points: top.pointsAfterMultiplier });
        } else {
          setWeeklyLeader(null);
        }
      } catch (err) {
        // Not worth surfacing as a page-level error — this is a nice-to-have
        // stat, not something that should block the rest of the page.
        setWeeklyLeader(null);
      }
    })();
  }, [leagueId, leagueLoaded, currentWeek]);

  // Actions
  const handleSubmitPicks = async (picks: Array<{ gameId: string; pickedTeam: string }>) => {
    if (!leagueId || !playerId) return;
    try {
      setLoading(true);
      await firebaseUtils.submitPicks(leagueId, playerId, currentWeek, picks);
      // Reload picks
      const picksData = await firebaseUtils.getPlayerWeeklyPicks(leagueId, playerId, currentWeek);
      setUserPicks(buildPicksMap(picksData));
      setUserPickResults(buildPickResultsMap(picksData));
    } catch (err) {
      setError(`Failed to submit picks: ${err}`);
    } finally {
      setLoading(false);
    }
  };

  // Autosave a single pick — this is what the picks screen actually calls on
  // every tap now; there's no batch submit button anymore. Optimistic update
  // so the border color change is instant, with a rollback fetch if the write
  // fails (e.g. the game locked between render and tap).
  const handleSubmitSinglePick = async (gameId: string, pickedTeam: string) => {
    if (!leagueId || !playerId) return;
    const previous = userPicks[gameId];
    setUserPicks((prev) => ({ ...prev, [gameId]: pickedTeam }));
    try {
      await firebaseUtils.submitPicks(leagueId, playerId, currentWeek, [{ gameId, pickedTeam }]);
    } catch (err) {
      setError(`Failed to save pick: ${err}`);
      setUserPicks((prev) => ({ ...prev, [gameId]: previous }));
    }
  };

  const handleSubmitMyTiebreakerGuess = async (guess: number) => {
    if (!leagueId || !playerId) return;
    try {
      await firebaseUtils.submitTiebreakerGuess(leagueId, playerId, currentWeek, guess);
      setMyTiebreakerGuess(guess);
    } catch (err) {
      setError(`Failed to save tiebreaker guess: ${err}`);
    }
  };

  const handleEnterGameResult = async (
    gameId: string,
    winner: string,
    loser: string,
    winnerScore: number,
    loserScore: number
  ) => {
    if (!leagueId) return;
    try {
      setLoading(true);
      const gameDoc = games.find((g) => g.id === gameId);
      // Multiplier lives on the game itself (1x regular season, up to 2x
      // playoffs) — pulled from already-loaded state rather than a refetch.
      const playoffMultiplier = gameDoc?.playoffMultiplier ?? 1;
      await firebaseUtils.enterGameResult(
        leagueId,
        gameId,
        gameDoc?.week ?? currentWeek,
        winner,
        loser,
        winnerScore,
        loserScore,
        playerId || "",
        playoffMultiplier
      );
      // Reload games AND standings — scoring now happens immediately as
      // part of entering the result (see scoreGameImmediately in
      // firebase-utils.ts), not via a separate manual step.
      const refreshed = await loadGamesWithCounts(leagueId, currentWeek);
      setGames(refreshed);
      const savedWinner = refreshed.find((g) => g.id === gameId)?.result?.winner;
      if (savedWinner !== winner) {
        throw new Error(
          `Clicked ${winner}, but the saved result is ${savedWinner || "blank"}.`
        );
      }
      const leagueData = await firebaseUtils.getLeague(leagueId);
      const standingsData = await firebaseUtils.getStandings(
        leagueId,
        leagueData?.season || new Date().getFullYear()
      );
      setStandings(mergeStandingsWithRoster(standingsData, players));
    } catch (err) {
      setError(`Failed to enter result: ${err}`);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const handleScoreWeek = async (week: number) => {
    if (!leagueId) return;
    try {
      setLoading(true);
      await firebaseUtils.scoreWeek(leagueId, week, playerId || "");
      // Reload standings
      const leagueData = await firebaseUtils.getLeague(leagueId);
      const standingsData = await firebaseUtils.getStandings(leagueId, leagueData?.season || new Date().getFullYear());
      setStandings(mergeStandingsWithRoster(standingsData, players));
    } catch (err) {
      setError(`Failed to score week: ${err}`);
    } finally {
      setLoading(false);
    }
  };

  const handleSetTiebreakerQuestion = async (
    week: number,
    question: string,
    rule: "closest" | "closest_without_going_over"
  ) => {
    if (!leagueId) return;
    try {
      setLoading(true);
      await firebaseUtils.setWeeklyTiebreakerQuestion(leagueId, week, question, rule, playerId || "");
      if (week === currentWeek) setTiebreakerQuestion(question);
    } catch (err) {
      setError(`Failed to set tiebreaker: ${err}`);
    } finally {
      setLoading(false);
    }
  };

  const handleSetTiebreakerAnswer = async (week: number, answer: number) => {
    if (!leagueId) return;
    await firebaseUtils.setWeeklyTiebreakerAnswer(leagueId, week, answer);
    if (week === currentWeek) setTiebreakerAnswerState(answer);
  };

  const handleLockTiebreaker = async (week: number) => {
    if (!leagueId) return;
    try {
      setLoading(true);
      await firebaseUtils.lockTiebreaker(leagueId, week);
      if (week === currentWeek) setTiebreakerLocked(true);
    } catch (err) {
      setError(`Failed to lock tiebreaker: ${err}`);
    } finally {
      setLoading(false);
    }
  };

  const handleUnlockTiebreaker = async (week: number) => {
    if (!leagueId) return;
    try {
      await firebaseUtils.unlockTiebreaker(leagueId, week);
      if (week === currentWeek) setTiebreakerLocked(false);
    } catch (err) {
      setError(`Failed to unlock tiebreaker: ${err}`);
    }
  };

  // Reorder this week's games (drag/up-down in the commissioner schedule manager).
  // Optimistic: updates local state immediately so the reorder feels instant,
  // then persists — matching the autosave pattern used everywhere else in this app.
  const handleAdvanceToWeek = async (week: number) => {
    if (!leagueId) return;
    try {
      await firebaseUtils.setLeagueCurrentWeek(leagueId, week);
      setLeague((prev) => (prev ? { ...prev, currentWeek: week } : prev));
      setCurrentWeek(week);
    } catch (err) {
      setError(`Failed to advance week: ${err}`);
    }
  };

  const handleUpdateMyName = async (name: string) => {
    if (!leagueId || !playerId) return;
    try {
      await firebaseUtils.updatePlayerName(leagueId, playerId, name);
      setPlayers((prev) => prev.map((p) => (p.id === playerId ? { ...p, name } : p)));
    } catch (err) {
      setError(`Failed to update name: ${err}`);
    }
  };

  const handleUpdatePlayerPhone = async (targetPlayerId: string, phone: string) => {
    if (!leagueId) return;
    try {
      await firebaseUtils.updatePlayerPhone(leagueId, targetPlayerId, phone);
      setPlayers((prev) =>
        prev.map((p) => (p.id === targetPlayerId ? { ...p, phone } : p))
      );
    } catch (err) {
      setError(`Failed to update phone: ${err}`);
    }
  };

  const handleUpdatePlayerShortName = async (targetPlayerId: string, shortName: string) => {
    if (!leagueId) return;
    try {
      const trimmed = shortName.slice(0, 5);
      await firebaseUtils.updatePlayerShortName(leagueId, targetPlayerId, trimmed);
      setPlayers((prev) =>
        prev.map((p) => (p.id === targetPlayerId ? { ...p, shortName: trimmed } : p))
      );
    } catch (err) {
      setError(`Failed to update short name: ${err}`);
    }
  };

  const handleAssignMissedPick = async (gameId: string, forPlayerId: string, pickedTeam: string) => {
    if (!leagueId) return;
    try {
      await firebaseUtils.assignMissedPick(leagueId, forPlayerId, gameId, currentWeek, pickedTeam);
      // Reload games/standings — this may have just triggered a rescore if
      // the game was already final.
      setGames(await loadGamesWithCounts(leagueId, currentWeek));
      const leagueData = await firebaseUtils.getLeague(leagueId);
      const standingsData = await firebaseUtils.getStandings(
        leagueId,
        leagueData?.season || new Date().getFullYear()
      );
      setStandings(mergeStandingsWithRoster(standingsData, players));
    } catch (err) {
      setError(`Failed to assign missed pick: ${err}`);
      // Re-thrown (not just swallowed into the global error state) so a
      // caller doing its own local "did this actually work" UI — like the
      // Commissioner Dashboard's fill-in panel — can tell the difference
      // between a successful assignment and a silently failed one.
      throw err;
    }
  };

  const handleLockAllPassedKickoffGames = async (): Promise<number> => {
    if (!leagueId) return 0;
    try {
      const count = await firebaseUtils.lockAllPassedKickoffGames(leagueId, currentWeek);
      if (count > 0) {
        setGames(await loadGamesWithCounts(leagueId, currentWeek));
      }
      return count;
    } catch (err) {
      setError(`Failed to lock games: ${err}`);
      return 0;
    }
  };

  const handleSetPlayerPaid = async (targetPlayerId: string, hasPaid: boolean) => {
    if (!leagueId) return;
    try {
      await firebaseUtils.setPlayerPaidStatus(leagueId, targetPlayerId, hasPaid);
      setPlayers((prev) =>
        prev.map((p) => (p.id === targetPlayerId ? { ...p, hasPaid } : p))
      );
    } catch (err) {
      setError(`Failed to update paid status: ${err}`);
    }
  };

  const handleRemovePlayer = async (targetPlayerId: string) => {
    if (!leagueId) return;
    try {
      await firebaseUtils.removePlayerFromLeague(leagueId, targetPlayerId);
      setPlayers((prev) =>
        prev.map((p) => (p.id === targetPlayerId ? { ...p, removedFromLeague: true } : p))
      );
    } catch (err) {
      setError(`Failed to remove player: ${err}`);
    }
  };

  const handleRestorePlayer = async (targetPlayerId: string) => {
    if (!leagueId) return;
    try {
      await firebaseUtils.restorePlayerToLeague(leagueId, targetPlayerId);
      setPlayers((prev) =>
        prev.map((p) => (p.id === targetPlayerId ? { ...p, removedFromLeague: false } : p))
      );
    } catch (err) {
      setError(`Failed to restore player: ${err}`);
    }
  };

  const handleSetLeagueMaxPlayers = async (maxPlayers: number | null) => {
    if (!leagueId) return;
    try {
      await firebaseUtils.setLeagueMaxPlayers(leagueId, maxPlayers);
      setLeague((prev) => (prev ? { ...prev, maxPlayers } : prev));
    } catch (err) {
      setError(`Failed to update player cap: ${err}`);
    }
  };

  const handleSetLeagueName = async (name: string) => {
    if (!leagueId) return;
    try {
      await firebaseUtils.setLeagueName(leagueId, name);
      setLeague((prev) => (prev ? { ...prev, name } : prev));
    } catch (err) {
      setError(`Failed to update league name: ${err}`);
    }
  };

  const handleSetRegularSeasonPayoutSettings = async (settings: {
    entryFee: number | null;
    weeklyPayout: number | null;
    payouts: (number | null)[];
    dflAmount: number | null;
  }) => {
    if (!leagueId) return;
    try {
      await firebaseUtils.setRegularSeasonPayoutSettings(leagueId, settings);
      setLeague((prev) =>
        prev
          ? {
              ...prev,
              regularSeasonEntryFee: settings.entryFee,
              regularSeasonWeeklyPayout: settings.weeklyPayout,
              regularSeasonPayouts: settings.payouts,
              regularSeasonDflAmount: settings.dflAmount,
            }
          : prev
      );
    } catch (err) {
      setError(`Failed to update regular season payout settings: ${err}`);
    }
  };

  const handleSetPlayoffPayoutSettings = async (settings: {
    entryFee: number | null;
    payouts: (number | null)[];
  }) => {
    if (!leagueId) return;
    try {
      await firebaseUtils.setPlayoffPayoutSettings(leagueId, settings);
      setLeague((prev) =>
        prev
          ? { ...prev, playoffEntryFee: settings.entryFee, playoffPayouts: settings.payouts }
          : prev
      );
    } catch (err) {
      setError(`Failed to update playoff payout settings: ${err}`);
    }
  };

  const handleSetMyWeekLocked = async (locked: boolean) => {
    if (!leagueId || !playerId) return;
    try {
      await firebaseUtils.setPlayerWeekLock(leagueId, playerId, currentWeek, locked);
      setMyWeekLockedState(locked);
      // Only the commissioner's own week-lock actually reveals anything —
      // a regular player locking their own picks (also available to
      // anyone, not just the commissioner) doesn't broadcast them early.
      if (league?.commissionerId === playerId) {
        await firebaseUtils.updateCommissionerPicksVisibility(leagueId, playerId, currentWeek, locked);
      }
    } catch (err) {
      setError(`Failed to update week lock: ${err}`);
    }
  };

  const handleReorderGames = async (orderedGameIds: string[]) => {
    if (!leagueId) return;
    const reordered = orderedGameIds
      .map((id) => games.find((g) => g.id === id))
      .filter((g): g is schema.UIGame => !!g);
    setGames(reordered);
    try {
      await firebaseUtils.reorderWeekGames(leagueId, orderedGameIds);
    } catch (err) {
      setError(`Failed to save new game order: ${err}`);
      // Reload from source of truth since the optimistic update may now be wrong
      setGames(await loadGamesWithCounts(leagueId, currentWeek));
    }
  };

  const handleUpdateGameSchedule = async (gameId: string, gameTime: Date | null, timeTBD: boolean) => {
    if (!leagueId) return;
    try {
      await firebaseUtils.updateGameSchedule(leagueId, gameId, { gameTime, timeTBD });
      setGames(await loadGamesWithCounts(leagueId, currentWeek));
    } catch (err) {
      setError(`Failed to update game time: ${err}`);
    }
  };

  const handleSetManualLock = async (gameId: string, locked: boolean) => {
    if (!leagueId) return;
    try {
      await firebaseUtils.setManualLock(leagueId, gameId, locked);
      setGames(await loadGamesWithCounts(leagueId, currentWeek));
    } catch (err) {
      setError(`Failed to update lock: ${err}`);
    }
  };

  return (
    <LeagueContext.Provider
      value={{
        leagueId,
        playerId,
        // Derived, not stored — always in sync with league/playerId rather
        // than a separate piece of state that could drift out of sync with them.
        isCommissioner: !!league && !!playerId && league.commissionerId === playerId,
        league,
        players,
        games,
        standings,
        currentWeek,
        userPicks,
        userPickResults,
        tiebreakerQuestion,
        tiebreakerRule,
        tiebreakerAnswer,
        tiebreakerLocked,
        myTiebreakerGuess,
        weeklyLeader,
        leagueMaxWeeklyPoints:
          standings.length > 0
            ? Math.max(...standings.map((s) => s.highestWeek ?? 0))
            : null,
        loading,
        error,
        setLeagueId,
        setPlayerId,
        setCurrentWeek,
        advanceToWeek: handleAdvanceToWeek,
        updateMyName: handleUpdateMyName,
        updatePlayerPhone: handleUpdatePlayerPhone,
        updatePlayerShortName: handleUpdatePlayerShortName,
        assignMissedPick: handleAssignMissedPick,
        lockAllPassedKickoffGames: handleLockAllPassedKickoffGames,
        refreshGames: async () => {
          if (!leagueId) return;
          const week = currentWeekRef.current;
          const next = await loadGamesWithCounts(leagueId, week);
          if (currentWeekRef.current !== week) return;
          setGames(next);
        },
        setPlayerPaid: handleSetPlayerPaid,
        removePlayer: handleRemovePlayer,
        restorePlayer: handleRestorePlayer,
        setLeagueMaxPlayers: handleSetLeagueMaxPlayers,
        setLeagueName: handleSetLeagueName,
        setRegularSeasonPayoutSettings: handleSetRegularSeasonPayoutSettings,
        setPlayoffPayoutSettings: handleSetPlayoffPayoutSettings,
        myWeekLocked,
        setMyWeekLocked: handleSetMyWeekLocked,
        submitPicks: handleSubmitPicks,
        submitSinglePick: handleSubmitSinglePick,
        submitMyTiebreakerGuess: handleSubmitMyTiebreakerGuess,
        enterGameResult: handleEnterGameResult,
        scoreWeek: handleScoreWeek,
        setTiebreakerQuestion: handleSetTiebreakerQuestion,
        setTiebreakerAnswer: handleSetTiebreakerAnswer,
        lockTiebreaker: handleLockTiebreaker,
        unlockTiebreaker: handleUnlockTiebreaker,
        reorderGames: handleReorderGames,
        updateGameSchedule: handleUpdateGameSchedule,
        setManualLock: handleSetManualLock,
      }}
    >
      {children}
    </LeagueContext.Provider>
  );
}

export function useLeague() {
  const context = useContext(LeagueContext);
  if (!context) {
    throw new Error("useLeague must be used within LeagueProvider");
  }
  return context;
}
