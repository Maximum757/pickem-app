/**
 * Firestore Schema for Pick 'Em App
 * Collections, documents, and TypeScript types
 *
 * DATE FIELDS: every timestamp field on a Firestore *Doc interface below is
 * typed as Timestamp, not Date — that's what actually gets written
 * (Timestamp.now() / Timestamp.fromDate()) and what actually comes back on a
 * read. The UI-facing types further down (UIGame, etc.) use real Date,
 * post-conversion — see toUIDate() in LeagueContext.tsx, which calls
 * Timestamp.toDate() rather than casting. Mixing these up compiles fine with
 * `as` casts but crashes at runtime the first time UI code calls a Date
 * method (toLocaleString(), etc.) on what's actually a Timestamp object.
 */

import { Timestamp } from "firebase/firestore";

// ============================================================================
// POLLS
// /leagues/{leagueId}/polls/{pollId}
// /leagues/{leagueId}/polls/{pollId}/votes/{playerId}
// One open-ended question with a fixed list of options. Each member votes
// once; the vote doc id is the voter's auth uid, which is what the security
// rules use to keep a vote readable and writable only by its owner.
// ============================================================================

export interface PollDoc {
  id: string;
  question: string;
  options: string[];
  createdAt: Timestamp;
  createdBy: string; // auth uid of the commissioner who created it
  closed: boolean;
}

export interface PollVoteDoc {
  optionIndex: number;
  votedAt: Timestamp;
}

// ============================================================================
// FIRESTORE COLLECTION STRUCTURE
// ============================================================================

/**
 * /leagues/{leagueId}
 * Top-level league document: metadata, settings
 */
export interface LeagueDoc {
  id: string;
  name: string;
  season: number; // 2025, etc.
  commissionerId: string;
  playerCount: number;
  maxPlayers?: number | null; // Signup cap set by the commissioner — null/absent
                               // means no cap. Enforced client-side at signup
                               // (see AuthContext.signUp) — not a hard server-side
                               // guarantee; see the note in that function.
  // Regular season and playoffs are genuinely separate pools — separate
  // entry fees, separate prize structures — not one combined number split
  // visually. Standings' weekly/season winnings only ever draw from the
  // regularSeason* fields. Playoff points live on standings/{season}-playoffs
  // (weeks 19–22) and never get added to the regular-season total.
  regularSeasonEntryFee?: number | null;
  regularSeasonWeeklyPayout?: number | null; // $ awarded to that week's points leader.
  regularSeasonPayouts?: (number | null)[]; // 1st through 5th place, in order —
                                             // any entry can be 0/null if the
                                             // league doesn't pay that deep.
  regularSeasonDflAmount?: number | null; // "Dead F***ing Last" — a season-long
                                           // standings concept like the 1st-5th
                                           // payouts, so it follows the same
                                           // wait-for-Week-18 reveal rule. Can be
                                           // entered as a negative number for a
                                           // penalty the last-place player owes,
                                           // or positive for a consolation prize
                                           // — commissioner's call, not enforced.
  playoffEntryFee?: number | null;
  playoffPayouts?: (number | null)[]; // Same 1st-5th shape as regular season,
                                       // for now — adjust if the real playoff
                                       // structure ends up different (e.g.
                                       // bracket-based) once that's built.
  bingoHits?: { [squareId: string]: boolean }; // Playoff bingo. A square is true once it has happened.
  currentWeek: number; // The week players/commissioner see by default on open.
                        // Advanced explicitly by the commissioner (setLeagueCurrentWeek) —
                        // not inferred from wall-clock time, since bye weeks and a
                        // fixed Week 0 test slate make date-based inference unreliable.
  createdAt: Timestamp;
  updatedAt: Timestamp;
  commissionerAuthCode: string; // Simple auth for commissioner console
}

/**
 * /leagues/{leagueId}/players/{playerId}
 * Player roster
 */
export interface PlayerDoc {
  id: string;
  leagueId: string;
  name: string;
  email?: string;
  isCommissioner: boolean;
  joinedAt: Timestamp;
  isWildcardPicker: boolean; // True if this is youngest son (auto-fills missed picks)
  hasPaid?: boolean; // Dues tracking — commissioner-set, defaults to unpaid
  removedFromLeague?: boolean; // Soft-remove ("boot") — see removePlayerFromLeague()
                                // in firebase-utils.ts. Never hard-delete the doc:
                                // AuthGate's self-heal recreates a missing player doc
                                // on next login, which would silently un-boot them.
  phone?: string; // Commissioner-entered, for reaching someone about a missed
                   // pick — same privacy caveat as email on this same doc (see
                   // the players collection comment in firestore.rules): not
                   // field-level restricted, technically readable by anyone
                   // signed in, though only ever surfaced in the UI on the
                   // commissioner-only Members tab.
  shortName?: string; // Max 5 chars, commissioner-set — used specifically for
                       // compact displays like the Weekly Recap grid, where a
                       // full name/team name would force wide columns. Falls
                       // back to a truncated version of name when unset.
}

/**
 * /leagues/{leagueId}/games/{gameId}
 * Game schedule and static info
 *
 * SCHEDULE FLEX: The real NFL schedule isn't static. Sunday games can flex into
 * primetime, and the final 1-2 weeks of the season often don't get real days/times
 * until days before kickoff. `order` is the field that actually controls display
 * and pick-sheet position — it's set by the commissioner (reorderable any time) and
 * is INDEPENDENT of gameTime. `gameTime` is nullable and `timeTBD` is the honest
 * flag for "we don't know yet." Locking follows gameTime when it's known; for TBD
 * games there's nothing to lock automatically against, so `isManuallyLocked` is the
 * escape hatch the commissioner uses if a TBD game needs to close early (e.g. word
 * comes down that kickoff is imminent before Tuesday's check copies ESPN's
 * kickoff onto gameTime).
 */
export interface GameDoc {
  id: string;
  leagueId: string;
  week: number;
  order: number; // Display / pick-sheet position. Commissioner-controlled, reorderable any time.
  homeTeam: string; // Team abbreviation (e.g., "KC")
  awayTeam: string;
  gameTime: Timestamp | null; // Kickoff time. Null until the league (or commissioner) sets it.
  timeTBD: boolean; // True when gameTime is unknown/unset — common for flex games and late-season weeks.
  locksAt?: Timestamp; // When picks close, if earlier than kickoff. Monday games lock at Sunday night.
  isPlayoff: boolean;
  playoffRound?: string; // "WildCard", "Divisional", "Championship", "SuperBowl"
  playoffMultiplier: number; // 1, 1.25, 1.5, 2
  isLocked: boolean; // True once kickoff passes (or set manually for a TBD game — see isManuallyLocked)
  isManuallyLocked?: boolean; // Commissioner override to lock a TBD game before gameTime is ever set
  awaySpread?: string; // e.g. "+3.5" — informational only pre-lock, has zero bearing on scoring
  homeSpread?: string;
  // Written by the free ESPN scoreboard poller while a game is in progress.
  // Cleared once a final result is stored. Display-only — scoring uses `result`.
  live?: {
    awayScore: number;
    homeScore: number;
    status: "in_progress" | "final";
    detail: string; // ESPN shortDetail, e.g. "Q3 4:12"
    updatedAt: Timestamp;
  };
  result?: {
    winner: string;
    loser: string;
    winnerScore: number;
    loserScore: number;
    resultEnteredAt: Timestamp;
    resultEnteredBy: string; // Commissioner ID, or "espn-scoreboard"
  };
}

/**
 * /leagues/{leagueId}/picks/{pickId}
 * Individual player picks for each game
 * Format: one document per player-per-game for easy querying
 */
export interface PickDoc {
  id: string; // Composite: playerId_gameId
  leagueId: string;
  playerId: string;
  gameId: string;
  week: number;
  pickedTeam: string; // Team abbreviation
  isWildcard: boolean; // True if auto-filled by wildcard picker
  // DFL board only. "late" means the player got this pick in late, so it
  // scores like their own. Absent or "random" means they never picked.
  dflCountsAs?: "random" | "late";
  submittedAt: Timestamp;
  isCorrect?: boolean; // Filled after result entered
  pointsAwarded?: number; // Filled after result + scoring
  // Denormalized, not derived at read time. Earlier versions of the reveal
  // rule tried to compute "should this pick be visible to everyone yet" at
  // READ time using get() calls against the game/league/lock docs — that
  // repeatedly failed for regular (non-commissioner) accounts on broad list
  // queries in real testing, strongly suggesting Firestore doesn't reliably
  // allow that pattern for list reads the way isolated single-document
  // checks do. This field is set directly, at the exact moments a game
  // locks or the commissioner locks their own week (see
  // markPicksVisibleForGame / updateCommissionerPicksVisibility in
  // firebase-utils.ts) — the same query-filter-matches-rule-condition
  // pattern already confirmed working for "see your own picks."
  visibleToAll?: boolean;
}

/**
 * /leagues/{leagueId}/tiebreakerGuesses/{playerId}_{week}
 * A player's own numeric guess for that week's tiebreaker question — separate
 * from WeeklyTiebreakerDoc, which holds the commissioner's question/rule and
 * (once known) the actual correct answer. Players always see the question
 * text and their own guess; everyone else's guesses stay private until the
 * last game of the week locks (see visibleToAll on TiebreakerGuessDoc).
 */
export interface TiebreakerGuessDoc {
  id: string; // `${playerId}_${week}`
  leagueId: string;
  playerId: string;
  week: number;
  guess: number;
  submittedAt: Timestamp;
  // True when this guess was auto-filled at lock time because the player
  // never submitted one — carried forward from their most recent prior
  // week's guess. False/absent for a guess the player actually entered.
  carriedForward?: boolean;
  // Same reveal pattern as PickDoc.visibleToAll: other players only see
  // this guess on Weekly Summary once the week's LAST game (highest
  // pick-sheet `order`) has locked. Set by maybeRevealTiebreakerGuesses()
  // in firebase-utils.ts at that moment.
  visibleToAll?: boolean;
}

/**
 * /leagues/{leagueId}/playerWeekLocks/{playerId}_{week}
 * A player's OWN self-lock on their own picks for one week — separate from
 * the per-game kickoff lock. Mainly for the commissioner: a deliberate
 * "these are final" moment before their picks effectively get broadcast
 * (they're visible to everyone the moment they're made, by design — see
 * firestore.rules), rather than other players watching them get edited
 * mid-decision. Any player can use it on their own picks too, though the
 * per-game kickoff lock is what actually matters for everyone else.
 */
export interface PlayerWeekLockDoc {
  id: string; // `${playerId}_${week}`
  leagueId: string;
  playerId: string;
  week: number;
  locked: boolean;
  lockedAt: Timestamp;
}

export function getPlayerWeekLockId(playerId: string, week: number): string {
  return `${playerId}_${week}`;
}

export function getTiebreakerGuessId(playerId: string, week: number): string {
  return `${playerId}_${week}`;
}

/**
 * /leagues/{leagueId}/gamePickCounts/{gameId}
 * Aggregate pick counts by team for one game. This is the ONLY way a
 * non-commissioner player ever sees pick distribution — individual pick docs
 * stay private (see firestore.rules), but once a game locks there's no harm
 * in the split being public, and the contrarian format depends on it
 * eventually being visible. Recomputed by the commissioner's actions that
 * lock a game (enterGameResult, setManualLock, lockGame) — see
 * recomputeGamePickCounts() in firebase-utils.ts.
 */
export interface GamePickCountsDoc {
  gameId: string;
  leagueId: string;
  counts: { [team: string]: number };
  updatedAt: Timestamp;
}

/**
 * /leagues/{leagueId}/weeklyTiebreakers/{week}
 * Commissioner-entered tiebreaker for each week
 */
export interface WeeklyTiebreakerDoc {
  leagueId: string;
  week: number;
  question: string; // "Mahomes passing yards", "Total score", etc.
  answer: number | null; // The correct answer — usually not known when the
                          // question is set, only once the relevant game
                          // finishes. Question/rule can be set independently
                          // of this ever being filled in.
  rule: "closest" | "closest_without_going_over";
  locked: boolean; // Once true, no new/changed guesses are accepted — see
                    // lockTiebreaker() in firebase-utils.ts, which also
                    // backfills anyone missing a guess from their last one.
  enteredAt: Timestamp;
  enteredBy: string; // Commissioner ID
  // Who won the tiebreaker among the players tied for this week's points
  // lead — see resolveTiebreakerWinner() in firebase-utils.ts. Not the
  // closest guess in the whole league. More than one id means those
  // leaders were equally close, which still splits the payout; a single
  // id is the normal case. Stored here because regular players can't read
  // everyone's guesses, so only the commissioner's client (which can) runs
  // the resolution, when the answer is saved.
  resolvedWinnerIds?: string[];
}

/**
 * /leagues/{leagueId}/standings/{season}
 * Cached season standings (updated after each week's scoring)
 * Use composite doc for easy updates
 */
export interface StandingsDoc {
  leagueId: string;
  season: number;
  lastUpdatedAt: Timestamp;
  standings: {
    rank: number;
    playerId: string;
    playerName: string;
    totalPoints: number;
    totalCorrect: number;
    highestWeek: number | null;
    secondHighestWeek: number | null;
  }[];
}

/**
 * /leagues/{leagueId}/weeklyScores/{week}
 * Cache of all player scores for a given week
 */
export interface WeeklyScoresDoc {
  leagueId: string;
  week: number;
  scoredAt: Timestamp;
  // How many games this week has, and how many are final. Standings uses
  // this to know a week is over without reading every game doc. Missing on
  // sheets written before this existed; those weeks are treated as finished
  // once the league has moved on.
  gameCount?: number;
  gamesFinal?: number;
  scores: {
    playerId: string;
    playerName: string;
    gamesCorrect: number;
    pointsRaw: number;
    pointsAfterMultiplier: number;
  }[];
}

// ============================================================================
// FIRESTORE HELPER FUNCTIONS (Query Builders)
// ============================================================================

/**
 * Get all games for a week, in display order.
 * NOTE: ordered by `order`, not `gameTime` — gameTime can be null (TBD) for
 * flex games and late-season weeks, so it can't be the sort key.
 */
export function getGamesForWeekQuery(leagueId: string, week: number) {
  return {
    collection: `leagues/${leagueId}/games`,
    where: [["week", "==", week]],
    orderBy: [["order", "asc"]],
  };
}

/**
 * Get all picks for a player in a week
 */
export function getPlayerWeeklyPicksQuery(
  leagueId: string,
  playerId: string,
  week: number
) {
  return {
    collection: `leagues/${leagueId}/picks`,
    where: [
      ["playerId", "==", playerId],
      ["week", "==", week],
    ],
  };
}

/**
 * Get all picks for a game (to calculate contrarian split)
 */
export function getGamePicksQuery(leagueId: string, gameId: string) {
  return {
    collection: `leagues/${leagueId}/picks`,
    where: [["gameId", "==", gameId]],
  };
}

/**
 * Get all players in league
 */
export function getPlayersQuery(leagueId: string) {
  return {
    collection: `leagues/${leagueId}/players`,
    orderBy: [["name", "asc"]],
  };
}

/**
 * Composite ID for a pick (for easy document naming)
 */
export function getPickId(playerId: string, gameId: string): string {
  return `${playerId}_${gameId}`;
}

/**
 * Reverse: parse playerId and gameId from composite pick ID
 */
export function parsePickId(pickId: string): {
  playerId: string;
  gameId: string;
} {
  const [playerId, gameId] = pickId.split("_");
  return { playerId, gameId };
}

// ============================================================================
// FIRESTORE WRITE OPERATIONS (Batched for transactions)
// ============================================================================

/**
 * Score a single week: calculate points for all picks, update standings
 * This is a complex operation that should be:
 * 1. Fetch all games for week
 * 2. Fetch all picks for week
 * 3. Fetch all results
 * 4. Run scoring engine
 * 5. Batch write: update pick.isCorrect, pick.pointsAwarded, create weeklyScoresDoc
 * 6. Recalculate and update standingsDoc
 *
 * Pseudo-code for transaction:
 */
export interface ScoreWeekOperation {
  leagueId: string;
  week: number;
  commissionerId: string;
}

/**
 * Enter result for a game
 * Updates: game.result, game.isLocked (if final)
 * Triggers scoring recalc for that week
 */
export interface EnterGameResultOperation {
  leagueId: string;
  gameId: string;
  winner: string;
  loser: string;
  winnerScore: number;
  loserScore: number;
  commissionerId: string;
}

/**
 * Submit picks for a player in a week
 * Validates:
 * - All games for week are not yet locked
 * - Player submits one pick per game
 * Writes: creates/updates PickDoc for each game
 */
export interface SubmitPicksOperation {
  leagueId: string;
  playerId: string;
  week: number;
  picks: Array<{
    gameId: string;
    pickedTeam: string;
  }>;
}

/**
 * Wildcard auto-fill: for missed picks, generate random team
 * Writes: creates PickDoc with isWildcard=true
 */
export interface AutofillMissedPicksOperation {
  leagueId: string;
  playerId: string; // Wildcard picker ID
  week: number;
  gamesToFill: string[]; // gameIds without picks
}

// ============================================================================
// TYPES FOR CLIENT-SIDE STATE
// ============================================================================

export interface UILeague {
  id: string;
  name: string;
  season: number;
  playerCount: number;
  maxPlayers?: number | null;
  regularSeasonEntryFee?: number | null;
  regularSeasonWeeklyPayout?: number | null;
  regularSeasonPayouts?: (number | null)[];
  regularSeasonDflAmount?: number | null;
  playoffEntryFee?: number | null;
  playoffPayouts?: (number | null)[];
  bingoHits?: { [squareId: string]: boolean };
  commissionerId: string;
  currentWeek: number;
}

export interface UIGame {
  id: string;
  week: number;
  order: number;
  homeTeam: string;
  awayTeam: string;
  gameTime: Date | null;
  timeTBD: boolean;
  isLocked: boolean;
  isManuallyLocked?: boolean;
  playoffMultiplier: number;
  awaySpread?: string;
  homeSpread?: string;
  live?: {
    awayScore: number;
    homeScore: number;
    status: "in_progress" | "final";
    detail: string;
  };
  result?: {
    winner: string;
    loser: string;
    winnerScore: number;
    loserScore: number;
  };
  pickCounts?: {
    [team: string]: number; // Populated once locked, from GamePickCountsDoc — see firestore-schema.ts
  };
}

export interface UIStanding {
  rank: number;
  playerId: string;
  playerName: string;
  totalPoints: number;
  totalCorrect: number;
  highestWeek: number | null;
  secondHighestWeek: number | null;
}

export interface UIPickScreen {
  week: number;
  games: UIGame[];
  playerPicks: {
    [gameId: string]: string; // gameId -> pickedTeam
  };
  isSubmitted: boolean; // True if week is locked or already submitted
}
