/**
 * Playoff bingo, from the 2025 sheet. Forty-eight squares, a 5×5 card per
 * player, and a square marks for the whole league once it happens.
 * Two Away / One Away / BINGO count lines the same way the sheet did.
 */

export type BingoSquare = {
  id: string;
  lines: [string, string, string];
  name: string;
};

export const BINGO_SQUARES: BingoSquare[] = [
  { id: "a1", lines: ["Game Goes", "Into", "Overtime"], name: "Game Goes Into Overtime" },
  { id: "a2", lines: ["Scoop and", "Score", "TD"], name: "Scoop and Score TD" },
  { id: "a3", lines: ["Successful", "2-Point", "Conversion"], name: "Successful 2-Point Conversion" },
  { id: "a4", lines: ["One Player", "Has 125+", "Receiving Yards"], name: "One Player Has 125+ Receiving Yards" },
  { id: "a5", lines: ["Single Team", "Scores", "37+ Points"], name: "Single Team Scores 37+ Points" },
  { id: "a6", lines: ["Touchdown", "Overturned", "on Replay"], name: "Touchdown Overturned on Replay" },
  { id: "a7", lines: ["Defensive", "Penalty on", "4th Down Play"], name: "Defensive Penalty on 4th Down Play" },
  { id: "a8", lines: ["Team Punts", "From Inside", "Opponent's 40"], name: "Team Punts From Inside Opponent's 40" },
  { id: "a9", lines: ["Game", "Decided by", "1-2 Points"], name: "Game Decided by 1-2 Points" },
  { id: "a10", lines: ["Pick-Six", "Thrown", ""], name: "Pick-Six Thrown" },
  { id: "a11", lines: ["Failed", "2-Point", "Conversion"], name: "Failed 2-Point Conversion" },
  { id: "a12", lines: ["One Player", "Has 125+", "Rushing Yards"], name: "One Player Has 125+ Rushing Yards" },
  { id: "a13", lines: ["Lead Change", "After 2-Minute", "Warning"], name: "Lead Change After 2-Minute Warning" },
  { id: "a14", lines: ["Turnover", "Inside", "Opponent's 10"], name: "Turnover Inside Opponent's 10" },
  { id: "a15", lines: ["Player Jumps", "Before 4th", "Down SNAP"], name: "Player Jumps Before 4th Down SNAP" },
  { id: "a16", lines: ["Punt Downed", "Inside", "the 3"], name: "Punt Downed Inside the 3" },
  { id: "b1", lines: ["60+ Yard", "Touchdown", "Play"], name: "60+ Yard Touchdown Play" },
  { id: "b2", lines: ["Kickoff", "Return", "Touchdown"], name: "Kickoff Return Touchdown" },
  { id: "b3", lines: ["Total Score", "≥60", "Points"], name: "Total Score ≥60 Points" },
  { id: "b4", lines: ["Missed", "Extra", "Point"], name: "Missed Extra Point" },
  { id: "b5", lines: ["Trick Play", "Gains a", "1st Down/TD"], name: "Trick Play Gains a 1st Down/TD" },
  { id: "b6", lines: ["Fake", "Punt/FG", "Attempted"], name: "Fake Punt/FG Attempted" },
  { id: "b7", lines: ["Safety", "Scored", ""], name: "Safety Scored" },
  { id: "b8", lines: ["Losing Team", "Scores 27+", "Points"], name: "Losing Team Scores 27+ Points" },
  { id: "b9", lines: ["QB with 60+", "Rushing", "Yards"], name: "QB with 60+ Rushing Yards" },
  { id: "b10", lines: ["Punt", "Return", "Touchdown"], name: "Punt Return Touchdown" },
  { id: "b11", lines: ["Total Score", "≤30", "Points"], name: "Total Score ≤30 Points" },
  { id: "b12", lines: ["Missed FG", "<40", "Yards"], name: "Missed FG <40 Yards" },
  { id: "b13", lines: ["Trick Play", "Loses 10+", "Yards/Turnover"], name: "Trick Play Loses 10+ Yards/Turnover" },
  { id: "b14", lines: ["FG Attempt", "Fielded by", "Defense"], name: "FG Attempt Fielded by Defense" },
  { id: "b15", lines: ["Muffed", "Punt", "LOST"], name: "Muffed Punt LOST" },
  { id: "b16", lines: ["Game Decided", "by 18+ Points", "(Blowout)"], name: "Game Decided by 18+ Points (Blowout)" },
  { id: "c1", lines: ["Player", "Ejected", ""], name: "Player Ejected" },
  { id: "c2", lines: ["QB Throws for", "400+", "Yards"], name: "QB Throws for 400+ Yards" },
  { id: "c3", lines: ["Punt", "Blocked", ""], name: "Punt Blocked" },
  { id: "c4", lines: ["Successful", "Onside", "Kick"], name: "Successful Onside Kick" },
  { id: "c5", lines: ["Single Team", "Scores", "≤7 Points"], name: "Single Team Scores ≤7 Points" },
  { id: "c6", lines: ["Player Scores", "3+", "Touchdowns"], name: "Player Scores 3+ Touchdowns" },
  { id: "c7", lines: ["Player Records", "2+", "Sacks"], name: "Player Records 2+ Sacks" },
  { id: "c8", lines: ["Team Has", "3-Straight", "TD Drives"], name: "Team Has 3-Straight Touchdown Drives" },
  { id: "c9", lines: ["Record", "Tying/Breaking", "Field Goal"], name: "Record Tying/Breaking Field Goal" },
  { id: "c10", lines: ["1 Player with", "2+", "Takeaways"], name: "1 Player with 2+ Takeaways" },
  { id: "c11", lines: ["Field Goal", "Blocked", ""], name: "Field Goal Blocked" },
  { id: "c12", lines: ["Hail Mary", "Touchdown", ""], name: "Hail Mary Touchdown" },
  { id: "c13", lines: ["Winning Team", "Scores", "<17 Points"], name: "Winning Team Scores <17 Points" },
  { id: "c14", lines: ["Team Has", "4+", "Turnovers"], name: "Team Has 4+ Turnovers" },
  { id: "c15", lines: ["Team Records", "6+", "Sacks"], name: "Team Records 6+ Sacks" },
  { id: "c16", lines: ["Team Has", "125+ Penalty", "Yards"], name: "Team Has 125+ Penalty Yards" },
];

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

/** Same card every time for a player. Adding someone else does not reshuffle it. */
export function dealCard(leagueId: string, playerId: string): BingoSquare[] {
  const deck = [...BINGO_SQUARES];
  let state = hashString(`${leagueId}:${playerId}:bingo`);
  for (let i = deck.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    const swap = deck[i];
    deck[i] = deck[j];
    deck[j] = swap;
  }
  return deck.slice(0, 25);
}

export type BingoProgress = {
  twoAway: number;
  oneAway: number;
  bingo: number;
  need: string[];
};

export function bingoProgress(card: BingoSquare[], hits: Record<string, boolean>): BingoProgress {
  let twoAway = 0;
  let oneAway = 0;
  let bingo = 0;
  const need = new Set<string>();
  for (const line of LINES) {
    const missing = line.filter((index) => !hits[card[index].id]);
    if (missing.length === 0) bingo += 1;
    else if (missing.length === 1) {
      oneAway += 1;
      need.add(card[missing[0]].name);
    } else if (missing.length === 2) twoAway += 1;
  }
  return { twoAway, oneAway, bingo, need: [...need] };
}
