"use client";

import { CheckCircle2, FlaskConical, ShieldAlert, Target, TrendingUp } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/LoadingState";
import { SectionHeader } from "@/components/SectionHeader";
import { getAccuracy, getCaptaincyBacktest, getSeasonSimulations, getTop10Metrics } from "@/lib/api";
import { points } from "@/lib/format";
import type { AccuracyResult, BacktestResult, SeasonSimulation, Top10Metric } from "@/lib/types";

export default function ProofPage() {
  const [accuracy, setAccuracy] = useState<AccuracyResult[]>([]);
  const [captaincy, setCaptaincy] = useState<BacktestResult[]>([]);
  const [top10, setTop10] = useState<Top10Metric[]>([]);
  const [simulations, setSimulations] = useState<SeasonSimulation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    getSeasonSimulations().then((response) => setSimulations(response.seasons)).catch(() => setSimulations([]));
    Promise.all([getAccuracy(), getCaptaincyBacktest(), getTop10Metrics()])
      .then(([accuracyRows, captaincyRows, top10Rows]) => {
        setAccuracy(accuracyRows.map(renameProjectionModel));
        setCaptaincy(captaincyRows.map(renameCaptainStrategy));
        setTop10(top10Rows.map(renameTop10Model));
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, []);

  const sortedCaptaincy = useMemo(() => [...captaincy].sort((a, b) => b.total_captain_points - a.total_captain_points), [captaincy]);
  const sortedTop10 = useMemo(() => [...top10].sort((a, b) => b.precision_at_10 - a.precision_at_10), [top10]);
  if (loading) return <TableSkeleton />;
  if (error) return <ErrorState />;
  if (!accuracy.length) return <EmptyState />;

  const sortedAccuracy = [...accuracy].sort((a, b) => a.adjusted_MAE - b.adjusted_MAE);
  const modelAccuracy = sortedAccuracy.find((row) => row.model === "SquadMetric");
  const accuracyRank = modelAccuracy ? sortedAccuracy.findIndex((row) => row.model === "SquadMetric") + 1 : null;
  const modelCaptain = sortedCaptaincy.find((row) => row.strategy === "SquadMetric");
  const captainRank = modelCaptain ? sortedCaptaincy.findIndex((row) => row.strategy === "SquadMetric") + 1 : null;
  const modelTop10 = sortedTop10.find((row) => row.model === "SquadMetric");
  const top10Rank = modelTop10 ? sortedTop10.findIndex((row) => row.model === "SquadMetric") + 1 : null;

  return (
    <div className="space-y-7">
      <SectionHeader title="Performance evidence" subtitle="A readable view of what has been tested, where the model helps, and what the results do not guarantee." />

      {simulations.length ? <SeasonSimulations rows={simulations} /> : null}

      <section className="overflow-hidden rounded-3xl border border-violet-200 bg-[linear-gradient(135deg,#ffffff_0%,#f3f0ff_65%,#ecfdf5_100%)] p-6 shadow-[0_18px_55px_rgba(76,29,149,0.09)] sm:p-8">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-600 text-white"><FlaskConical className="h-6 w-6" /></div>
        <h2 className="mt-5 max-w-3xl text-2xl font-black tracking-[-0.035em] text-slate-950 sm:text-3xl">The model is tested on matches it was not trained to predict.</h2>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">These results are historical holdout tests. They help us reject weak ideas and compare decision methods honestly. They are evidence of an edge—not a promise of rank or points.</p>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">In the tables below, SquadMetric is Ridge regression, the model behind live transfer and captain advice. Gradient boosting predicts points slightly better overall, and the live site uses it only to time chips.</p>
      </section>

      <div className="grid gap-3 md:grid-cols-3">
        <EvidenceCard icon={Target} label="Prediction accuracy rank" value={accuracyRank ? `#${accuracyRank} of ${sortedAccuracy.length}` : "Not available"} detail={modelAccuracy ? `${points(modelAccuracy.adjusted_MAE)} points MAE · SquadMetric` : "No model row returned"} />
        <EvidenceCard icon={TrendingUp} label="Captain strategy rank" value={captainRank ? `#${captainRank} of ${sortedCaptaincy.length}` : "Not available"} detail={modelCaptain ? `${points(modelCaptain.total_captain_points, 0)} historical captain points` : "No model row returned"} />
        <EvidenceCard icon={CheckCircle2} label="Top-10 identification rank" value={top10Rank ? `#${top10Rank} of ${sortedTop10.length}` : "Not available"} detail={modelTop10 ? `${percent(modelTop10.precision_at_10)} precision and recall` : "No ranking result returned"} />
      </div>

      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-[0_10px_35px_rgba(15,23,42,0.06)] sm:p-6">
        <div className="mb-5"><h2 className="text-xl font-black text-slate-950">Prediction accuracy</h2><p className="mt-1 text-sm text-slate-600">Average error in FPL points. Lower is better.</p></div>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Prediction accuracy table">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead><tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500"><th className="pb-3">Model</th><th className="pb-3 text-right">Raw MAE</th><th className="pb-3 text-right">Start-adjusted MAE</th><th className="pb-3 text-right">Change</th><th className="pb-3 text-right">Adjusted RMSE</th></tr></thead>
            <tbody>{sortedAccuracy.map((row, index) => { const change = row.raw_MAE - row.adjusted_MAE; return <tr key={row.model} className={row.model === "SquadMetric" ? "border-b border-emerald-200 bg-emerald-50" : "border-b border-slate-100"}><td className="py-3.5 font-bold text-slate-950">{row.model}{index === 0 ? <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold uppercase text-emerald-700">Best</span> : null}</td><td className="py-3.5 text-right font-semibold text-slate-700">{points(row.raw_MAE)}</td><td className="py-3.5 text-right font-extrabold text-slate-950">{points(row.adjusted_MAE)}</td><td className={`py-3.5 text-right font-bold ${change > 0 ? "text-emerald-700" : "text-rose-700"}`}>{change > 0 ? "−" : "+"}{points(Math.abs(change))}</td><td className="py-3.5 text-right font-semibold text-slate-700">{points(row.adjusted_RMSE)}</td></tr>; })}</tbody>
          </table>
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-[0_10px_35px_rgba(15,23,42,0.06)] sm:p-6">
        <div className="mb-5"><h2 className="text-xl font-black text-slate-950">Captaincy backtest</h2><p className="mt-1 text-sm text-slate-600">Captain points from each weekly selection rule across 2025/26, choosing from every player in the game.</p></div>
        <div className="h-[330px] w-full"><ResponsiveContainer width="100%" height="100%"><BarChart data={sortedCaptaincy} layout="vertical" margin={{ top: 4, right: 40, left: 20, bottom: 4 }}><XAxis type="number" hide /><YAxis dataKey="strategy" type="category" width={165} tick={{ fontSize: 11, fill: "#475569" }} axisLine={false} tickLine={false} /><Tooltip cursor={{ fill: "#f8fafc" }} contentStyle={{ background: "white", border: "1px solid #dce3ec", borderRadius: 12, color: "#0f172a" }} formatter={(value) => [`${points(Number(value), 0)} pts`, "Captain points"]} /><Bar dataKey="total_captain_points" radius={[0, 7, 7, 0]}>{sortedCaptaincy.map((row) => <Cell key={row.strategy} fill={row.strategy === "SquadMetric" ? "#6d3eea" : "#cbd5e1"} />)}</Bar></BarChart></ResponsiveContainer></div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-[0_10px_35px_rgba(15,23,42,0.06)] sm:p-6">
        <div className="mb-5"><h2 className="text-xl font-black text-slate-950">Finding the week&apos;s top players</h2><p className="mt-1 text-sm text-slate-600">Precision asks how many recommended top-10 players truly finished there; recall asks how much of the actual top 10 was found.</p></div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{sortedTop10.map((row, index) => <div key={row.model} className={`rounded-2xl border p-4 ${row.model === "SquadMetric" ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-slate-50"}`}><div className="flex items-center justify-between gap-2"><div className="font-extrabold text-slate-950">{row.model}</div>{index === 0 ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold uppercase text-emerald-700">Best</span> : null}</div><div className="mt-4 grid grid-cols-2 gap-3"><MiniMetric label="Precision" value={percent(row.precision_at_10)} /><MiniMetric label="Recall" value={percent(row.recall_at_10)} /></div></div>)}</div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <EvidenceNote good title="What this evidence supports" items={["The evaluation can compare models on unseen historical gameweeks.", "Minutes-aware projections can be measured against raw projections.", "Captain and player-ranking methods can be compared with simple baselines."]} />
        <EvidenceNote title="What it does not prove" items={["A guaranteed top-1% finish or a fixed season score.", "That every recommended transfer will work in a high-variance game.", "That a lower prediction error automatically creates a better FPL strategy.", "The accuracy, captain and top-player tables cover 2025/26 only and still use end-of-season opponent ratings, which may flatter them slightly.", "Those tables tested an earlier version of the models. The live site adds more playing-time data, so its accuracy can differ.", "The captain table chose from every player in the game each week, not from one squad."]} />
      </div>
    </div>
  );
}

function SeasonSimulations({ rows }: { rows: SeasonSimulation[] }) {
  const seasons = [...rows].sort((a, b) => b.season.localeCompare(a.season));
  const diffs = [...rows].sort((a, b) => a.difference - b.difference).map((row) => row.difference);
  const range = diffs[0] === diffs[diffs.length - 1] ? `${diffs[0]}` : `${diffs[0]} to ${diffs[diffs.length - 1]}`;
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-[0_10px_35px_rgba(15,23,42,0.06)] sm:p-6">
      <div className="text-xs font-black uppercase tracking-[0.14em] text-violet-700">Full-season simulations</div>
      <h2 className="mt-2 text-2xl font-black tracking-[-0.035em] text-slate-950 sm:text-3xl">{range} points above the average FPL manager</h2>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">Simulated replays of {rows.length === 1 ? "a past season" : `${rows.length} past seasons`} using the live planner with timed chips, compared with the official average score.</p>
      <div className="mt-5 overflow-x-auto" tabIndex={0} role="region" aria-label="Full-season simulation results">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead><tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500"><th className="pb-3">Season</th><th className="pb-3 text-right">Difference</th><th className="pb-3 text-right">SquadMetric</th><th className="pb-3 text-right">Without chips</th><th className="pb-3 text-right">Average manager</th><th className="pb-3 text-right">Weeks ahead / level / behind</th><th className="pb-3 text-right">Top 1% cutoff</th></tr></thead>
          <tbody>{seasons.map((row) => <tr key={row.season} className="border-b border-slate-100"><td className="py-3.5 font-bold text-slate-950">{row.season.replace("-", "/")}</td><td className="py-3.5 text-right font-extrabold text-emerald-700">{row.difference > 0 ? "+" : "−"}{Math.abs(row.difference)}</td><td className="py-3.5 text-right font-extrabold text-slate-950">{row.squadmetric_points.toLocaleString("en-GB")}</td><td className="py-3.5 text-right font-semibold text-slate-700">{row.no_chip_points.toLocaleString("en-GB")}</td><td className="py-3.5 text-right font-semibold text-slate-700">{row.average_manager_points.toLocaleString("en-GB")}</td><td className="py-3.5 text-right font-semibold text-slate-700">{row.gameweeks_ahead} / {row.gameweeks_level} / {row.gameweeks_behind}</td><td className="py-3.5 text-right font-semibold text-slate-700">{row.top_one_percent_cutoff ? `About ${row.top_one_percent_cutoff.low.toLocaleString("en-GB")}–${row.top_one_percent_cutoff.high.toLocaleString("en-GB")}` : "Not available"}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <EvidenceNote good title="What this supports" items={["In every season, the planner finished above the average manager, after paying for any transfer hits.", "Timed chips, with the captain and double-gameweek changes, finished 117 and 203 points ahead of the same planner without chips in 2024/25 and 2025/26.", "Each gameweek's decision used player data and opponent ratings from before its deadline.", "Captains are the ones the model would have picked, not chosen with hindsight."]} />
        <EvidenceNote title="What to keep in mind" items={["These are simulations, not real FPL teams, and these seasons helped choose the model, so the results may be flattering.", "The chip rules were chosen on 2024/25 and 2025/26, then checked on 2023/24, where they finished only 3 points ahead of playing without chips, which is a tie. They are not yet proven on real gameweeks.", "Small changes to the inputs moved single seasons by more than 100 points, so treat each figure as approximate.", "When planning later weeks, the replay could see slightly ahead: opponent ratings included the gameweeks in between, and blank gameweeks were known early. The effect on these totals hasn't been measured.", "The simulation uses the live planner's settings, but not live injury news.", "The average includes casual and inactive teams. The 2024/25 score is level with that season's approximate top 1% cutoff, and the 2025/26 score falls short of its own."]} />
      </div>
    </section>
  );
}

function EvidenceCard({ icon: Icon, label, value, detail }: { icon: typeof Target; label: string; value: string; detail: string }) { return <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_8px_24px_rgba(15,23,42,0.05)]"><Icon className="h-5 w-5 text-violet-600" /><div className="mt-4 text-xs font-bold uppercase tracking-wide text-slate-500">{label}</div><div className="mt-1 text-2xl font-black text-slate-950">{value}</div><div className="mt-1 text-xs leading-5 text-slate-500">{detail}</div></div>; }
function MiniMetric({ label, value }: { label: string; value: string }) { return <div><div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</div><div className="mt-1 text-xl font-black text-slate-950">{value}</div></div>; }
function EvidenceNote({ good = false, title, items }: { good?: boolean; title: string; items: string[] }) { return <section className={`rounded-2xl border p-5 ${good ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}><div className={`flex items-center gap-2 font-black ${good ? "text-emerald-950" : "text-amber-950"}`}>{good ? <CheckCircle2 className="h-5 w-5" /> : <ShieldAlert className="h-5 w-5" />}{title}</div><ul className={`mt-3 space-y-2 text-sm leading-6 ${good ? "text-emerald-900" : "text-amber-900"}`}>{items.map((item) => <li key={item} className="flex gap-2"><span aria-hidden="true">•</span><span>{item}</span></li>)}</ul></section>; }
function renameProjectionModel(row: AccuracyResult): AccuracyResult { return { ...row, model: projectionModelName(row.model) }; }
function renameTop10Model(row: Top10Metric): Top10Metric { return { ...row, model: projectionModelName(row.model) }; }
// Ridge regression makes the live transfer and captain calls, so it is SquadMetric in every table.
function projectionModelName(model: string): string {
  const name = model.toLowerCase();
  if (model === "SquadMetric" || name.includes("simple") || name.includes("ridge")) return "SquadMetric";
  if ((name.includes("intelligence") && name.includes("best")) || name.includes("gradient boosting")) return "Gradient boosting";
  if (name.includes("alternative") || name.includes("random forest")) return "Random forest";
  if (name.includes("naive") || name.includes("form average")) return "Form average";
  return model;
}
function renameCaptainStrategy(row: BacktestResult): BacktestResult {
  const name = row.strategy.toLowerCase();
  let strategy = row.strategy;
  if (row.strategy === "SquadMetric" || name.includes("ridge")) strategy = "SquadMetric";
  else if ((name.includes("intelligence") && name.includes("best")) || name.includes("gradient boosting")) strategy = "Gradient boosting";
  else if (name.includes("alternative") || name.includes("random forest")) strategy = "Random forest";
  else if (name.includes("naive") || name.includes("form average")) strategy = "Form average";
  else if (name.includes("most popular") || name.includes("most-owned")) strategy = "Most popular";
  else if (name.includes("points-per-game") || name.includes("highest ppg")) strategy = "Highest PPG";
  else if (name.includes("random")) strategy = "Random pick";
  return { ...row, strategy };
}
function percent(value: number) { return `${Math.round((value <= 1 ? value * 100 : value) * 10) / 10}%`; }
