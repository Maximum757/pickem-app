/**
 * Playoff bingo. Twenty-four categories, three squares each.
 * A card gets one square from each category, plus the free center.
 *
 * `seasons` is how many of the last 11 postseasons (2015–2025, 133 games,
 * Pro Bowl excluded) the event happened at least once. The three squares in
 * a category sit within one season of each other, so the draw does not hand
 * one player a much easier square.
 */

export type BingoSource = "score" | "box" | "play" | "drives";

export type BingoSquare = {
  id: string;
  lines: [string, string, string];
  name: string;
  /** Postseasons, out of 11, in which this happened at least once. */
  seasons: number;
  source: BingoSource;
};

export type BingoCategory = {
  id: string;
  choices: [BingoSquare, BingoSquare, BingoSquare];
};

function choice(
  category: string,
  letter: "a" | "b" | "c",
  lines: [string, string, string],
  name: string,
  seasons: number,
  source: BingoSource
): BingoSquare {
  return { id: `${category}${letter}`, lines, name, seasons, source };
}

export const BINGO_CATEGORIES: BingoCategory[] = [
  {
    id: "c01",
    choices: [
      choice("c01", "a", ["Total Score", "60+", "Points"], "Total Score 60+ Points", 11, "score"),
      choice("c01", "b", ["Player", "Records", "2+ Sacks"], "Player Records 2+ Sacks", 11, "box"),
      choice("c01", "c", ["Player Has", "125+ Receiving", "Yards"], "Player Has 125+ Receiving Yards", 11, "box"),
    ],
  },
  {
    id: "c02",
    choices: [
      choice("c02", "a", ["Successful", "2-Point", "Conversion"], "Successful 2-Point Conversion", 10, "play"),
      choice("c02", "b", ["Touchdown", "Overturned", "on Replay"], "Touchdown Overturned on Replay", 10, "play"),
      choice("c02", "c", ["Punt Downed", "Inside", "the 3"], "Punt Downed Inside the 3", 10, "play"),
    ],
  },
  {
    id: "c03",
    choices: [
      choice("c03", "a", ["Losing Team", "Scores 27+", "Points"], "Losing Team Scores 27+ Points", 10, "score"),
      choice("c03", "b", ["QB Scores", "a Pass TD and", "a Rush TD"], "QB Scores a Passing TD and a Rushing TD", 10, "box"),
      choice("c03", "c", ["Comeback", "From 10+", "Points Down"], "Comeback From 10+ Points Down", 10, "score"),
    ],
  },
  {
    id: "c04",
    choices: [
      choice("c04", "a", ["Pick-Six", "Thrown", ""], "Pick-Six Thrown", 9, "box"),
      choice("c04", "b", ["Muffed Punt", "Lost", ""], "Muffed Punt Lost", 9, "play"),
      choice("c04", "c", ["Player Scores", "3+", "Touchdowns"], "Player Scores 3+ Touchdowns", 9, "box"),
    ],
  },
  {
    id: "c05",
    choices: [
      choice("c05", "a", ["One Team", "Scores", "7 or Fewer"], "One Team Scores 7 or Fewer", 9, "score"),
      choice("c05", "b", ["QB Rushes", "for 60+", "Yards"], "QB Rushes for 60+ Yards", 9, "box"),
      choice("c05", "c", ["Missed FG", "of 50+", "Yards"], "Missed Field Goal of 50+ Yards", 9, "play"),
    ],
  },
  {
    id: "c06",
    choices: [
      choice("c06", "a", ["Total Score", "30 or", "Under"], "Total Score 30 or Under", 8, "score"),
      choice("c06", "b", ["One Team", "Records", "6+ Sacks"], "One Team Records 6+ Sacks", 8, "box"),
      choice("c06", "c", ["60+ Yard", "Rush or Pass", "Touchdown"], "60+ Yard Rushing or Passing Touchdown", 8, "score"),
    ],
  },
  {
    id: "c07",
    choices: [
      choice("c07", "a", ["Turnover", "Inside the", "Opponent's 10"], "Turnover Inside the Opponent's 10", 8, "play"),
      choice("c07", "b", ["Defender", "Offside on", "4th Down"], "Defender Offside on a 4th-Down Snap", 8, "play"),
      choice("c07", "c", ["Game Decided", "by 24+", "Points"], "Game Decided by 24+ Points", 8, "score"),
    ],
  },
  {
    id: "c08",
    choices: [
      choice("c08", "a", ["Game Goes", "Into", "Overtime"], "Game Goes Into Overtime", 7, "score"),
      choice("c08", "b", ["Game Decided", "by 1-2", "Points"], "Game Decided by 1-2 Points", 7, "score"),
      choice("c08", "c", ["4th-Quarter", "Lead Change", "Inside 2:00"], "4th-Quarter Lead Change Inside 2:00", 7, "score"),
    ],
  },
  {
    id: "c09",
    choices: [
      choice("c09", "a", ["Player Has", "125+ Rushing", "Yards"], "Player Has 125+ Rushing Yards", 7, "box"),
      choice("c09", "b", ["Two Missed", "Extra Points", "in One Game"], "Two Missed Extra Points in One Game", 7, "box"),
      choice("c09", "c", ["Fake Punt", "or Field Goal", ""], "Fake Punt or Field Goal", 7, "play"),
    ],
  },
  {
    id: "c10",
    choices: [
      choice("c10", "a", ["Player With", "2+ Interceptions", ""], "Player With 2+ Interceptions", 7, "box"),
      choice("c10", "b", ["Made Field", "Goal of", "55+ Yards"], "Made Field Goal of 55+ Yards", 7, "box"),
      choice("c10", "c", ["Score Tied", "at", "Halftime"], "Score Tied at Halftime", 7, "score"),
    ],
  },
  {
    id: "c11",
    choices: [
      choice("c11", "a", ["Scoop", "and Score", ""], "Scoop and Score", 6, "score"),
      choice("c11", "b", ["Field Goal", "Blocked", ""], "Field Goal Blocked", 6, "play"),
      choice("c11", "c", ["Missed FG", "Under", "40 Yards"], "Missed Field Goal Under 40 Yards", 6, "play"),
    ],
  },
  {
    id: "c12",
    choices: [
      choice("c12", "a", ["One Team", "Has 4+", "Turnovers"], "One Team Has 4+ Turnovers", 6, "box"),
      choice("c12", "b", ["One Team", "Has 90+", "Penalty Yards"], "One Team Has 90+ Penalty Yards", 6, "box"),
      choice("c12", "c", ["Scoreless", "First", "Quarter"], "Scoreless First Quarter", 7, "score"),
    ],
  },
  {
    id: "c13",
    choices: [
      choice("c13", "a", ["QB Throws", "for 400+", "Yards"], "QB Throws for 400+ Yards", 5, "box"),
      choice("c13", "b", ["Winning Team", "Scores", "Under 17"], "Winning Team Scores Under 17", 5, "score"),
      choice("c13", "c", ["One Team", "Scores", "48+ Points"], "One Team Scores 48+ Points", 5, "score"),
    ],
  },
  {
    id: "c14",
    choices: [
      choice("c14", "a", ["Safety", "Scored", ""], "Safety Scored", 4, "play"),
      choice("c14", "b", ["Illegal", "Blindside", "Block"], "Illegal Blindside Block", 4, "play"),
      choice("c14", "c", ["Tripping", "Penalty", ""], "Tripping Penalty", 4, "play"),
    ],
  },
  {
    id: "c15",
    choices: [
      choice("c15", "a", ["Kickoff", "Return", "Touchdown"], "Kickoff Return Touchdown", 3, "box"),
      choice("c15", "b", ["Punt", "Blocked", ""], "Punt Blocked", 3, "play"),
      choice("c15", "c", ["Two Players", "Rush for", "100+ Yards"], "Two Players Rush for 100+ Yards", 3, "box"),
    ],
  },
  {
    id: "c16",
    choices: [
      choice("c16", "a", ["Successful", "Onside", "Kick"], "Successful Onside Kick", 2, "play"),
      // Counted as a 40+ yard touchdown pass with 20 seconds or less left in the 4th.
      // That is the Janis throw and the Minneapolis Miracle, not every heave.
      choice("c16", "b", ["Hail Mary", "Touchdown", ""], "Hail Mary Touchdown", 2, "play"),
      choice("c16", "c", ["Punt Return", "Touchdown", ""], "Punt Return Touchdown", 1, "box"),
    ],
  },
  {
    id: "c17",
    choices: [
      choice("c17", "a", ["Roughing", "the Kicker", ""], "Roughing the Kicker", 3, "play"),
      choice("c17", "b", ["Blocked", "Extra", "Point"], "Blocked Extra Point", 3, "play"),
      choice("c17", "c", ["Defensive", "Two-Point", "Attempt"], "Defensive Two-Point Attempt", 3, "play"),
    ],
  },
  {
    id: "c18",
    choices: [
      choice("c18", "a", ["Unsportsmanlike", "Conduct", ""], "Unsportsmanlike Conduct", 9, "play"),
      choice("c18", "b", ["Illegal", "Shift", ""], "Illegal Shift", 9, "play"),
      choice("c18", "c", ["Won After", "Trailing", "at Halftime"], "Won After Trailing at Halftime", 9, "score"),
    ],
  },
  {
    id: "c19",
    choices: [
      choice("c19", "a", ["Failed", "2-Point", "Conversion"], "Failed 2-Point Conversion", 11, "play"),
      choice("c19", "b", ["3 Straight", "Touchdown", "Drives"], "3 Straight Touchdown Drives", 11, "drives"),
      choice("c19", "c", ["Punt From", "Inside the", "Opponent's 40"], "Punt From Inside the Opponent's 40", 11, "play"),
    ],
  },
  {
    id: "c20",
    choices: [
      choice("c20", "a", ["Fourth Down", "Converted", ""], "Fourth Down Converted", 11, "box"),
      choice("c20", "b", ["Player With", "10+ Receptions", ""], "Player With 10+ Receptions", 11, "box"),
      choice("c20", "c", ["Two Players", "With 100+", "Receiving"], "Two Players With 100+ Receiving Yards", 11, "box"),
    ],
  },
  {
    id: "c21",
    choices: [
      choice("c21", "a", ["Roughing", "the Passer", ""], "Roughing the Passer", 11, "play"),
      choice("c21", "b", ["Offensive", "Holding", ""], "Offensive Holding", 11, "play"),
      choice("c21", "c", ["Defensive", "Pass", "Interference"], "Defensive Pass Interference", 11, "play"),
    ],
  },
  {
    id: "c22",
    choices: [
      choice("c22", "a", ["Horse-Collar", "Tackle", ""], "Horse-Collar Tackle", 5, "play"),
      choice("c22", "b", ["One Team", "Does Not", "Punt"], "One Team Does Not Punt", 5, "box"),
      choice("c22", "c", ["One Team", "Loses 3+", "Fumbles"], "One Team Loses 3+ Fumbles", 5, "box"),
    ],
  },
  {
    id: "c23",
    choices: [
      choice("c23", "a", ["Face Mask", "Penalty", ""], "Face Mask Penalty", 10, "play"),
      choice("c23", "b", ["Illegal", "Formation", ""], "Illegal Formation", 10, "play"),
      choice("c23", "c", ["Illegal", "Contact", ""], "Illegal Contact", 9, "play"),
    ],
  },
  {
    id: "c24",
    choices: [
      choice("c24", "a", ["A Game Opens", "With a", "Touchdown"], "A Game Opens With a Touchdown", 11, "score"),
      choice("c24", "b", ["A Game Opens", "With a", "Field Goal"], "A Game Opens With a Field Goal", 11, "score"),
      choice("c24", "c", ["Unnecessary", "Roughness", ""], "Unnecessary Roughness", 11, "play"),
    ],
  },
];

export const FREE_SQUARE: BingoSquare = {
  id: "free",
  lines: ["FREE", "SPACE", ""],
  name: "Free Space",
  seasons: 11,
  source: "score",
};

export const BINGO_SQUARES: BingoSquare[] = BINGO_CATEGORIES.flatMap((category) => [...category.choices]);

/** Cells that hold a category which has hit in every one of the last 11 postseasons. Spread so no line contains two of them. */
const LOCK_CELLS = [2, 5, 13, 16, 24];

const LINES: number[][] = [
  ...[0, 1, 2, 3, 4].map((row) => [0, 1, 2, 3, 4].map((col) => row * 5 + col)),
  ...[0, 1, 2, 3, 4].map((col) => [0, 1, 2, 3, 4].map((row) => row * 5 + col)),
  [0, 6, 12, 18, 24],
  [4, 8, 12, 16, 20],
];

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function isLock(category: BingoCategory): boolean {
  return category.choices.every((square) => square.seasons === 11);
}

/** Which category sits in each of the 25 cells. Index 12 is the free center. */
function cardLayout(): Array<number | "free"> {
  const locks: number[] = [];
  const rest: number[] = [];
  BINGO_CATEGORIES.forEach((category, index) => {
    (isLock(category) ? locks : rest).push(index);
  });
  const slots: Array<number | "free" | null> = Array(25).fill(null);
  slots[12] = "free";
  if (locks.length === LOCK_CELLS.length) {
    locks.forEach((categoryIndex, index) => {
      slots[LOCK_CELLS[index]] = categoryIndex;
    });
    let next = 0;
    for (let cell = 0; cell < 25; cell++) {
      if (slots[cell] == null) slots[cell] = rest[next++];
    }
    return slots as Array<number | "free">;
  }
  const sequential: Array<number | "free"> = [];
  let next = 0;
  for (let cell = 0; cell < 25; cell++) sequential.push(cell === 12 ? "free" : next++);
  return sequential;
}

const LAYOUT = cardLayout();

/** Same card every time for a player. Adding someone else does not reshuffle it. */
export function dealCard(leagueId: string, playerId: string): BingoSquare[] {
  return LAYOUT.map((slot) => {
    if (slot === "free") return FREE_SQUARE;
    const category = BINGO_CATEGORIES[slot];
    const pick = hashString(`${leagueId}:${playerId}:bingo:${category.id}`) % 3;
    return category.choices[pick];
  });
}

export type BingoProgress = {
  twoAway: number;
  oneAway: number;
  bingo: number;
  need: string[];
};

function marked(square: BingoSquare, hits: Record<string, boolean>): boolean {
  return square.id === FREE_SQUARE.id || !!hits[square.id];
}

export function bingoProgress(card: BingoSquare[], hits: Record<string, boolean>): BingoProgress {
  let twoAway = 0;
  let oneAway = 0;
  let bingo = 0;
  const need = new Set<string>();
  if (card.length !== 25) return { twoAway, oneAway, bingo, need: [] };
  for (const line of LINES) {
    const missing = line.filter((index) => !marked(card[index], hits));
    if (missing.length === 0) bingo += 1;
    else if (missing.length === 1) {
      oneAway += 1;
      need.add(card[missing[0]].name);
    } else if (missing.length === 2) twoAway += 1;
  }
  return { twoAway, oneAway, bingo, need: [...need] };
}
