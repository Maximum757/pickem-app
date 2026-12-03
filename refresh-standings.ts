/**
 * One-time standings refresh
 *
 * recalculateSeasonStandings() only ever runs as a side effect of scoring
 * a game — the cached standings doc otherwise just sits there. Week 0's
 * points are now excluded from the calculation (see the fix in
 * firebase-utils.ts), but that fix doesn't retroactively touch the doc
 * that's already been written — it's still holding whatever totals were
 * last computed, which almost certainly include Week 0's test points.
 * This forces one fresh recalculation right now, rather than leaving
 * standings visibly wrong until the next real result happens to trigger it.
 *
 * Run:
 *   npm run refresh:standings
 */

import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import * as path from "path";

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

async function refreshStandings() {
  const leagueRef = db.collection("leagues").doc(LEAGUE_ID);
  const leagueSnap = await leagueRef.get();
  if (!leagueSnap.exists) {
    console.error("League not found.");
    process.exit(1);
  }
  const league = leagueSnap.data()!;
  const season = league.season;

  const playersSnap = await leagueRef.collection("players").get();
  const players = playersSnap.docs.map((d) => d.data());

  const blank = () => new Map<string, { totalPoints: number; totalCorrect: number; name: string }>();
  const regularStats = blank();
  const playoffStats = blank();
  let playoffPicks = 0;
  players.forEach((p: any) => {
    regularStats.set(p.id, { totalPoints: 0, totalCorrect: 0, name: p.name });
    playoffStats.set(p.id, { totalPoints: 0, totalCorrect: 0, name: p.name });
  });

  for (const player of players as any[]) {
    const picksSnap = await leagueRef.collection("picks").where("playerId", "==", player.id).get();
    picksSnap.docs.forEach((d) => {
      const pick = d.data();
      // Week 0 is the test slate. Weeks 19–22 are the playoff pool.
      if (pick.week === 0) return;
      const stats = (pick.week >= 19 ? playoffStats : regularStats).get(player.id);
      if (pick.week >= 19) playoffPicks += 1;
      if (stats && pick.pointsAwarded !== undefined) {
        stats.totalPoints += pick.pointsAwarded;
        if (pick.isCorrect) stats.totalCorrect += 1;
      }
    });
  }

  const rowsFor = (stats: Map<string, { totalPoints: number; totalCorrect: number; name: string }>) =>
    Array.from(stats.entries())
      .map(([playerId, row]) => ({
        rank: 0,
        playerId,
        playerName: row.name,
        totalPoints: row.totalPoints,
        totalCorrect: row.totalCorrect,
        highestWeek: null,
        secondHighestWeek: null,
      }))
      .sort((a, b) => b.totalPoints - a.totalPoints || b.totalCorrect - a.totalCorrect)
      .map((row, index) => ({ ...row, rank: index + 1 }));

  const standings = rowsFor(regularStats);
  const playoff = playoffPicks > 0 ? rowsFor(playoffStats) : [];

  await leagueRef.collection("standings").doc(String(season)).set({
    leagueId: LEAGUE_ID,
    season,
    standings,
    updatedAt: Timestamp.now(),
  });
  await leagueRef.collection("standings").doc(`${season}-playoffs`).set({
    leagueId: LEAGUE_ID,
    season,
    standings: playoff,
    updatedAt: Timestamp.now(),
  });

  console.log(`Standings refreshed for ${standings.length} players. Week 0 and playoffs stay off this table.`);
  standings.forEach((s) => console.log(`  ${s.rank}. ${s.playerName} — ${s.totalPoints} pts, ${s.totalCorrect} correct`));
}

refreshStandings().catch((err) => {
  console.error("Refresh failed:", err);
  process.exit(1);
});
