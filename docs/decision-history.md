# SquadMetric decision history

This is the consolidated record of the implementation phases and experiments that
preceded the current product. It replaces the old root-level `phase-*.md`, roadmap,
audit, and handoff files. Git history remains the source for commit-level detail.

## Current production contract

- Product: recommendation-only Fantasy Premier League decision support. It never
  signs in to FPL or executes transfers, captaincy, lineup, or chip actions.
- Active portfolio: `r2_validated` (`r2-consumer-portfolio-v1`). Ridge Regression
  serves transfers, captaincy, and lineup selection; Gradient Boosting serves chip
  valuation. `m8_control` is the all-Ridge rollback.
- Opening squad: `horizon_8_flexible_cold_start_safe`. It uses an identity-safe
  eight-Gameweek policy when prior seasons exist and a value baseline otherwise.
- In-season engine: deterministic beam search over legal transfer, lineup,
  captaincy, and bench states. The live route honors the requested three-, five-,
  or eight-Gameweek horizon and evaluates multi-transfer bundles against the
  manager's reconstructed free-transfer balance.
- Rules: season-versioned scoring, BPS, defensive contributions, transfers,
  selling prices, and chip inventories. Current 2026/27 rules use eight chips in
  two half-season sets, a GW19 reset, DC v1, and BPS v2.
- Data safety: historical decisions are point-in-time safe, except that
  `opponent_strength` is an end-of-season value unless a replay rebuilds it (see
  "Fair opponent ratings"); unavailable defensive contribution data remains missing;
  scoring eras are never blended.
- Evidence: recommendations can be frozen before a deadline and settled only after
  official FPL marks the Gameweek both finished and data-checked.
- Live rolling form: finalized current-season rows are joined by stable FPL element
  ID. Serving fails closed if an official finalized Gameweek is absent from the
  model bundle.
- Manager economics: free transfers and purchase/selling prices are reconstructed
  from public transfer history; incomplete price evidence suppresses advice.
- Chip policy: timed chip advice is on and labelled experimental, with
  `FPL_ENABLE_PROACTIVE_CHIP_RECOMMENDATIONS=false` as the off switch. Bench Boost
  waits for three doubled squad players, Triple Captain for a doubled captain, and
  Free Hit for three blanked squad players or four doubled teams, unless the chip
  would otherwise expire. Wildcard timing stays with the search.
- Captaincy: the captain alone is ranked by a Ridge model with recent playing-time
  inputs, summed across a Gameweek's fixtures. Lineups and transfers keep the
  baseline inputs, because the same inputs made lineup choices worse.
- Actionability: marginal transfers are shown as alternatives rather than calls;
  a plan must project two points more than doing nothing across its horizon, plus
  any hit cost.

## Accepted engineering and decision changes

### Rules, fixtures, chips, and legal state

- Added immutable fixture scenarios and hashes for three-, five-, and
  eight-Gameweek horizons, including blanks, doubles, postponements, and
  rescheduling uncertainty.
- Implemented season-specific Wildcard, Free Hit, Bench Boost, Triple Captain,
  and historical 2024/25 Assistant Manager rules. Assistant Manager is not exposed
  for the current season.
- Corrected Free Hit reversion and Wildcard permanence for squad, bank, free
  transfers, and player cost bases.
- Repaired chip save-value evaluation so a chip is compared with saving that exact
  slot for a later legal window. This also made squad-changing chip gains auditable.
- Promoted the deterministic beam planner as the shared legal engine after runtime,
  cache-key, horizon, counterfactual, and API-alignment repairs.

### Identity, opening squad, and availability

- Removed the invalid assumption that FPL element IDs identify the same player
  across seasons. Prior evidence is matched only through unambiguous identity-safe
  logic; unmatched players retain uncertainty.
- Promoted the cold-start-safe eight-Gameweek opener. Against its identity-safe
  control it recorded deltas of 0, +198, and +12 across 2023/24, 2024/25, and
  2025/26: +210 aggregate with no seasonal regression under that frozen simulator.
- Added conservative priors for new players and promoted teams, plus official
  availability caps for injuries, suspensions, and unavailable players.
- Added maximum-points, balanced, and safer-depth opening profiles. Balanced is the
  default; the other profiles remain optional review views.

### Scoring, autosubs, prices, and roles

- Corrected 2026/27 interpretation: defensive-contribution thresholds remain 10
  CBIT for defenders and 12 CBIRT for midfielders/forwards; the material change is
  reduced BPS overlap for CBI actions.
- Calibrated bench value from historical autosub activation instead of counting
  full bench points outside Bench Boost.
- Added transition-aware official penalty, direct-free-kick, and corner roles.
  Only the change from the prior official role is added, preventing double counting
  of historical goals, assists, xG, and xA.
- Corrected FPL economics by separating purchase, current, and selling prices.
  Price rises now realize half-profit in £0.1m steps; falls are realized fully.
  Wildcard and Free Hit budgets use selling value plus bank.

### Production routing and live operation

- Separated projections by consumer, then promoted Ridge for transfers and
  captaincy. Gradient Boosting chip valuation remains available only behind an
  explicit experimental flag. Added explicit metadata and an all-Ridge rollback.
- Built the complete planner response: transfers/roll, hits, chip slot, XI, ordered
  bench, captain, vice, immediate/horizon value, uncertainty, opportunity cost,
  provenance, and legal alternatives.
- Added live official-data overlays so ordinary price, availability, role, fixture,
  and player-pool movement does not unnecessarily block the website. Rules drift,
  team-count drift, corrupt artifacts, hash failures, and model-load failures still
  fail closed.
- Added immutable deadline evidence and idempotent post-Gameweek learning. Current
  season rows are appended only after official finalization and retain the original
  pre-deadline market snapshot.
- Added Supabase authentication and owner-isolated account tables protected by Row
  Level Security.

## Historical results and their limits

The identity-safe opening repair changed its frozen three-season total from 6,441
to 6,651. The later same-chip save-value repair changed its frozen scorecard from
2,321 / 2,194 / 2,136 to 2,321 / 2,360 / 2,249, or 6,930 total. Direct Free Hit
gains in that audit were +10, +3, +28, and +64 rather than zero.

Those totals are not a definitive current-code baseline. The selling-price repair
was applied after several tournaments and removed impossible purchasing power. In
simpler deterministic-transfer controls it reduced realistic totals by 55 points
in 2023/24 and 67 in 2024/25 while leaving no-transfer controls unchanged. A fresh
three-season production/control/no-chip replay on current code is required before
publishing a definitive performance claim.

Historical top-1% boundaries are evaluation references only. They never enter a
deadline decision and cannot guarantee a future rank.

## Live-planner season simulations

Deadline plans use an eight-Gameweek horizon, so eight-Gameweek presets are the ones
reported publicly. The public evidence leads with `live-planner-8gw-timed-chips` and
keeps `live-planner-8gw` beside it. On no-chip realistic scoring, against the official
average manager:

| Season | Average | One transfer a week | Live planner, 3 GW | Live planner, 8 GW |
|---|---:|---:|---:|---:|
| 2024/25 | 2,008 | 2,073 | 2,327 | 2,338 |
| 2025/26 | 1,895 | 1,999 | 2,115 | 2,113 |

Three and eight Gameweeks are effectively tied. Resampling the weekly differences
between the eight-Gameweek planner and the one-transfer simulator gives a 5-95% range
of +67 to +458 in 2024/25 and -27 to +256 in 2025/26, so the latter gain may be partly
luck. Both seasons also helped choose the model.

### Timed chips and captain inputs

With chips allowed, the planner used them in GW1-3 because holding one carried no
cost: its opportunity cost only looked beyond the available frames. The accepted fix
stops discounting chip gains and adds the fixture rules above. Those rules were chosen
on 2024/25 and 2025/26, then checked once on 2023/24.

| Season | No chips | Timed chips, captain and double-Gameweek changes | Directly from chips |
|---|---:|---:|---:|
| 2023/24 (check season, average 2,003) | 2,006 | 2,118 | +18 |
| 2024/25 | 2,338 | 2,463 | +129 |
| 2025/26 | 2,113 | 2,245 | +138 |

Those runs used official starts. Serving and later simulations treat 45+ minutes as a
start, because live rows do not record starts. Double Gameweeks in simulations are
known only for the current and next Gameweek, since the final historical schedule
contains changes nobody knew earlier.

### Fair opponent ratings

Historical `opponent_strength` is one value per team per season, and it correlates
0.93-0.97 with that season's final goal difference, so replays were seeing how each
team's season turned out. Earlier tables in this file carry that flaw.
`add_point_in_time_opponent_strength` rebuilds the rating from the prior season plus
results so far. Public evidence now comes from these runs:

| Season | Average | No chips (old ratings) | No chips (fair) | Timed chips (old ratings) | Timed chips (fair) | Timed chips + fixture scaling (fair) |
|---|---:|---:|---:|---:|---:|---:|
| 2023/24 | 2,003 | 2,006 | 2,142 | 2,118 | 2,146 | 2,148 |
| 2024/25 | 2,008 | 2,338 | 2,275 | 2,463 | 2,353 | 2,289 |
| 2025/26 | 1,895 | 2,113 | 2,051 | 2,245 | 2,369 | 2,305 |

- Forecasts barely changed: for regular starters the mean absolute difference between
  models fitted on old and fair ratings is 0.045 points, with 19 of 20 top players
  shared each week. Season totals still moved by 28-136 points, so differences of
  around 100 points in one season are largely path noise.
- Timed chips stay on. They finish ahead of no chips by 4, 78 and 318 points, but the
  2023/24 check season is a tie and 2024/25 is not clear (bootstrap 5-95%: -55 to 216).
  Only 2025/26, which has eight chips, is clear (139 to 515).
- Fixture scaling by position, venue and opponent band is rejected: +2, -64 and -64
  against timed chips. On old ratings it looked like +50, +128 and +2, so most of that
  apparent gain was hindsight.
- Live models still train on the old ratings. The effect above is small, so this is not
  urgent, but the accuracy, captain and top-10 evidence tables carry the same flaw.

### Chip weeks scored on one scale (December 2026)

The planner valued a chip week with the chip model and every other week with the
transfer model. The models rate the same squad differently, so a chip could win or lose
on that switch alone. The chip model now decides only what the chip adds. The same
replays with that one change:

| Season | No chips | Timed chips, before | Timed chips, after | Change | Gain over no chips (bootstrap 5-95%) |
|---|---:|---:|---:|---:|---:|
| 2023/24 | 2,142 | 2,146 | 2,191 | +45 | 49 (-63 to 162) |
| 2024/25 | 2,275 | 2,353 | 2,467 | +114 | 192 (69 to 317) |
| 2025/26 | 2,051 | 2,369 | 2,283 | -86 | 232 (83 to 386) |

- The change is kept because it is correct, not for its score: 73 points over three
  seasons is within path noise.
- 2025/26 no longer clears its top 1% cutoff (about 2,296-2,319), and one of its eight
  chips expired unused. Public evidence used the "after" column until the venue fix below.

### Opponent rated for the right venue (December 2026)

FPL names a team's ratings from the side of whoever faces it, so a player at home meets
the opponent's `strength_overall_home`. Training, the weekly refresh, live forecasts and
the point-in-time replays all used the other rating. FPL's own 2026/27 difficulty equals
the corrected rating in 380 of 380 fixtures for each side, against 228 before. In
completed seasons the corrected ratings also fit results better: the rating gap
correlates 0.53, 0.50 and 0.46 with goal difference, up from 0.47, 0.47 and 0.39.

Forecasts did not get measurably better. Walk-forward error (RMSE), fitted only on
earlier Gameweeks (boosting refitted every four), with a paired bootstrap over Gameweeks:

| Model | Test Gameweeks | Before | After | Change (5-95%) |
|---|---|---:|---:|---|
| Ridge | 2024/25 and 2025/26, fair ratings | 2.0121 | 2.0121 | 0.000 (-0.001 to 0.001) |
| Captain Ridge | same | 1.9896 | 1.9896 | 0.000 (-0.001 to 0.001) |
| Gradient boosting | same | 1.9993 | 1.9999 | +0.001 (-0.002 to 0.003) |
| Ridge | 2026/27 GW2-16, as served | 2.1234 | 2.1237 | 0.000 (-0.002 to 0.003) |

Replays, where unchanged code first reproduced the published 2,191 and 2,283 exactly:

| Season | Timed chips, before | Timed chips, after | Change (bootstrap 5-95%) | No chips, before | No chips, after | Gain over no chips (bootstrap 5-95%) |
|---|---:|---:|---:|---:|---:|---:|
| 2023/24 | 2,191 | 2,153 | -38 (-152 to 75) | 2,142 | 2,150 | 3 (-99 to 106) |
| 2024/25 | 2,467 | 2,510 | +43 (-42 to 124) | 2,275 | 2,393 | 117 (28 to 208) |
| 2025/26 | 2,283 | 2,212 | -71 (-192 to 45) | 2,051 | 2,009 | 203 (62 to 350) |

- The change is kept because it is correct. The rule was set before the replays ran:
  accuracy decides, and a replay loss counts only if it is clear of noise. The
  three-season total fell by 66 points (-254 to 114), which is not.
- Weaker evidence than before: timed chips now only tie with no chips in 2023/24, the
  season held back to check the chip rules, and 2025/26 is further below its cutoff.
  2024/25 is level with its approximate cutoff (2,504-2,508), well within noise.
- The accuracy, captain and top-10 tables were rebuilt. Ridge's adjusted error is 0.934
  (was 0.935) and its captains score 470 (was 468), but its raw error of 1.054 (was
  1.049) is now just behind the form average (1.051).
- Tables record which rule they follow. An old completed-season table converts itself
  when loaded, and training refuses to mix the two meanings.

## Team grade measured on one basis (December 2026)

The My Team grade compared a squad's full plan, including later transfers and chips,
with a best same-budget squad that was given neither. In 32 public squads every grade
was too high, by 18 projected points on average, and 29 letters were wrong.

- Both sides are now the best XI and captain in each of the next three Gameweeks, with
  no later transfers or chips. The grade after the plan uses the squad this week's
  advice leaves behind, less any hit. A Free Hit squad does not count, because it does
  not stay.
- The old letter boundaries only looked sensible because of the inflated totals. The
  grade is now the percentage behind the best squad found: A+ up to 2%, one step down
  for each further 2% to C- at 18%, then D to 22%, E to 28% and F.
- Boundaries were set on 90 public teams picked at random, graded for GW17-19:

| | Best tenth | Best quarter | Typical | Worst quarter | Worst tenth |
|---|---:|---:|---:|---:|---:|
| Percent behind | 3.5 | 5.2 | 9.7 | 14.5 | 22.2 |
| Grade | A | A- | B | C | E |

- The gap ranks teams almost the same way for GW19-21 and GW21-23 (correlation 0.98),
  and it is smaller for managers with a better overall rank: 5.1%, 9.7% and 17.4%
  behind for the top, middle and bottom third.
- The grade describes projected strength, not a percentile or a predicted rank.

## Consumer tournament ledger

The final consumer tournament changed one assignment at a time against the frozen
champion:

| Candidate | 2023/24 | 2024/25 | 2025/26 | Aggregate | Decision |
|---|---:|---:|---:|---:|---|
| Ridge chip model | +11 | +126 | -38 | +99 | Validated challenger; not promoted because it regressed in the latest eight-chip regime |
| Gradient transfer model | -113 | +176 | -156 | -93 | Rejected |
| Gradient lineup model | -1 | +12 | -26 | -15 | Rejected |
| Horizon-value hit policy | -103 | -222 | -41 | -366 | Rejected and confounded by narrower beam breadth |

## Production, provisional, and rejected boundaries

Accepted production behavior includes versioned rules, stable identities, current
availability/role priors, the eight-Gameweek cold-start-safe opener, correct FPL
economics, chip state and reversion, same-chip opportunity cost, `r2_validated`
routing, deterministic legal planning, set-piece transitions, recommendation-only
UI, account RLS, deadline evidence, and finalized-only learning.

Provisional or evidence-only behavior includes the Ridge chip challenger,
rank-relative review, maximum-points and safer-depth opening profiles, three- and
five-Gameweek openers, all-Ridge shadow comparison, and component/team/minutes-band
forecasts unless independently promoted.

Rejected behavior must remain unreachable from defaults:

- failed M2/M9 minutes variants;
- M5 narrow transfer lookahead;
- M7 component and M10 team-component production replacements;
- Gradient transfer and lineup routing;
- the confounded horizon-value hit policy;
- the cross-season element-ID opener;
- the retired Streamlit UI and standalone captaincy/lineup experiment runners;
- the Random Forest artifact;
- current-season Assistant Manager.

## Known limitations and next evidence gate

- `max_same_gameweek_transfers=1` means the older simulation presets do not
  meaningfully explore most deliberate two-transfer `-4` plans. The
  `live-planner-3gw` and `live-planner-8gw` presets use the live planner
  configuration instead, but not live availability news or set-piece updates.
  A future hit experiment must hold candidate breadth constant and change only the
  hit decision.
- Exact raw bootstrap hashes can move between sequential operational reports due to
  volatile official selection-rank and price-projection fields. Decision evidence
  remains tied to one frozen serving snapshot.
- Production deployment still requires a persistent FastAPI host, configured
  Next.js origin, TLS, monitoring, and end-to-end verification. The first public
  launch is deliberately guest-first, with user state stored in the browser.
- The next modeling intervention should follow real frozen deadline evidence and
  change one consumer or policy at a time. Do not begin another broad model
  tournament before the corrected-economics baseline and live evidence loop are
  trustworthy.
