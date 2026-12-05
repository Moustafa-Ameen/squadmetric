import assert from "node:assert/strict";
import test from "node:test";

import { chipPlayability } from "./chipAvailability.ts";

function slot(chipType, number, start, stop, status, usedGameweek = null) {
  const names = { "3xc": "Triple Captain", bboost: "Bench Boost", wildcard: "Wildcard", freehit: "Free Hit" };
  return {
    key: `${chipType}-${number}`,
    chip_type: chipType,
    name: `${names[chipType]} ${number}`,
    subtitle: "",
    number,
    start_event: start,
    stop_event: stop,
    status,
    used_gameweek: usedGameweek,
  };
}

test("an unused chip whose window covers the Gameweek is playable", () => {
  const chips = [slot("3xc", 1, 1, 19, "available"), slot("3xc", 2, 20, 38, "not_yet_available")];
  assert.deepEqual(chipPlayability("3xc", 16, chips), { state: "playable" });
  assert.deepEqual(chipPlayability("3xc", 24, chips), { state: "playable" });
});

test("a chip already used in its half is blocked, pointing to the next half", () => {
  const chips = [slot("3xc", 1, 1, 19, "used", 8), slot("3xc", 2, 20, 38, "not_yet_available")];
  const result = chipPlayability("3xc", 16, chips);
  assert.equal(result.state, "blocked");
  assert.match(result.reason, /already used Triple Captain 1 in GW8/);
  assert.match(result.reason, /Triple Captain 2 opens in GW20/);
});

test("a chip with every slot used says none are left", () => {
  const chips = [slot("bboost", 1, 1, 19, "used", 5), slot("bboost", 2, 20, 38, "used", 25)];
  const result = chipPlayability("bboost", 30, chips);
  assert.equal(result.state, "blocked");
  assert.match(result.reason, /no Bench Boost left this season/);
});

test("without chip data nothing is blocked", () => {
  assert.deepEqual(chipPlayability("wildcard", 17, []), { state: "unknown" });
  assert.deepEqual(chipPlayability("wildcard", 17, null), { state: "unknown" });
  assert.deepEqual(
    chipPlayability("wildcard", 17, [slot("3xc", 1, 1, 19, "used", 3)]),
    { state: "unknown" },
  );
});

test("a window with no Gameweek is playable while any slot remains", () => {
  assert.deepEqual(
    chipPlayability("freehit", null, [slot("freehit", 1, 1, 19, "used", 2), slot("freehit", 2, 20, 38, "not_yet_available")]),
    { state: "playable" },
  );
  assert.equal(chipPlayability("freehit", null, [slot("freehit", 1, 1, 38, "used", 2)]).state, "blocked");
});
