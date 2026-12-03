import React, { useState } from "react";
import { useLeague } from "./LeagueContext";
import * as firebaseUtils from "./firebase-utils";
import { BINGO_SQUARES, bingoProgress, dealCard, type BingoSquare } from "./bingo";

function Card({
  square,
  hit,
}: {
  square: BingoSquare;
  hit: boolean;
}) {
  return (
    <div
      className={`border border-black flex flex-col items-center justify-center text-center leading-tight px-1 ${
        hit ? "bg-green-200" : "bg-white"
      }`}
      style={{ minHeight: 72 }}
    >
      {square.lines.map((line, index) => (
        <div key={index} className={`text-[10px] font-semibold ${line ? "" : "invisible"}`}>
          {line || "."}
        </div>
      ))}
    </div>
  );
}

export function BingoScreen() {
  const { leagueId, league, playerId, players, isCommissioner } = useLeague();
  const [hits, setHits] = useState<Record<string, boolean>>(league?.bingoHits || {});
  React.useEffect(() => {
    setHits(league?.bingoHits || {});
  }, [league?.bingoHits]);
  const roster = players.filter((player) => !player.removedFromLeague);
  const [viewId, setViewId] = useState(playerId || "");
  const [saving, setSaving] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const shownId = roster.some((player) => player.id === viewId) ? viewId : playerId || roster[0]?.id || "";
  const shown = roster.find((player) => player.id === shownId);
  const card = leagueId && shownId ? dealCard(leagueId, shownId) : [];
  const progress = bingoProgress(card, hits);

  const rows = roster
    .map((player) => ({
      player,
      progress: bingoProgress(leagueId ? dealCard(leagueId, player.id) : [], hits),
    }))
    .sort(
      (a, b) =>
        b.progress.bingo - a.progress.bingo ||
        b.progress.oneAway - a.progress.oneAway ||
        a.player.name.localeCompare(b.player.name)
    );

  const toggle = async (square: BingoSquare) => {
    if (!leagueId || !isCommissioner) return;
    setSaving(square.id);
    setSaveError(null);
    try {
      const next = !hits[square.id];
      await firebaseUtils.setBingoHit(leagueId, square.id, next);
      setHits((prev) => ({ ...prev, [square.id]: next }));
    } catch (err) {
      setSaveError(`Could not save that square: ${err}`);
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="p-4">
      <h2 className="text-2xl font-bold mb-1">Bingo</h2>
      <p className="text-sm text-gray-600 mb-3 max-w-2xl">
        Same 48 squares as the old sheet. Each player has their own 5×5. A square marks for
        everyone once it happens. Two Away, One Away, and BINGO count lines.
      </p>

      <div className="overflow-x-auto mb-4 max-w-2xl">
        <table className="text-sm border-collapse">
          <thead>
            <tr className="text-xs text-gray-500 border-b">
              <th className="text-left py-1 pr-3">Player</th>
              <th className="text-right px-2">Two Away</th>
              <th className="text-right px-2">One Away</th>
              <th className="text-right px-2">BINGO</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ player, progress: row }) => (
              <tr key={player.id} className="border-t">
                <td className="py-1 pr-3">
                  <button
                    type="button"
                    onClick={() => setViewId(player.id)}
                    className={`text-left ${player.id === shownId ? "font-bold" : "hover:underline"}`}
                  >
                    {player.name.trim()}
                  </button>
                </td>
                <td className="text-right px-2">{row.twoAway}</td>
                <td className="text-right px-2">{row.oneAway}</td>
                <td className="text-right px-2 font-semibold">{row.bingo}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {shown && (
        <div className="max-w-md mb-6">
          <div className="border border-black bg-black text-white text-center font-bold py-1">
            {shown.name.trim()}
          </div>
          <div className="grid grid-cols-5">
            {card.map((square) => (
              <Card key={square.id} square={square} hit={!!hits[square.id]} />
            ))}
          </div>
          <p className="text-xs text-gray-600 mt-2">
            {progress.bingo > 0
              ? `${progress.bingo} bingo${progress.bingo === 1 ? "" : "s"}.`
              : "No bingo yet."}{" "}
            {progress.need.length > 0 ? `Need for bingo: ${progress.need.join(", ")}.` : ""}
          </p>
        </div>
      )}

      {isCommissioner && (
        <div className="max-w-3xl border rounded bg-white">
          <div className="px-3 py-2 border-b text-sm font-bold">Mark what has happened</div>
          <div className="grid sm:grid-cols-2 gap-x-4 px-3 py-2">
            {BINGO_SQUARES.map((square) => (
              <label key={square.id} className="flex items-start gap-2 text-sm py-1">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={!!hits[square.id]}
                  disabled={saving === square.id}
                  onChange={() => toggle(square)}
                />
                <span>{square.name}</span>
              </label>
            ))}
          </div>
          {saveError && <p className="px-3 pb-2 text-sm text-red-600">{saveError}</p>}
        </div>
      )}
    </div>
  );
}
