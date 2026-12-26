import { AlertTriangle, CheckCircle2, DatabaseZap, History } from "lucide-react";
import { decisionStatusLabel, predictionLagMessage, recommendationsAreReady, squadAccessMessage } from "@/lib/decisionState";
import type { PredictionLag, SquadAccessState } from "@/lib/decisionState";
import { formatDeadline } from "@/lib/format";
import type { SeasonState } from "@/lib/types";

export function DecisionStatusNotice({
  seasonState,
  compact = false,
}: {
  seasonState: SeasonState;
  compact?: boolean;
}) {
  const ready = recommendationsAreReady(seasonState);
  const unavailable = seasonState.decision_status === "unavailable";
  const Icon = ready ? CheckCircle2 : unavailable ? DatabaseZap : AlertTriangle;
  const primaryBlocker = seasonState.decision_blockers[0]?.message;
  const statusSummary = unavailable
    ? primaryBlocker ?? "Official FPL data cannot be reached right now."
    : `${primaryBlocker ?? "The latest prediction data is not ready."} Team, fixtures and official player data remain available.`;
  const tone = ready
    ? "border-emerald-200 bg-emerald-50"
    : unavailable
      ? "border-rose-200 bg-rose-50"
      : "border-amber-200 bg-amber-50";
  const iconTone = ready
    ? "text-emerald-700"
    : unavailable
      ? "text-rose-700"
      : "text-amber-700";

  return (
    <section
      data-testid="decision-status"
      data-decision-status={seasonState.decision_status}
      className={`rounded-2xl border p-4 ${tone}`}
      role={unavailable ? "alert" : "status"}
    >
      <div className="flex items-start gap-3">
        <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${iconTone}`} />
        <div className="min-w-0">
          <div className="font-semibold text-primary">{decisionStatusLabel(seasonState)}</div>
          {ready ? (
            <p className="mt-1 text-sm text-secondary">
              Official FPL inputs match the processed player pool and the recommendation cutoff is current.
            </p>
          ) : (
            <>
              <p className="mt-1 text-sm text-secondary">
                {statusSummary}
              </p>
              {!compact && seasonState.decision_blockers.length > 1 ? (
                <ul className="mt-3 space-y-1 text-sm text-secondary">
                  {seasonState.decision_blockers.slice(1).map((blocker) => (
                    <li key={`${blocker.code}-${blocker.message}`} className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-fpl-amber" />
                      <span>{blocker.message}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
          <div className="mt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
            Last checked {formatTimestamp(seasonState.live_data.checked_at)}
          </div>
        </div>
      </div>
    </section>
  );
}

export function PredictionLagNotice({ lag }: { lag: PredictionLag }) {
  return (
    <div
      data-testid="prediction-lag"
      className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white/80 px-4 py-2.5 text-sm text-slate-600"
      role="status"
    >
      <History className="mt-0.5 h-4 w-4 shrink-0 text-violet-600" />
      <span>{predictionLagMessage(lag)}</span>
    </div>
  );
}

export function SavedCopyNotice({ since }: { since: string }) {
  return (
    <div
      className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-950"
      role="status"
    >
      <History className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
      <span>FPL’s data service isn’t responding, so prices and injury news are from {formatDeadline(since)}. Check FPL before you act.</span>
    </div>
  );
}

export function SquadScopeNotice({ state }: { state: SquadAccessState }) {
  if (state === "personalized" || state === "no_team") return null;
  return (
    <div
      data-testid="squad-scope"
      data-squad-state={state}
      className="rounded-lg border border-fpl-amber/30 bg-fpl-amber/10 px-4 py-3 text-sm text-secondary"
      role="status"
    >
      {squadAccessMessage(state)}
    </div>
  );
}

function formatTimestamp(value?: string | null): string {
  if (!value) return "unavailable";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : new Intl.DateTimeFormat("en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "UTC",
      }).format(parsed);
}
