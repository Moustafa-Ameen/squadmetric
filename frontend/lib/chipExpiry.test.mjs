import assert from "node:assert/strict";
import test from "node:test";

import { chipExpiryText, chipExpiryTitle } from "./chipExpiry.ts";

const names = ["Wildcard 1", "Free Hit 1", "Bench Boost 1", "Triple Captain 1"];

function expiry(count, gameweeksLeft) {
  return {
    chips: names.slice(0, count).map((name) => ({ key: name, chip_type: "wildcard", name })),
    last_gameweek: 19,
    deadline: null,
    gameweeks_left: gameweeksLeft,
    minimum_lost: Math.max(0, count - gameweeksLeft),
  };
}

test("four chips with three gameweeks left says one can't be used", () => {
  assert.equal(chipExpiryTitle(expiry(4, 3)), "4 chips expire after GW19");
  assert.equal(
    chipExpiryText(expiry(4, 3), "1 Jan, 22:30"),
    "Wildcard 1, Free Hit 1, Bench Boost 1 and Triple Captain 1 are lost if not played by the GW19 deadline (1 Jan, 22:30). Only one chip can be played each gameweek, and 3 gameweeks are left, counting this one. At least 1 chip can no longer be used.",
  );
});

test("a single chip keeps the message short", () => {
  assert.equal(chipExpiryTitle(expiry(1, 2)), "Wildcard 1 expires after GW19");
  assert.equal(chipExpiryText(expiry(1, 2), null), "Wildcard 1 is lost if not played by the GW19 deadline.");
});

test("the last gameweek reads correctly", () => {
  assert.match(chipExpiryText(expiry(2, 1), null), /1 gameweek is left, counting this one\. At least 1 chip can no longer be used\.$/);
});
