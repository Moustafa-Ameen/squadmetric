import assert from "node:assert/strict";
import test from "node:test";

import { withForecastStartChance } from "./startChance.ts";

test("the forecast's start chance replaces the season's share of minutes", () => {
  const players = [
    { element_id: 1, name: "Reserve keeper", start_likelihood: 0.89 },
    { element_id: 2, name: "No forecast", start_likelihood: 0.4 },
  ];
  const rows = withForecastStartChance(players, [{ element_id: 1, start_likelihood: 0 }]);

  assert.deepEqual(rows.map((row) => row.start_likelihood), [0, 0.4]);
  assert.equal(players[0].start_likelihood, 0.89);
});
