"use client";

import Link from "next/link";
import { ArrowRight, CalendarClock, RefreshCw, ShieldCheck, Users, UserRoundSearch } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { getDecisionCenter, getOverview, getSeasonState } from "@/lib/api";
import type { DecisionCenterResponse, OverviewResponse, SeasonState } from "@/lib/types";
import { isGuestDemoMode } from "@/lib/accountStorage";
import { createDemoDecisionCenter } from "@/lib/demoDecision";
import { timeAgo } from "@/lib/format";
import { readManagerStateOverride } from "@/lib/managerState";
import { DashboardClient } from "./DashboardClient";
import { DashboardSkeleton, PLAN_LOADING_MESSAGE, PlanErrorState } from "./LoadingState";

export function DashboardLoader() {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [seasonState, setSeasonState] = useState<SeasonState | null>(null);
  const [overviewError, setOverviewError] = useState(false);
  const [seasonError, setSeasonError] = useState(false);
  const [decisionCenter, setDecisionCenter] = useState<DecisionCenterResponse | null>(null);
  const [planFailed, setPlanFailed] = useState(false);
  const [teamId, setTeamId] = useState("");
  const [guestMode, setGuestMode] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setPlanFailed(false);
    const linkedTeamId = window.localStorage.getItem("fpl_team_id") ?? "";
    const demoMode = isGuestDemoMode();
    setTeamId(linkedTeamId);
    setGuestMode(demoMode);
    const [overviewResult, seasonResult] = await Promise.allSettled([
      getOverview(),
      getSeasonState(),
    ]);
    if (overviewResult.status === "fulfilled") {
      setOverview(overviewResult.value);
      setOverviewError(false);
    } else {
      setOverview(null);
      setOverviewError(true);
    }
    if (seasonResult.status === "fulfilled") {
      setSeasonState(seasonResult.value);
      setSeasonError(false);
    } else {
      setSeasonState(null);
      setSeasonError(true);
    }
    const season = seasonResult.status === "fulfilled" ? seasonResult.value : null;
    const gameweek = season?.next_gw ?? season?.current_gw ?? 1;
    if (demoMode) {
      setDecisionCenter(createDemoDecisionCenter(gameweek, season?.next_deadline ?? null));
    } else if (linkedTeamId) {
      try {
        setDecisionCenter(await getDecisionCenter(linkedTeamId, 3, readManagerStateOverride(linkedTeamId, season?.next_gw ?? season?.current_gw)));
      } catch {
        setDecisionCenter(null);
        setPlanFailed(true);
      }
    } else {
      setDecisionCenter(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  // Overview and season state resolve before the personalized planner. Keep the
  // honest loading state visible until that planner has finished instead of
  // briefly rendering the empty/error card with a null decision.
  if (loading && !decisionCenter) return <DashboardSkeleton message={teamId && !guestMode ? PLAN_LOADING_MESSAGE : undefined} />;
  // The guest demo plan is fixed sample data, so stale predictions (which also
  // block the overview endpoint) never hide it.
  if (!guestMode && seasonState?.recommendations_ready === false) {
    return <DashboardRefreshState seasonState={seasonState} loading={loading} onRefresh={load} />;
  }
  if (planFailed || (!guestMode && (overviewError || !overview))) {
    return <PlanErrorState title="My Team" teamLinked={Boolean(teamId)} onRetry={() => void load()} />;
  }

  return <DashboardClient overview={overview} seasonState={seasonState} seasonStateUnavailable={seasonError} decisionCenter={decisionCenter} teamId={teamId} guestMode={guestMode} />;
}

function DashboardRefreshState({
  seasonState,
  loading,
  onRefresh,
}: {
  seasonState: SeasonState | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
}) {
  const gameweek = seasonState?.next_gw ?? seasonState?.current_gw ?? 1;
  const age = seasonState?.artifact_data.age_hours;

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-xs font-bold uppercase tracking-[0.15em] text-violet-700">Gameweek {gameweek}</div>
          <h1 className="mt-2 text-3xl font-black tracking-[-0.04em] text-slate-950 sm:text-4xl">My Team</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Your team and planning tools remain available while recommendations are paused.</p>
        </div>
        <button type="button" onClick={() => void onRefresh()} disabled={loading} className="sm-secondary-button self-start px-4 py-2.5 sm:self-auto">
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Checking…" : "Check again"}
        </button>
      </section>

      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-violet-950 p-6 text-white shadow-[0_22px_60px_rgba(15,23,42,0.18)] sm:p-8" role="status">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.15em] text-amber-300"><RefreshCw className="h-4 w-4" />Prediction refresh required</div>
            <h2 className="mt-3 text-2xl font-black tracking-[-0.035em] sm:text-3xl">Recommendations are paused until the data bundle is refreshed.</h2>
            <p className="mt-3 text-sm leading-6 text-slate-300">SquadMetric withholds transfer, captain and chip calls when a finalized gameweek is missing. Your team and official FPL information remain available until the prediction data is refreshed.</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/[0.07] px-5 py-4 lg:min-w-64">
            <div className="flex items-center gap-2 text-sm font-bold text-emerald-300"><ShieldCheck className="h-5 w-5" />Your saved data is untouched</div>
            <div className="mt-2 text-xs leading-5 text-slate-300">Your linked team, preferences and drafts are still here.</div>
            {typeof age === "number" ? <div className="mt-3 text-xs font-semibold text-slate-400">Prediction data last updated {timeAgo(age)}</div> : null}
          </div>
        </div>
      </section>

      <section>
        <div className="text-xs font-bold uppercase tracking-[0.15em] text-violet-700">Available now</div>
        <h2 className="mt-2 text-2xl font-black tracking-[-0.03em] text-slate-950">Keep planning while recommendations are paused</h2>
        <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <RefreshLink href="/dashboard" title="My Team" detail="Review your current XI and bench." icon={<Users className="h-5 w-5" />} />
          <RefreshLink href="/stats" title="Players" detail="Browse current official players and prices." icon={<UserRoundSearch className="h-5 w-5" />} />
          <RefreshLink href="/fixtures" title="Fixtures" detail="Check upcoming opponents and schedules." icon={<CalendarClock className="h-5 w-5" />} />
          <RefreshLink href="/decisions" title="This Week" detail="See the latest saved weekly plan." icon={<ShieldCheck className="h-5 w-5" />} />
        </div>
      </section>
    </div>
  );
}

function RefreshLink({ href, title, detail, icon }: { href: string; title: string; detail: string; icon: React.ReactNode }) {
  return (
    <Link href={href} className="group rounded-3xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-violet-200 hover:shadow-lg">
      <div className="flex items-center justify-between"><span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">{icon}</span><ArrowRight className="h-4 w-4 text-slate-300 group-hover:text-violet-600" /></div>
      <div className="mt-5 font-bold text-slate-950">{title}</div>
      <div className="mt-1 text-sm leading-5 text-slate-500">{detail}</div>
    </Link>
  );
}
