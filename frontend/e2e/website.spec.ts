import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";

const seasonState = {
  fpl_api_season: "2026-27",
  fixture_source: "FPL Fantasy API",
  fixture_season: "2026-27",
  difficulty_source: "Official FPL FDR",
  current_gw: 1,
  next_gw: 1,
  season_state: "pre_season",
  recommendations_ready: true,
  decision_status: "ready",
  recommendation_mode: "current",
  decision_blockers: [],
  artifact_status: "ready",
  artifact_errors: [],
  artifact_manifest: { rules_version: "2026-27-test", data_cutoff: "2026-08-18T08:00:00Z" },
  live_data: { checked_at: "2026-08-18T08:01:00Z" },
  artifact_data: { age_hours: 0.1 },
  last_completed_gw: null,
  next_season_start: "2026-08-21T19:00:00Z",
  data_freshness: { fpl_api: "live", fixtures: "live" },
};

const positions = ["GKP", "GKP", "DEF", "DEF", "DEF", "DEF", "DEF", "MID", "MID", "MID", "MID", "MID", "FWD", "FWD", "FWD"];
const players = positions.map((position, index) => ({
  element_id: index + 1,
  name: `Player ${index + 1}`,
  web_name: `P${index + 1}`,
  team: `T${Math.floor(index / 3) + 1}`,
  team_id: Math.floor(index / 3) + 1,
  team_code: index + 100,
  position,
  price: 6,
  gw1_points: 3 + index / 10,
  horizon_points: 18 + index,
  start_likelihood: 0.9,
  availability_probability: 1,
  status: "a",
  prior_source: "test",
}));
const decisionPlayers = players.map((player) => ({
  element_id: player.element_id,
  name: player.name,
  web_name: player.web_name,
  team: player.team,
  team_code: player.team_code,
  position: player.position,
  price: player.price,
  expected_points: player.gw1_points,
  start_likelihood: player.start_likelihood,
  blank: false,
  double: false,
}));
const decisionStarters = [0, 2, 3, 4, 7, 8, 9, 10, 11, 12, 13].map((index) => decisionPlayers[index]);
const decisionBench = [5, 6, 14, 1].map((index) => decisionPlayers[index]);
const currentDecisionStarters = [0, 2, 3, 4, 5, 7, 8, 9, 10, 12, 13].map((index) => decisionPlayers[index]);
const currentDecisionBench = [11, 6, 14, 1].map((index) => decisionPlayers[index]);

let decisionChipAction = "save";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/**", async (route) => mockApi(route));
});

test("public landing page explains the product and leads with one clear action", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Make the smarter FPL decision. Every gameweek." })).toBeVisible();
  await expect(page.getByText("SquadMetric", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Rate my team" }).first()).toBeVisible();
  await expect(page.getByText("Primary recommendation", { exact: true })).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
});

test("privacy and terms are public, linked, and explicit about recommendation limits", async ({ page }) => {
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Privacy Policy" })).toBeVisible();
  await expect(page.getByText("We do not ask for or store your official Fantasy Premier League password.")).toBeVisible();
  await page.getByRole("link", { name: "Terms", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: "Terms of Use" })).toBeVisible();
  await expect(page.getByText("No score, rank, profit, availability, or top-1% finish is guaranteed.")).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
});

test("guided onboarding accepts an official FPL URL and stores verified setup", async ({ page }) => {
  await page.goto("/onboarding");
  await page.getByLabel("FPL Team ID or URL").fill("https://fantasy.premierleague.com/entry/1234567/history");
  await page.getByRole("button", { name: "Rate my team" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const stored = await page.evaluate(() => ({ teamId: localStorage.getItem("fpl_team_id"), preferences: localStorage.getItem("squadmetric_preferences"), guest: localStorage.getItem("squadmetric_guest_demo_v1") }));
  expect(stored.teamId).toBe("1234567");
  expect(JSON.parse(stored.preferences ?? "{}").riskStyle).toBe("balanced");
  expect(stored.guest).toBeNull();
});

test("guest onboarding opens a clearly labeled demo workspace", async ({ page }) => {
  await page.goto("/onboarding");
  await expect(page.getByText("Use a team screenshot")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Continue as guest" })).toBeVisible();
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText("Demo team", { exact: true })).toBeVisible();
  await expect(page.getByText("You’re exploring a demo team.", { exact: false })).toBeVisible();
  await expect(page.getByText("Dowell → Tavernier", { exact: true })).toBeVisible();
  const stored = await page.evaluate(() => ({ teamId: localStorage.getItem("fpl_team_id"), guest: localStorage.getItem("squadmetric_guest_demo_v1") }));
  expect(stored.teamId).toBeNull();
  expect(stored.guest).toBe("true");
  await expectNoSeriousAccessibilityViolations(page);
});

test("guest demo shows a full plan even when prediction data is stale", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("squadmetric_guest_demo_v1", "true"));
  await page.route("**/api/fpl/season-state", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...seasonState, recommendations_ready: false, decision_status: "blocked", decision_blockers: [{ code: "finalized_gameweek_missing", message: "GW4 is finalized, but predictions use results only through GW3." }] }) }));
  await page.route("**/api/predictions/overview", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: { code: "recommendations_blocked" } }) }));

  await page.goto("/dashboard");
  await expect(page.getByText("You’re exploring a demo team.", { exact: false })).toBeVisible();
  await expect(page.getByText("Dowell → Tavernier", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recommendations are paused until the data bundle is refreshed." })).toHaveCount(0);

  await page.goto("/decisions");
  await expect(page.getByText("Demo plan:", { exact: false })).toBeVisible();
  await expect(page.getByText("recommendations paused", { exact: false })).toHaveCount(0);
  await expectNoSeriousAccessibilityViolations(page);
});

test("my team is readable, interactive, and offers a best-XI view", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.goto("/squad");
  await expect(page.getByRole("heading", { name: "My Team" })).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Your lineup" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Current XI" })).toHaveAttribute("aria-pressed", "true");
  const currentPitch = page.locator('section[aria-label="Latest published FPL XI"]');
  await expect(currentPitch.locator('[data-player-id="6"]')).toHaveAttribute("data-starter", "true");
  await expect(currentPitch.locator('[data-player-id="12"]')).toHaveAttribute("data-starter", "false");
  await expect(page.getByText("Substitutes")).toBeVisible();
  await page.getByRole("button", { name: "Open P1 details", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Player 1", exact: true })).toBeVisible();
  await expect(page.getByText("3 most recent completed gameweeks")).toBeVisible();
  const rangePicker = page.getByLabel("Chart gameweek range");
  await expect(rangePicker.getByRole("button", { name: "3", exact: true })).toBeVisible();
  await expect(rangePicker.getByRole("button", { name: "5", exact: true })).toHaveCount(0);
  await expect(rangePicker.getByRole("button", { name: "10", exact: true })).toHaveCount(0);
  await expect(page.getByText("GW38", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Next fixtures" })).toBeVisible();
  await expect(page.getByText("GW5", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Best XI", exact: true }).click();
  await expect(page.getByRole("button", { name: "Best XI" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Best GW1 lineup", { exact: true })).toBeVisible();
  const bestPitch = page.locator('section[aria-label="Best GW1 lineup"]');
  await expect(bestPitch.locator('[data-player-id="6"]')).toHaveAttribute("data-starter", "false");
  await expect(bestPitch.locator('[data-player-id="12"]')).toHaveAttribute("data-starter", "true");
  await expectNoSeriousAccessibilityViolations(page);
});

test("my team offers useful routes when prediction data needs a refresh", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.route("**/api/fpl/season-state", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      ...seasonState,
      recommendations_ready: false,
      decision_status: "blocked",
      decision_blockers: [{ code: "finalized_gameweek_missing", message: "GW4 is finalized, but predictions use results only through GW3." }],
    }),
  }));

  await page.goto("/dashboard");

  await expect(page.getByRole("heading", { name: "My Team" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recommendations are paused until the data bundle is refreshed." })).toBeVisible();
  await expect(page.getByRole("link", { name: /Players Browse current official/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /This Week See the latest saved/ })).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
});

test("players page loads, searches clubs, switches view, and exposes player results", async ({ page }) => {
  await page.goto("/stats");
  await expect(page.getByRole("heading", { name: "Players" })).toBeVisible();
  await expect(page.getByText("Erling Haaland", { exact: true })).toBeVisible();
  await page.getByPlaceholder("Search player or club…").fill("Arsenal");
  await expect(page.getByText("Bukayo Saka", { exact: true })).toBeVisible();
  await expect(page.getByText("Erling Haaland", { exact: true })).not.toBeVisible();
  await page.getByRole("button", { name: "Cards" }).click();
  await expect(page.getByText("Bukayo Saka", { exact: true })).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
});

test("players page keeps the official catalog usable while model data refreshes", async ({ page }) => {
  await page.route("**/api/fpl/season-state", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...seasonState, recommendations_ready: false, decision_status: "blocked", decision_blockers: [{ code: "bootstrap_drift", message: "Official player data changed." }] }) }));
  await page.goto("/stats");
  await expect(page.getByRole("heading", { name: "Players" })).toBeVisible();
  await expect(page.getByText("Official players, clubs, positions and prices are still available below.", { exact: false })).toBeVisible();
  await expect(page.getByText("Erling Haaland", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cards" }).click();
  await expect(page.getByText("Refresh needed", { exact: true }).first()).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
});

test("legacy captain route converges on the weekly plan", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.route("**/api/fpl/season-state", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      ...seasonState,
      recommendations_ready: true,
      decision_status: "ready",
      decision_warnings: [
        "Official FPL now has 604 players; new player records are being onboarded directly.",
        "Latest official fixtures are being applied directly to this request.",
      ],
    }),
  }));

  await page.goto("/captain");

  await expect(page).toHaveURL(/\/decisions$/);
  await expect(page.getByRole("heading", { name: "This Week · GW1" })).toBeVisible();
  await expect(page.getByText("P13", { exact: true })).toBeVisible();
  await expect(page.getByText("Recommendations updating")).not.toBeVisible();
  await expect(page.getByText("Captaincy recommendations are not decision-ready")).not.toBeVisible();
});

test("a briefly trailing model keeps the plan visible and labels its data", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.route("**/api/fpl/season-state", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      ...seasonState,
      live_data: { ...seasonState.live_data, latest_finalized_gameweek: 8 },
      artifact_data: { ...seasonState.artifact_data, latest_finalized_gameweek: 7, missing_finalized_gameweeks: [8] },
    }),
  }));

  await page.goto("/decisions");

  await expect(page.getByRole("heading", { name: "This Week · GW1" })).toBeVisible();
  await expect(page.getByTestId("prediction-lag")).toHaveText(/Projections use results through GW7\. GW8 is added at the next data refresh/);
  await expect(page.getByText("recommendations paused", { exact: false })).toHaveCount(0);
  await expectNoSeriousAccessibilityViolations(page);
});

test("legacy planner route converges on the weekly plan", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.goto("/planner");
  await expect(page).toHaveURL(/\/decisions$/);
  await expect(page.getByRole("heading", { name: "This Week · GW1" })).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
});

test("personal plan explains package funding and accepts corrected manager state", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.goto("/decisions");

  await expect(page.getByRole("heading", { name: "This Week · GW1" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Transfer package" })).toBeVisible();
  await expect(page.getByText("P8 to Value releases £2.0m, helping fund P9 to Star.")).toBeVisible();
  await expect(page.getByText("Reconstructed from public FPL history.")).toBeVisible();
  await expect(page.getByText("First substitute", { exact: true })).toBeVisible();
  await expect(page.getByText("P6", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Correct this" }).click();
  await page.getByLabel("Money in bank (£m)").fill("2.5");
  await page.getByLabel("Free transfers").selectOption("3");
  await page.getByRole("button", { name: "Recalculate" }).click();
  await expect(page.getByRole("heading", { name: "This Week · GW1" })).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("squadmetric_manager_state_v1:1234567") ?? "null"));
  expect(saved).toEqual({ bank: 2.5, freeTransfers: 3, gameweek: 1 });
  await expectNoSeriousAccessibilityViolations(page);
});

test("performance evidence is readable and states its limits", async ({ page }) => {
  await page.goto("/proof");
  await expect(page.getByRole("heading", { name: "Performance evidence" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "150 to 502 points above the average FPL manager" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Full-season simulation results" }).getByText("+502")).toBeVisible();
  await expect(page.getByText("These are simulations, not real FPL teams", { exact: false })).toBeVisible();
  await expect(page.getByRole("region", { name: "Full-season simulation results" }).getByText("Not available")).toBeVisible();
  await expect(page.getByText("where they finished only 3 points ahead of playing without chips", { exact: false })).toBeVisible();
  await expect(page.getByText("The model is tested on matches it was not trained to predict.")).toBeVisible();
  await expect(page.getByText("Prediction accuracy rank").locator("..").getByText("#2 of 3")).toBeVisible();
  await expect(page.getByText("Captain strategy rank").locator("..").getByText("#1 of 2")).toBeVisible();
  await expect(page.getByText("Top-10 identification rank").locator("..").getByText("#2 of 3")).toBeVisible();
  await expect(page.getByRole("region", { name: "Prediction accuracy table" }).getByRole("row", { name: /Gradient boosting.*Best/ })).toBeVisible();
  await expect(page.getByText("the replay could see slightly ahead", { exact: false })).toBeVisible();
  await expect(page.getByText("What it does not prove")).toBeVisible();
  await expect(page.getByText("A guaranteed top-1% finish or a fixed season score.")).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
});

test("a slow plan explains that it is still being built", async ({ page }) => {
  await page.route("**/api/predictions/decision-center*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fallback();
  });
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.goto("/decisions");
  await expect(page.getByText("Building your plan", { exact: false })).toBeVisible();
  await expect(page.getByText("Building your plan", { exact: false })).toHaveCount(0);
});

test("a failed plan keeps the team linked and offers another try", async ({ page }) => {
  let failing = true;
  await page.route("**/api/predictions/decision-center*", (route) => failing
    ? route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Busy" }) })
    : route.fallback());
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));

  for (const path of ["/dashboard", "/decisions"]) {
    failing = true;
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "We couldn’t build your plan" })).toBeVisible();
    await expect(page.getByText("Connect a public Team ID", { exact: false })).toHaveCount(0);
    failing = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("heading", { name: "We couldn’t build your plan" })).toHaveCount(0);
    await expect(page.getByText("Free transfers", { exact: false }).or(page.getByText("In the bank")).first()).toBeVisible();
  }
});

test("my team gives no advice when the planner has none", async ({ page }) => {
  await page.route("**/api/predictions/decision-center*", (route) => mockApi(route, {
    status: "unavailable",
    message: "SquadMetric couldn't build a legal plan for this squad, so there is no advice this week.",
  }));
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.goto("/dashboard");

  await expect(page.getByRole("heading", { name: "No advice for this squad yet" })).toBeVisible();
  await expect(page.getByText("couldn't build a legal plan", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Keep the free transfer" })).toHaveCount(0);
});

test("after the deadline the site waits for the next gameweek instead of advising", async ({ page }) => {
  await page.route("**/api/predictions/decision-center*", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      team_id: 1234567,
      season_state: "in_season",
      gameweek: 17,
      status: "unavailable",
      rating: null,
      message: "The GW17 deadline has passed. Your next plan will be ready once FPL opens GW18.",
    }),
  }));
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));

  for (const path of ["/dashboard", "/decisions"]) {
    await page.goto(path);
    await expect(page.getByText("The GW17 deadline has passed.", { exact: false })).toBeVisible();
    await expect(page.getByText("Connect a public Team ID", { exact: false })).toHaveCount(0);
  }
});

test("saved FPL data is labelled while FPL is down", async ({ page }) => {
  await page.route("**/api/fpl/season-state", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      ...seasonState,
      data_freshness: { ...seasonState.data_freshness, fpl_saved_copy_since: "2026-12-26T09:00:00Z" },
    }),
  }));
  await page.goto("/stats");
  await expect(page.getByText("FPL’s data service isn’t responding", { exact: false })).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
});

test("the player drawer keeps keyboard focus and shows the forecast", async ({ page, isMobile }) => {
  test.skip(isMobile, "Phones open the card view, which was already a button");
  await page.goto("/stats");
  const name = page.getByRole("button", { name: "Erling Haaland", exact: true });
  await name.focus();
  await page.keyboard.press("Enter");

  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("heading", { name: "Erling Haaland" })).toBeVisible();
  await expect(drawer.getByRole("region", { name: "Player summary" })).toContainText("7.3");
  for (let press = 0; press < 8; press += 1) {
    await page.keyboard.press("Tab");
    expect(await drawer.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(name).toBeFocused();
});

test("disconnecting a team clears its saved plans but keeps the watchlist", async ({ page }) => {
  await page.goto("/settings");
  await page.evaluate(() => {
    localStorage.setItem("fpl_team_id", "1234567");
    localStorage.setItem("squadmetric_weekly_recommendations_v1", "[{}]");
    localStorage.setItem("squadmetric_decision_history_v1", "[{}]");
    localStorage.setItem("watchlist", '["Player 1"]');
  });
  await page.reload();
  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByRole("button", { name: "Disconnect" })).toHaveCount(0);

  const left = await page.evaluate(() => Object.keys(localStorage).sort());
  expect(left).toEqual(["watchlist"]);
  await expectNoSeriousAccessibilityViolations(page);
});

test("a chip call is labelled experimental and leaves the decision to the manager", async ({ page }) => {
  decisionChipAction = "3xc";
  try {
    await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
    await page.goto("/decisions");
    await expect(page.getByText("This plan uses your Triple Captain")).toBeVisible();
    await expect(page.getByText("Experimental", { exact: true })).toBeVisible();
    await expect(page.getByText("A chip can't be undone", { exact: false })).toBeVisible();
    await expect(page.getByRole("heading", { name: /and play Triple Captain/ })).toBeVisible();
    await expectNoSeriousAccessibilityViolations(page);
  } finally {
    decisionChipAction = "save";
  }
});

test("My Team names the chip instead of saying to keep the transfer", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  for (const [chip, headline] of [["wildcard", "Play your Wildcard"], ["freehit", "Play your Free Hit"]]) {
    decisionChipAction = chip;
    try {
      await page.goto("/dashboard");
      await expect(page.getByRole("heading", { name: headline })).toBeVisible();
      await expect(page.getByText("doesn’t change your squad’s grade")).toHaveCount(chip === "freehit" ? 1 : 0);
      await expect(page.getByRole("heading", { name: "Keep the free transfer" })).toHaveCount(0);
    } finally {
      decisionChipAction = "save";
    }
  }
});

test("a wildcard call replaces the transfer advice", async ({ page }) => {
  decisionChipAction = "wildcard";
  try {
    await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
    await page.goto("/decisions");
    await expect(page.getByRole("heading", { name: /Play your Wildcard/ })).toBeVisible();
    await expect(page.getByText("Wildcard replaces transfers")).toBeVisible();
  } finally {
    decisionChipAction = "save";
  }
});

test("decision dashboard prioritizes recommendations and progressively discloses evidence", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "My Team" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your squad is B+" })).toBeVisible();
  await expect(page.getByText("15.0 points (7.5%) behind the best same-budget squad found")).toBeVisible();
  await expect(page.getByText("Best improvement", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "View this week’s plan" })).toBeVisible();
  await expect(page.getByText(/Rating score/)).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: /navigation/i }).first()).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
});

test("decision dashboard stays useful while recommendations await a prediction refresh", async ({ page }) => {
  await page.route("**/api/fpl/season-state", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...seasonState, recommendations_ready: false, decision_status: "blocked", decision_blockers: [{ code: "bootstrap_drift", message: "Official player data changed." }] }) }));
  await page.route("**/api/predictions/overview", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: { code: "recommendations_blocked" } }) }));
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "My Team" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recommendations are paused until the data bundle is refreshed." })).toBeVisible();
  await expect(page.getByText("Your team and official FPL information remain available", { exact: false })).toBeVisible();
  await expect(page.getByText("Dashboard unavailable")).not.toBeVisible();
  await expect(page.locator('a[href="/stats"]').filter({ hasText: "Browse current official players and prices." })).toBeVisible();
  await expect(page.locator('a[href="/decisions"]').filter({ hasText: "See the latest saved weekly plan." })).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
});

test("legacy deadline route redirects and the app remains keyboard reachable", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.goto("/deadline");
  await expect(page).toHaveURL(/\/decisions$/);
  await expect(page.getByRole("heading", { name: "This Week · GW1" })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();

  const response = await page.request.get("/");
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  expect(response.headers()["x-frame-options"]).toBe("DENY");

  await expectNoSeriousAccessibilityViolations(page);
});

test("multi-draft workspace saves and compares a named legal draft", async ({ page }) => {
  await page.goto("/drafts");
  await expect(page.getByRole("heading", { name: "2026-27 Draft Workspace" })).toBeVisible();
  await page.getByLabel("Draft name").fill("GW1 contender");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name: /GW1 contender/ })).toBeVisible();
  await expect(page.getByText("Legal", { exact: true }).first()).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
});

test("draft workspace closes during the season without asking for a new squad", async ({ page }) => {
  let draftRequests = 0;
  page.on("request", (request) => {
    if (request.url().includes("/api/predictions/draft-workspace")) draftRequests += 1;
  });
  await page.route("**/api/fpl/season-state", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ ...seasonState, season_state: "in_season", current_gw: 16, next_gw: 17 }),
  }));
  await page.goto("/drafts");
  await expect(page.getByRole("heading", { name: "Drafting is closed for this season" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open This Week" })).toHaveAttribute("href", "/decisions");
  expect(draftRequests).toBe(0);
  await expectNoSeriousAccessibilityViolations(page);
});

test("drafts saved under the old storage key move to the new key", async ({ page }) => {
  const saved = JSON.stringify([{ id: "saved-before-rename" }]);
  await page.addInitScript((value) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "true");
    localStorage.setItem("fpl_intelligence_drafts_v1", value);
  }, saved);
  await page.goto("/drafts");
  await expect(page.getByRole("heading", { name: "2026-27 Draft Workspace" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("squadmetric_drafts_v1"))).toBe(saved);
  expect(await page.evaluate(() => localStorage.getItem("fpl_intelligence_drafts_v1"))).toBeNull();
});

test("results page handles preseason safely without an objective switch", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.goto("/review");
  await expect(page.getByRole("heading", { name: "Your Results", exact: true })).toBeVisible();
  await expect(page.getByText("Waiting for the first finalized gameweek")).toBeVisible();
  await expect(page.getByRole("button", { name: /Rank/ })).toHaveCount(0);
  await expectNoSeriousAccessibilityViolations(page);
});

test("navigation exposes one simple guest product structure", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.goto("/dashboard");
  const navigation = page.getByRole("navigation", { name: (page.viewportSize()?.width ?? 1280) < 1024 ? "Mobile navigation" : "Primary navigation" });
  await expect(navigation.getByRole("link", { name: "My Team", exact: true })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "This Week", exact: true })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "Players", exact: true })).toBeVisible();
  await expect(navigation.getByText("Transfer planner", { exact: true })).toHaveCount(0);
  await expect(navigation.getByText("Draft workspace", { exact: true })).toHaveCount(0);
  await navigation.getByText("More", { exact: true }).click();
  await expect(page.getByRole("link", { name: "Fixtures", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Chip guide", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Your results", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Settings", exact: true })).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
});

test("fixtures keep squad and team targets one click apart", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.goto("/fixtures");

  await expect(page.getByRole("heading", { name: "Your squad's upcoming fixtures" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Best teams to target" })).toHaveCount(0);

  await page.getByRole("button", { name: "Team targets" }).click();
  await expect(page.getByRole("heading", { name: "Best teams to target" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your squad's upcoming fixtures" })).toHaveCount(0);

  await page.getByRole("button", { name: "My squad" }).click();
  await expect(page.getByRole("heading", { name: "Your squad's upcoming fixtures" })).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
});

test("chip guide is readable and legacy decision routes have one destination", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.goto("/chips");
  await expect(page.getByRole("heading", { name: "Chip Guide" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your chips" })).toBeVisible();
  await expect(page.getByText("recommendations are not personalized", { exact: false })).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);

  await page.goto("/transfers");
  await expect(page).toHaveURL(/\/decisions$/);
  await page.goto("/compare");
  await expect(page).toHaveURL(/\/stats$/);
});

test("chip guide flags a suggested chip the manager has already used", async ({ page }) => {
  await page.route("**/api/fpl/team/*/chips", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      status: "ready",
      message: "Ready",
      chips: [
        { key: "3xc-1", chip_type: "3xc", name: "Triple Captain 1", subtitle: "first half", number: 1, start_event: 1, stop_event: 19, status: "used", used_gameweek: 1 },
        { key: "3xc-2", chip_type: "3xc", name: "Triple Captain 2", subtitle: "second half", number: 2, start_event: 20, stop_event: 38, status: "not_yet_available", available_from: 20 },
      ],
    }),
  }));
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.goto("/chips");
  await expect(page.getByText("Not available to you in GW4")).toBeVisible();
  await expect(page.getByText("You already used Triple Captain 1 in GW1. Triple Captain 2 opens in GW20.")).toBeVisible();
  await expect(page.getByText("Best visible window · GW4")).toHaveCount(0);
  await expectNoSeriousAccessibilityViolations(page);
});

const chipExpiry = {
  chips: [
    { key: "wildcard-1", chip_type: "wildcard", name: "Wildcard 1" },
    { key: "3xc-1", chip_type: "3xc", name: "Triple Captain 1" },
  ],
  last_gameweek: 19,
  deadline: "2027-01-01T18:30:00Z",
  gameweeks_left: 3,
  minimum_lost: 0,
};

test("the weekly plan warns about unused chips that are about to expire", async ({ page }) => {
  await page.route("**/api/predictions/decision-center*", (route) => mockApi(route, {
    chip_expiry: chipExpiry,
    alternatives: [{
      branch_id: "chip-option", chip: "bboost", transfers: [{ outgoing_id: 8, outgoing_name: "P8", incoming_id: 108, incoming_name: "Value" }],
      hit_cost: 0, expected_gameweek_points: 66, expected_horizon_points: 194, gain_vs_no_action: 9, reason: "Test.",
    }],
  }));
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.goto("/decisions");
  await expect(page.getByText("2 chips expire after GW19")).toBeVisible();
  await expect(page.getByText("SquadMetric doesn't suggest one for this gameweek. The current plan plays Bench Boost in GW2.", { exact: false })).toBeVisible();
  await page.getByText("Why this plan?").click();
  await expect(page.getByText("Play Bench Boost", { exact: true })).toBeVisible();
  await page.getByText("Other moves considered").click();
  await expect(page.getByText("Play Bench Boost, P8 → Value")).toBeVisible();
  await expect(page.getByRole("link", { name: "Compare chip windows" })).toHaveAttribute("href", "/chips");
  await expectNoSeriousAccessibilityViolations(page);
});

test("chip guide shows the best week for a chip that expires before the top window", async ({ page }) => {
  await page.route("**/api/chip-opportunities", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      status: "ready", target_gameweek: 17, horizon_end_gameweek: 24, message: "Ready",
      opportunities: [{
        chip_type: "3xc", chip: "Triple Captain", recommended_gameweek: 24, headline: "Consider GW24", summary: "Summary.",
        confidence: "high", why_now: [], why_wait: "Wait.", primary_candidate: { gameweek: 24, player: "P13" }, alternatives: [],
        before_expiry: { last_gameweek: 19, candidate: { gameweek: 18, player: "P12" } },
      }],
    }),
  }));
  await page.route("**/api/fpl/team/*/chips", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      status: "ready",
      message: "Ready",
      expiry: chipExpiry,
      chips: [
        { key: "3xc-1", chip_type: "3xc", name: "Triple Captain 1", subtitle: "first half", number: 1, start_event: 1, stop_event: 19, status: "available" },
        { key: "3xc-2", chip_type: "3xc", name: "Triple Captain 2", subtitle: "second half", number: 2, start_event: 20, stop_event: 38, status: "not_yet_available", available_from: 20 },
      ],
    }),
  }));
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.goto("/chips");
  await expect(page.getByText("2 chips expire after GW19")).toBeVisible();
  await expect(page.getByText("Your Triple Captain 1 expires at the GW19 deadline.")).toBeVisible();
  await expect(page.getByText("GW18 · P12", { exact: false })).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
});

test("header menus close when clicking elsewhere or pressing Escape", async ({ page, isMobile }) => {
  test.skip(isMobile, "The desktop header menus are hidden on phones.");
  await page.addInitScript(() => localStorage.setItem("fpl_team_id", "1234567"));
  await page.goto("/fixtures");
  const more = page.locator("details", { has: page.locator("summary", { hasText: "More" }) });
  await more.locator("summary").click();
  await expect(more).toHaveAttribute("open", "");
  await page.mouse.click(10, 400);
  await expect(more).not.toHaveAttribute("open", "");

  const profile = page.locator("details", { has: page.getByLabel("Profile menu") });
  await page.getByLabel("Profile menu").click();
  await expect(profile).toHaveAttribute("open", "");
  await page.keyboard.press("Escape");
  await expect(profile).not.toHaveAttribute("open", "");
});

async function expectNoSeriousAccessibilityViolations(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const serious = result.violations.filter(
    (violation) => violation.impact === "critical" || violation.impact === "serious",
  );
  expect(serious, serious.map((violation) => `${violation.id}: ${violation.help}`).join("\n")).toEqual([]);
}

async function mockApi(route: Route, decisionOverrides: Record<string, unknown> = {}) {
  const url = new URL(route.request().url());
  const json = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  if (url.pathname === "/api/health") return json({ status: "ok" });
  if (url.pathname === "/api/fpl/current-gw") return json({ current_gw: 1 });
  if (url.pathname === "/api/fpl/season-state") return json(seasonState);
  if (url.pathname === "/api/chip-opportunities") return json({ status: "ready", target_gameweek: 2, horizon_end_gameweek: 8, message: "Ready", model: "fixture-opportunity-v1", data_cutoff: "2026-08-18", personalized: false, automatic_chip_actions: false, opportunities: [{ chip_type: "3xc", chip: "Triple Captain", recommended_gameweek: 4, headline: "Consider Haaland in GW4", summary: "Strong attacking form meets a vulnerable defence.", confidence: "high", why_now: ["High projected involvement", "Opponent allows strong chances"], why_wait: "A double gameweek may offer a stronger ceiling.", primary_candidate: { gameweek: 4, player: "Haaland" }, alternatives: [] }] });
  if (url.pathname === "/api/fpl/team/1234567/chips" || url.pathname === "/api/fpl/chips") return json({ status: "ready", team_id: 1234567, message: "Ready", chips: [{ key: "wc1", chip_type: "wildcard", name: "Wildcard 1", subtitle: "first half", number: 1, start_event: 1, stop_event: 19, status: "available" }] });
  if (url.pathname === "/api/fpl/team/1234567") return json({ team_name: "Test XI", overall_rank: 1000, total_points: 0, bank_value: 0, current_gw_points: 0, squad_value: 100, free_transfers_available: 1 });
  if (url.pathname === "/api/fpl/team/1234567/squad") return json(players.map((player, index) => ({ ...player, expected_points: player.gw1_points, raw_xp: player.gw1_points, start_adjusted_xp: player.gw1_points, form: 4, current_price: player.price, is_captain: index === 12, is_vice_captain: index === 8 })));
  if (url.pathname === "/api/fpl/team/1234567/roster") return json(players.map((player, index) => ({ ...player, expected_points: null, raw_xp: 0, start_adjusted_xp: null, start_likelihood: null, form: 4, current_price: player.price, is_captain: index === 12, is_vice_captain: index === 8 })));
  if (url.pathname.match(/^\/api\/players\/.*\/history$/)) return json([
    { element_id: 1, gw: 1, price: 6.0, total_points: 2, minutes: 90, selected_by_percent: 5 },
    { element_id: 1, gw: 2, price: 6.0, total_points: 5, minutes: 90, selected_by_percent: 6 },
    { element_id: 1, gw: 3, price: 6.1, total_points: 7, minutes: 90, selected_by_percent: 7 },
    { element_id: 1, gw: 4, price: 6.1, total_points: 4, minutes: 90, selected_by_percent: 8 },
  ]);
  if (url.pathname === "/api/players") return json([
    { element_id: 1, name: "Player 1", web_name: "P1", team: "T1", team_code: 100, position: "GKP", price: 6, total_points: 18, ppg: 4.5, form: 4, start_likelihood: 0.9, value: 0.75, captain_rank_score: 4.5, transfer_rank_score: 4.1, selected_by_percent: 8 },
    { element_id: 101, name: "Erling Haaland", web_name: "Haaland", team: "Man City", team_code: 43, position: "FWD", price: 14, total_points: 0, ppg: 7.2, form: 6.8, start_likelihood: 0.97, value: 0.51, captain_rank_score: 8.4, transfer_rank_score: 7.8, selected_by_percent: 58 },
    { element_id: 102, name: "Bukayo Saka", web_name: "Saka", team: "Arsenal", team_code: 3, position: "MID", price: 10, total_points: 0, ppg: 6.5, form: 6.1, start_likelihood: 0.95, value: 0.65, captain_rank_score: 7.5, transfer_rank_score: 7.3, selected_by_percent: 42 },
  ]);
  if (url.pathname === "/api/player-catalog") return json([
    { element_id: 101, name: "Erling Haaland", web_name: "Haaland", team: "Man City", team_code: 43, position: "FWD", price: 14, total_points: 0, ppg: 7.2, form: 6.8, start_likelihood: 0.97, value: 0.51, captain_rank_score: 0, transfer_rank_score: 0, selected_by_percent: 58, metrics_available: false },
    { element_id: 102, name: "Bukayo Saka", web_name: "Saka", team: "Arsenal", team_code: 3, position: "MID", price: 10, total_points: 0, ppg: 6.5, form: 6.1, start_likelihood: 0.95, value: 0.65, captain_rank_score: 0, transfer_rank_score: 0, selected_by_percent: 42, metrics_available: false },
  ]);
  if (url.pathname === "/api/backtest/accuracy") return json([
    { model: "Gradient boosting", raw_MAE: 2.0, raw_RMSE: 3.1, raw_beats_naive_MAE: "yes", raw_beats_naive_RMSE: "yes", adjusted_MAE: 1.7, adjusted_RMSE: 2.8, adjusted_beats_naive_MAE: "yes", adjusted_beats_naive_RMSE: "yes" },
    { model: "SquadMetric", raw_MAE: 2.1, raw_RMSE: 3.2, raw_beats_naive_MAE: "yes", raw_beats_naive_RMSE: "yes", adjusted_MAE: 1.8, adjusted_RMSE: 2.9, adjusted_beats_naive_MAE: "yes", adjusted_beats_naive_RMSE: "yes" },
    { model: "Naive form", raw_MAE: 2.5, raw_RMSE: 3.6, raw_beats_naive_MAE: "no", raw_beats_naive_RMSE: "no", adjusted_MAE: 2.3, adjusted_RMSE: 3.3, adjusted_beats_naive_MAE: "no", adjusted_beats_naive_RMSE: "no" },
  ]);
  if (url.pathname === "/api/backtest/captaincy") return json([
    { strategy: "SquadMetric", total_captain_points: 510, avg_per_gameweek: 13.4 },
    { strategy: "Most popular player", total_captain_points: 472, avg_per_gameweek: 12.4 },
  ]);
  if (url.pathname === "/api/backtest/season-simulations") return json({ seasons: [
    { season: "2023-24", squadmetric_points: 2153, no_chip_points: 2150, average_manager_points: 2003, difference: 150, gameweeks_ahead: 21, gameweeks_level: 1, gameweeks_behind: 16, top_one_percent_cutoff: null },
    { season: "2024-25", squadmetric_points: 2510, no_chip_points: 2393, average_manager_points: 2008, difference: 502, gameweeks_ahead: 31, gameweeks_level: 1, gameweeks_behind: 6, top_one_percent_cutoff: { low: 2504, high: 2508 } },
    { season: "2025-26", squadmetric_points: 2212, no_chip_points: 2009, average_manager_points: 1895, difference: 317, gameweeks_ahead: 24, gameweeks_level: 5, gameweeks_behind: 9, top_one_percent_cutoff: { low: 2296, high: 2319 } },
  ] });
  if (url.pathname === "/api/backtest/top10") return json([
    { model: "Gradient boosting", precision_at_10: 0.18, recall_at_10: 0.18 },
    { model: "SquadMetric", precision_at_10: 0.16, recall_at_10: 0.16 },
    { model: "Naive form", precision_at_10: 0.1, recall_at_10: 0.1 },
  ]);
  if (url.pathname === "/api/predictions/initial-squad") return json({
    season: "2026-27", bootstrap_hash: "test", rules_version: "2026-27-test", data_cutoff: "2026-08-18T08:00:00Z", model: "production-test", portfolio_version: "portfolio-test", decision_engine_version: "decision-test", horizon: Number(url.searchParams.get("horizon") ?? 8), risk_profile: url.searchParams.get("risk_profile") ?? "balanced", budget: 100, cost: 90, bank: 10, formation: "3-5-2", captain_id: 13, vice_captain_id: 9, expected_gw1_points: 62.4, decision_alternatives: [{ profile: "maximum_points", selected: false, status: "ready", cost: 91, bank: 9, expected_gw1_points: 63, expected_horizon_points: 400, mean_squad_start_probability: 0.9, outfield_bench_start_probability: 0.8, low_reliability_players: [], captain_id: 13, vice_captain_id: 9, changes_from_balanced: 2 }, { profile: "balanced", selected: true, status: "ready", cost: 90, bank: 10, expected_gw1_points: 62.4, expected_horizon_points: 398, mean_squad_start_probability: 0.92, outfield_bench_start_probability: 0.9, low_reliability_players: [], captain_id: 13, vice_captain_id: 9, changes_from_balanced: 0 }, { profile: "safe", selected: false, status: "ready", cost: 89, bank: 11, expected_gw1_points: 61, expected_horizon_points: 395, mean_squad_start_probability: 0.95, outfield_bench_start_probability: 0.95, low_reliability_players: [], captain_id: 13, vice_captain_id: 9, changes_from_balanced: 3 }], decision_audit: { availability_clear: true, low_reliability_starters: [], low_reliability_bench: [], captain_start_probability: 0.97, vice_captain_start_probability: 0.95, vice_captain_fallback_points: 6, first_outfield_cover_id: 4, first_outfield_cover_points: 3, first_outfield_cover_start_probability: 0.9, requires_deadline_refresh: false, reason: "Ready" }, set_piece_summary: { model_version: "test", source_url: null, selected_primary_penalty_takers: [] }, deadline_finalization: null, robustness: null, squad: players.map((player, index) => ({ ...player, player_name: player.name, is_starter: ![1, 4, 10, 14].includes(index), bench_order: [1, 4, 10, 14].includes(index) ? [1, 4, 10, 14].indexOf(index) : null })), assumption: "Uses current official prices, fixtures and availability." });
  if (url.pathname === "/api/predictions/captaincy") return json([
    { element_id: 1, name: "Erling Haaland", web_name: "Haaland", team: "Man City", team_code: 43, position: "FWD", start_likelihood: 0.96, raw_xp: 7.6, expected_points: 7.3, start_adjusted_xp: 7.3, captain_expected_points: 14.6, captaincy_score: 7.3, reasoning: "Best blend of expected points and minutes security.", projection_contract_version: "test-v1" },
    { element_id: 2, name: "Bukayo Saka", web_name: "Saka", team: "Arsenal", team_code: 3, position: "MID", start_likelihood: 0.94, raw_xp: 6.8, expected_points: 6.4, start_adjusted_xp: 6.4, captain_expected_points: 12.8, captaincy_score: 6.4, projection_contract_version: "test-v1" },
  ]);
  if (url.pathname === "/api/predictions/overview") return json({
    player_count: 620,
    captains: [
      { element_id: 1, name: "Erling Haaland", web_name: "Haaland", team: "Man City", position: "FWD", start_likelihood: 0.96, raw_xp: 7.6, expected_points: 7.3, start_adjusted_xp: 7.3, captain_expected_points: 14.6, captaincy_score: 7.3, reasoning: "Best blend of expected points and minutes security.", projection_contract_version: "test-v1" },
      { element_id: 2, name: "Bukayo Saka", web_name: "Saka", team: "Arsenal", position: "MID", start_likelihood: 0.94, raw_xp: 6.8, expected_points: 6.4, start_adjusted_xp: 6.4, captain_expected_points: 12.8, captaincy_score: 6.4, projection_contract_version: "test-v1" },
    ],
    predictions: players.slice(0, 11).map((player, index) => ({ ...player, raw_xp: 5 + index / 10, expected_points: 5 + index / 10, start_adjusted_xp: 5 + index / 10, captain_expected_points: 10 + index / 5, captaincy_score: 5 + index / 10, projection_contract_version: "test-v1" })),
    transfers: [{ element_id: 3, name: "Cole Palmer", team: "Chelsea", position: "MID", price: 10.5, raw_xp: 6.2, expected_points: 6.1, start_adjusted_xp: 6.1, captain_expected_points: 12.2, captaincy_score: 6.1, start_likelihood: 0.93, transfer_rank_score: 8.2, selected_by_percent: 42, projection_contract_version: "test-v1" }],
    fixtures: [],
    gems: [{ element_id: 4, name: "Differential Pick", team: "Fulham", position: "MID", price: 6.5, selected_by_percent: 3.2 }],
    accuracy: [{ model: "SquadMetric best", raw_MAE: 1.1, raw_RMSE: 1.4, raw_beats_naive_MAE: "yes", raw_beats_naive_RMSE: "yes", adjusted_MAE: 0.98, adjusted_RMSE: 1.2, adjusted_beats_naive_MAE: "yes", adjusted_beats_naive_RMSE: "yes" }],
    projection_contract_version: "test-v1",
    data_cutoff: "2026-08-18T08:00:00Z",
  });
  if (url.pathname === "/api/predictions/decision-center") return json({
    status: "ready",
    message: "Complete personalized weekly decision from one legal planner state.",
    team_id: 1234567,
    season_state: "in_season",
    gameweek: 1,
    horizon: Number(url.searchParams.get("horizon") ?? 3),
    deadline: "2026-08-21T19:00:00Z",
    rating: {
      grade: "B+",
      score: 92.5,
      after_grade: "A-",
      after_score: 95,
      horizon: 3,
      projected_points: 185,
      recommended_projected_points: 190,
      benchmark_points: 200,
      gap_to_best: 15,
      budget: 100.5,
      provisional: false,
      summary: "A strong squad with one linked upgrade path.",
      factors: [{ label: "Three-gameweek strength", status: "strong", detail: "185 projected points over the next three gameweeks." }],
      method: "Compared with the strongest legal same-budget squad found.",
    },
    manager_state_confirmation: {
      bank_source: url.searchParams.has("bank_override") ? "user_override" : "public_history",
      free_transfers_source: url.searchParams.has("free_transfers_override") ? "user_override" : "public_history_inference",
      can_override: true,
    },
    state_before: {
      bank: Number(url.searchParams.get("bank_override") ?? 0.5),
      free_transfers: Number(url.searchParams.get("free_transfers_override") ?? 2),
      remaining_chips: [],
      used_chips: [],
    },
    current_lineup: {
      starting_xi: currentDecisionStarters,
      bench_order: currentDecisionBench,
      captain_id: 6,
      vice_captain_id: 8,
    },
    recommendation: {
      transfer_action: "make_2_transfers",
      transfers: [
        { outgoing_id: 8, outgoing_name: "P8", incoming_id: 108, incoming_name: "Value", projected_gain: -0.5, hit_cost: 0, outgoing_price: 8, incoming_price: 6, bank_effect: 2 },
        { outgoing_id: 9, outgoing_name: "P9", incoming_id: 109, incoming_name: "Star", projected_gain: 4, hit_cost: 0, outgoing_price: 6, incoming_price: 8, bank_effect: -2 },
      ],
      transfer_count: 2,
      hit_recommended: false,
      hit_cost: 0,
      bank_before: 0.5,
      bank_after: 0.5,
      free_transfers_after: 0,
      funds_released: 2,
      funds_spent: 2,
      funding_explanation: "P8 to Value releases £2.0m, helping fund P9 to Star.",
      future_plan: [{ gameweek: 2, chip: "bboost", transfers: [], transfer_count: 0, hit_cost: 0, expected_points: 61, net_expected_points: 61, bank_before: 0.5, bank_after: 0.5, free_transfers_before: 1, free_transfers_after: 2, funds_released: 0, funds_spent: 0 }],
      chip_action: decisionChipAction,
      chip_key: decisionChipAction === "save" ? "none" : `${decisionChipAction}:2`,
      starting_xi: decisionStarters,
      bench_order: decisionBench,
      captain_id: 13,
      vice_captain_id: 8,
      expected_gameweek_points: 62,
      expected_horizon_points: 190,
      gain_vs_no_action: 5,
      future_opportunity_cost: 0,
      uncertainty_penalty: 0.3,
      downside_range: { low: 61, high: 63, method: "test" },
      confidence: "high",
      confidence_basis: { search_score_margin: 2, uncertainty_penalty: 0.3 },
      reason: "Best linked package.",
    },
    no_action: { expected_gameweek_points: 60, expected_horizon_points: 185, starting_ids: decisionStarters.map((player) => player.element_id), captain_id: 13, vice_captain_id: 8, reason: "Roll." },
    alternatives: [],
    ...decisionOverrides,
  });
  if (url.pathname === "/api/fixtures") return json([]);
  if (url.pathname === "/api/fixtures/ticker") return json([
    { team: "T1", team_short: "T1", range: 3, fixtures: [
      { gw: 5, opponent: "T2", home: true, difficulty: 2 },
      { gw: 6, opponent: "T3", home: false, difficulty: 3 },
      { gw: 7, opponent: "T4", home: true, difficulty: 4 },
    ] },
  ]);
  if (url.pathname === "/api/operations/deadline-readiness") return json({
    ready: true,
    season: "2026-27",
    data_cutoff: "2026-08-18T08:00:00Z",
    data_age_hours: 0.1,
    maximum_age_hours: 24,
    stale: false,
    next_gameweek: 1,
    deadline: "2026-08-21T19:00:00Z",
    hours_to_deadline: 72,
    final_refresh_required: false,
    blockers: [],
    decision_lock_ready: false,
    checklist: [
      { key: "fresh_data", passed: true },
      { key: "official_deadline", passed: true },
      { key: "robustness_current", passed: true },
      { key: "set_piece_roles_current", passed: true },
      { key: "shadow_captured", passed: true },
      { key: "final_team_news", passed: false },
    ],
    latest_shadow: { captured_at: "2026-08-18T08:00:00Z", decision_hash: "abcdef1234567890", expected_gw1_points: 60.2, current: true },
    p11: { status: "monitoring", data_ready: true, lock_ready: false, final_news_reviewed: false },
    p12: { model_version: "p12", source_url: "https://example.com", category_coverage: {}, primary_penalty_takers: 20 },
  });
  if (url.pathname === "/api/predictions/draft-workspace") return json({
    season: "2026-27",
    bootstrap_hash: "bootstrap-current",
    fixtures_hash: "fixtures-current",
    rules_version: "2026-27-test",
    data_cutoff: "2026-08-18T08:00:00Z",
    model: "production-test",
    horizon: 8,
    risk_profile: "balanced",
    constraints: { budget: 100, squad_size: 15, starting_xi_size: 11, max_players_per_team: 3, position_counts: { GKP: 2, DEF: 5, MID: 5, FWD: 3 } },
    optimized: { squad: players },
    player_pool: players,
  });
  if (url.pathname === "/api/review/post-gameweek") return json({
    schema_version: "post-gameweek-review-v1",
    team_id: 1234567,
    season: "2026-27",
    official_finalized_gameweeks: [],
    reviewed_gameweeks: 0,
    total_managers: 10_000_000,
    summary: { net_points: 0, hit_cost: 0, points_on_bench: 0, decision_evidence_gameweeks: 0, decision_regret: 0, latest_overall_rank: null },
    rank_mode: { available: false, validated_for_recommendations: false, default_mode: "points", reason: "Rank mode is an optional review lens." },
    gameweeks: [],
    automatic_fpl_actions: false,
  });
  return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "not mocked" }) });
}
