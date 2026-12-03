import React, { useState } from "react";
import { useLeague } from "./LeagueContext";
import * as firebaseUtils from "./firebase-utils";
import { BINGO_CATEGORIES, FREE_SQUARE, bingoProgress, dealCard, type BingoSquare } from "./bingo";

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
        24 categories, three squares each. Every card gets one of the three, plus the free
        center. The three in a category hit in about the same number of the last 11
        postseasons, so the draw does not hand anyone an easier square. A square marks for
        the whole league once it happens.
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
            {card.map((square, index) => (
              <Card
                key={`${square.id}-${index}`}
                square={square}
                hit={square.id === FREE_SQUARE.id || !!hits[square.id]}
              />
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
          <div className="px-3 py-2">
            {BINGO_CATEGORIES.map((category, index) => {
              const low = Math.min(...category.choices.map((square) => square.seasons));
              const high = Math.max(...category.choices.map((square) => square.seasons));
              const rate = low === high ? `${low} of 11` : `${low}–${high} of 11`;
              return (
                <div key={category.id} className={index === 0 ? "" : "border-t mt-2 pt-2"}>
                  <div className="text-xs text-gray-500 mb-1">
                    Category {index + 1} · {rate} postseasons
                  </div>
                  {category.choices.map((square) => (
                    <label key={square.id} className="flex items-start gap-2 text-sm py-1">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={!!hits[square.id]}
                        disabled={saving === square.id}
                        onChange={() => toggle(square)}
                      />
                      <span>
                        {square.name}
                        <span className="text-gray-400"> · {square.seasons}/11</span>
                      </span>
                    </label>
                  ))}
                </div>
              );
            })}
          </div>
          {saveError && <p className="px-3 pb-2 text-sm text-red-600">{saveError}</p>}
        </div>
      )}
    </div>
  );
}
