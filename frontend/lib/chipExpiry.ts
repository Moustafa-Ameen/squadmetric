import type { ChipExpiry } from "./types";

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function listNames(names: string[]): string {
  if (names.length < 2) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function chipExpiryTitle(expiry: ChipExpiry): string {
  const count = expiry.chips.length;
  return count === 1
    ? `${expiry.chips[0].name} expires after GW${expiry.last_gameweek}`
    : `${count} chips expire after GW${expiry.last_gameweek}`;
}

/** Plain facts about unused chips. It never says which chip to play. */
export function chipExpiryText(expiry: ChipExpiry, deadline: string | null): string {
  const names = listNames(expiry.chips.map((chip) => chip.name));
  const verb = expiry.chips.length === 1 ? "is" : "are";
  const until = `the GW${expiry.last_gameweek} deadline${deadline ? ` (${deadline})` : ""}`;
  const parts = [`${names} ${verb} lost if not played by ${until}.`];
  if (expiry.chips.length > 1) {
    parts.push(`Only one chip can be played each gameweek, and ${plural(expiry.gameweeks_left, "gameweek")} ${expiry.gameweeks_left === 1 ? "is" : "are"} left, counting this one.`);
  }
  if (expiry.minimum_lost > 0) {
    parts.push(`At least ${plural(expiry.minimum_lost, "chip")} can no longer be used.`);
  }
  return parts.join(" ");
}
