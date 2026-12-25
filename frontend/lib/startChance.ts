import type { CaptainPick, Player } from "./types";

/** Use each forecast's own start chance, which includes the latest injury news. */
export function withForecastStartChance(players: Player[], forecasts: CaptainPick[]): Player[] {
  const chances = new Map(forecasts.map((row) => [row.element_id, row.start_likelihood]));
  return players.map((player) => ({
    ...player,
    start_likelihood: chances.get(player.element_id) ?? player.start_likelihood,
  }));
}
