import type { ChipStatusRow } from "./types";

const CHIP_LABELS: Record<string, string> = {
  wildcard: "Wildcard",
  freehit: "Free Hit",
  bboost: "Bench Boost",
  "3xc": "Triple Captain",
};

export type ChipPlayability =
  | { state: "unknown" }
  | { state: "playable" }
  | { state: "blocked"; reason: string };

function usable(chip: ChipStatusRow): boolean {
  return chip.status === "available" || chip.status === "not_yet_available";
}

/**
 * Whether the manager can still play a chip type in a given Gameweek.
 *
 * League-wide chip opportunities are the same for everyone, so a window is only
 * useful if one of the manager's own chip slots of that type covers it and has
 * not been used. Without chip data the answer is "unknown" and nothing is hidden.
 */
export function chipPlayability(
  chipType: string,
  gameweek: number | null | undefined,
  chips: ChipStatusRow[] | null | undefined,
): ChipPlayability {
  const slots = (chips ?? []).filter((chip) => chip.chip_type === chipType);
  if (!slots.length) return { state: "unknown" };

  const label = CHIP_LABELS[chipType] ?? "chip";
  if (gameweek == null) {
    return slots.some(usable)
      ? { state: "playable" }
      : { state: "blocked", reason: `You have no ${label} left this season.` };
  }

  const covering = slots.filter(
    (chip) => chip.start_event <= gameweek && gameweek <= chip.stop_event,
  );
  if (covering.some(usable)) return { state: "playable" };

  const parts: string[] = [];
  const used = covering.find((chip) => chip.status === "used");
  if (used) {
    parts.push(
      used.used_gameweek
        ? `You already used ${used.name} in GW${used.used_gameweek}.`
        : `You already used ${used.name}.`,
    );
  } else {
    parts.push(`None of your ${label} chips can be played in GW${gameweek}.`);
  }

  const next = slots
    .filter((chip) => usable(chip) && chip.stop_event >= gameweek)
    .sort((a, b) => a.start_event - b.start_event)[0];
  if (next) {
    parts.push(
      next.start_event > gameweek
        ? `${next.name} opens in GW${next.start_event}.`
        : `${next.name} can be played GW${next.start_event}–GW${next.stop_event}.`,
    );
  } else {
    parts.push(`You have no ${label} left this season.`);
  }
  return { state: "blocked", reason: parts.join(" ") };
}
