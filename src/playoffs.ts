/**
 * Playoffs are weeks 19–22. Same contrarian scoring as the regular season,
 * with the round's multiplier from the old sheet (Wild Card ×1,
 * Divisional ×1.25, Conference ×1.5, Super Bowl ×2). The fraction is
 * dropped, same as ROUNDDOWN. A separate standings pool keeps those
 * points off the regular-season table.
 *
 * ESPN posts the slots before the teams. A game is not written until both
 * sides are real abbreviations.
 */

export const PLAYOFF_ROUNDS = [
  { week: 19, espnWeek: 1, name: "Wild Card", code: "WildCard", multiplier: 1 },
  { week: 20, espnWeek: 2, name: "Divisional", code: "Divisional", multiplier: 1.25 },
  { week: 21, espnWeek: 3, name: "Conference", code: "Championship", multiplier: 1.5 },
  { week: 22, espnWeek: 4, name: "Super Bowl", code: "SuperBowl", multiplier: 2 },
] as const;

export type PlayoffRound = (typeof PLAYOFF_ROUNDS)[number];

const TEAM_ALIASES: Record<string, string> = { WSH: "WAS", JAC: "JAX", LA: "LAR" };

export function normalizeTeam(code: string): string {
  const upper = (code || "").toUpperCase();
  return TEAM_ALIASES[upper] || upper;
}

export function isPlayoffWeek(week: number): boolean {
  return PLAYOFF_ROUNDS.some((round) => round.week === week);
}

/** Points a correct pick pays: other side's count, times the round, fraction dropped. */
export function playoffPoints(otherSidePickers: number, multiplier: number): number {
  return Math.floor(otherSidePickers * multiplier);
}

export function weekLabel(week: number): string {
  if (week === 0) return "Week 0";
  const round = PLAYOFF_ROUNDS.find((item) => item.week === week);
  return round ? round.name : `Week ${week}`;
}

export type PlayoffGameSeed = {
  id: string;
  week: number;
  round: PlayoffRound["code"];
  multiplier: number;
  order: number;
  awayTeam: string;
  homeTeam: string;
  gameTimeMs: number | null;
  timeTBD: boolean;
};

type EspnCompetitor = { homeAway?: string; team?: { abbreviation?: string } };
type EspnEvent = {
  id?: string;
  date?: string;
  competitions?: Array<{ date?: string; competitors?: EspnCompetitor[] }>;
};

function midnightEastern(ms: number): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const hour = parts.find((part) => part.type === "hour")?.value;
  const minute = parts.find((part) => part.type === "minute")?.value;
  return hour === "00" && minute === "00";
}

/** Real matchups from one ESPN postseason scoreboard. TBD slots are counted, not returned. */
export function parsePlayoffScoreboard(
  round: PlayoffRound,
  events: EspnEvent[]
): { games: PlayoffGameSeed[]; waiting: number } {
  const games: PlayoffGameSeed[] = [];
  let waiting = 0;
  for (const event of events) {
    const comp = event.competitions?.[0];
    if (!comp || !event.id) {
      waiting += 1;
      continue;
    }
    const home = (comp.competitors || []).find((side) => side.homeAway === "home");
    const away = (comp.competitors || []).find((side) => side.homeAway === "away");
    const homeTeam = home?.team?.abbreviation ? normalizeTeam(home.team.abbreviation) : "";
    const awayTeam = away?.team?.abbreviation ? normalizeTeam(away.team.abbreviation) : "";
    if (!homeTeam || !awayTeam || homeTeam === "TBD" || awayTeam === "TBD") {
      waiting += 1;
      continue;
    }
    const raw = comp.date || event.date;
    const parsed = raw ? Date.parse(raw) : NaN;
    const hasTime = Number.isFinite(parsed) && !midnightEastern(parsed);
    games.push({
      id: `po-${event.id}`,
      week: round.week,
      round: round.code,
      multiplier: round.multiplier,
      order: 0,
      awayTeam,
      homeTeam,
      gameTimeMs: hasTime ? parsed : null,
      timeTBD: !hasTime,
    });
  }
  games.sort(
    (a, b) =>
      (a.gameTimeMs ?? Number.MAX_SAFE_INTEGER) - (b.gameTimeMs ?? Number.MAX_SAFE_INTEGER) ||
      a.id.localeCompare(b.id)
  );
  games.forEach((game, index) => {
    game.order = index;
  });
  return { games, waiting };
}
