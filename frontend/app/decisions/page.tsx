"use client";

import Link from "next/link";
import {
  CalendarClock,
  Check,
  ChevronDown,
  Crown,
  ListOrdered,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Target,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ChipExpiryNotice } from "@/components/ChipExpiryNotice";
import { DecisionStatusNotice } from "@/components/DecisionStatusNotice";
import { FeedbackLink } from "@/components/FeedbackLink";
import { PLAN_LOADING_MESSAGE, PlanErrorState, PlannerSkeleton } from "@/components/LoadingState";
import { Panel } from "@/components/Panel";
import { SectionHeader } from "@/components/SectionHeader";
import { getDecisionCenter, getSeasonState } from "@/lib/api";
import { formatChip, MAX_FREE_TRANSFERS, plannedChipsNote } from "@/lib/decisionCenter";
import { isGuestDemoMode, persistWeeklyRecommendation } from "@/lib/accountStorage";
import { recommendationIsComplete } from "@/lib/decisionCenter";
import { createDemoDecisionCenter } from "@/lib/demoDecision";
import { formatDeadline, points, positionCode } from "@/lib/format";
import {
  clearManagerStateOverride,
  readManagerStateOverride,
  saveManagerStateOverride,
} from "@/lib/managerState";
import type {
  DecisionCenterRecommendation,
  DecisionCenterAlternative,
  DecisionCenterResponse,
  DecisionCenterTransfer,
  DecisionPathStep,
  SeasonState,
} from "@/lib/types";

export default function DecisionCenterPage() {
  const [teamId, setTeamId] = useState("");
  const [guestMode, setGuestMode] = useState(false);
  const [seasonState, setSeasonState] = useState<SeasonState | null>(null);
  const [data, setData] = useState<DecisionCenterResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [showStateEditor, setShowStateEditor] = useState(false);
  const [bankDraft, setBankDraft] = useState("0.0");
  const [freeTransfersDraft, setFreeTransfersDraft] = useState("1");
  const [refreshToken, setRefreshToken] = useState(0);
  const [loadedAt, setLoadedAt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const savedTeamId = window.localStorage.getItem("fpl_team_id") ?? "";
    const demoMode = isGuestDemoMode();
    queueMicrotask(() => {
      setTeamId(savedTeamId);
      setGuestMode(demoMode);
      setLoading(true);
      setError(false);
    });
    getSeasonState()
      .then(async (state) => {
        if (cancelled) return;
        setSeasonState(state);
        // The guest demo plan is fixed sample data, so stale predictions never block it.
        if (!state.recommendations_ready && !demoMode) return;
        const response = demoMode
          ? createDemoDecisionCenter(state.next_gw ?? state.current_gw ?? 1, state.next_deadline ?? null)
          : savedTeamId
            ? await getDecisionCenter(
                savedTeamId,
                3,
                readManagerStateOverride(savedTeamId, state.next_gw ?? state.current_gw),
              )
            : null;
        if (!cancelled) {
          setData(response);
          setLoadedAt(Date.now());
          if (response?.state_before) {
            setBankDraft(response.state_before.bank.toFixed(1));
            setFreeTransfersDraft(String(response.state_before.free_transfers));
          }
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshToken]);

  useEffect(() => {
    if (data?.status === "ready" && data.recommendation && data.team_id !== null) {
      void persistWeeklyRecommendation(data).catch(() => undefined);
    }
  }, [data]);

  function applyManagerState() {
    const bank = Number(bankDraft);
    const freeTransfers = Number(freeTransfersDraft);
    if (!Number.isFinite(bank) || bank < 0 || bank > 20) return;
    if (!Number.isInteger(freeTransfers) || freeTransfers < 0 || freeTransfers > 5) return;
    const gameweek = seasonState?.next_gw ?? seasonState?.current_gw;
    if (!gameweek) return;
    saveManagerStateOverride(teamId, {
      bank: Math.round(bank * 10) / 10,
      freeTransfers,
      gameweek,
    });
    setShowStateEditor(false);
    setRefreshToken((value) => value + 1);
  }

  function useReconstructedState() {
    clearManagerStateOverride(teamId);
    setShowStateEditor(false);
    setRefreshToken((value) => value + 1);
  }

  const recommendation = data?.recommendation;
  const teamLabel = guestMode ? "Demo team" : `Team #${teamId}`;
  const playersById = useMemo(
    () => new Map(
      [...(recommendation?.starting_xi ?? []), ...(recommendation?.bench_order ?? [])]
        .map((player) => [player.element_id, player]),
    ),
    [recommendation],
  );

  if (loading) return <PlannerSkeleton message={PLAN_LOADING_MESSAGE} />;
  if (error) return <PlanErrorState title="This Week" onRetry={() => setRefreshToken((value) => value + 1)} />;
  if (!teamId && !guestMode) {
    return (
      <div className="space-y-5">
        <SectionHeader title="This Week" subtitle="Your transfer, captain, and bench order in one place" />
        <Panel>
          <h2 className="text-lg font-extrabold text-slate-950">Connect your FPL team first</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Add your Team ID so SquadMetric can build a legal plan around your squad and bank.
          </p>
          <Link href="/onboarding" className="sm-primary-button mt-4 px-4 py-2.5 text-sm">Connect team</Link>
        </Panel>
      </div>
    );
  }
  if (seasonState && !seasonState.recommendations_ready && !guestMode) {
    return (
      <div className="space-y-5">
        <SectionHeader title="This Week" subtitle={`${teamLabel} · recommendations paused`} />
        <DecisionStatusNotice seasonState={seasonState} />
      </div>
    );
  }
  if (!data || data.status !== "ready" || !recommendation || !recommendationIsComplete(recommendation)) {
    return (
      <div className="space-y-5">
        <SectionHeader title="This Week" subtitle={teamLabel} />
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-950">
          {data?.message ?? "A complete, legal weekly recommendation is not available yet."}
        </div>
      </div>
    );
  }

  const captain = playersById.get(recommendation.captain_id ?? -1);
  const vice = playersById.get(recommendation.vice_captain_id ?? -1);
  const deadline = formatDeadline(data.deadline);
  const deadlinePassed = !guestMode && data.deadline ? new Date(data.deadline).getTime() < loadedAt : false;
  const firstBench = recommendation.bench_order.find((player) => positionCode(player.position) !== "GK") ?? recommendation.bench_order[0];
  const futurePlan = recommendation.future_plan ?? [];
  // At the limit a held transfer earns nothing extra, so the page must not call it saved.
  const atTransferLimit = (data.state_before?.free_transfers ?? 0) >= MAX_FREE_TRANSFERS;

  return (
    <div className="space-y-6">
      <SectionHeader title={`This Week · GW${data.gameweek}`} subtitle={`${teamLabel} · one clear plan for the next deadline`} />

      {guestMode ? <div className="flex flex-col gap-2 rounded-2xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-950 sm:flex-row sm:items-center sm:justify-between"><span><strong>Demo plan:</strong> this shows how SquadMetric explains a real weekly decision.</span><Link href="/onboarding" className="shrink-0 font-extrabold text-violet-700">Use my team →</Link></div> : null}

      <ChipExpiryNotice
        expiry={data.chip_expiry}
        note={[
          recommendation.chip_action === "save" ? "SquadMetric doesn't suggest one for this gameweek." : null,
          plannedChipsNote(futurePlan),
        ].filter(Boolean).join(" ")}
        linkToGuide
      />

      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_18px_50px_rgba(15,23,42,0.08)]">
        <div className="flex flex-col gap-4 border-b border-slate-200 bg-gradient-to-r from-emerald-50 via-white to-violet-50 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <div>
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.14em] text-emerald-700">
              <Check className="h-4 w-4" /> {deadlinePassed ? "This deadline has passed" : "Ready for the deadline"}
            </div>
            <h2 className="mt-2 text-2xl font-black tracking-[-0.03em] text-slate-950">
              {planHeadline(recommendation, atTransferLimit)}
              {recommendation.hit_recommended ? ` and take a -${recommendation.hit_cost}` : ""}
            </h2>
            <p className="mt-1 text-sm text-slate-600">{primaryExplanation(recommendation, data.horizon, atTransferLimit)}</p>
          </div>
          <span className={`w-fit rounded-full px-3 py-1.5 text-xs font-extrabold ${confidenceStyle(recommendation.confidence)}`}>
            {confidenceLabel(recommendation.confidence)} confidence
          </span>
        </div>

        {recommendation.chip_action !== "save" ? <ChipCall chip={recommendation.chip_action} /> : null}

        <div className="grid divide-y divide-slate-200 lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          <PlanAction
            icon={<RefreshCw className="h-5 w-5" />}
            eyebrow="Transfer"
            title={transferTitle(recommendation, atTransferLimit)}
            detail={recommendation.hit_recommended ? `Includes a -${recommendation.hit_cost} hit` : "No points hit"}
            tone="violet"
          />
          <PlanAction
            icon={<Crown className="h-5 w-5" />}
            eyebrow="Captain"
            title={captain?.web_name ?? captain?.name ?? "Not available"}
            detail={`Vice-captain: ${vice?.web_name ?? vice?.name ?? "Not available"}`}
            tone="amber"
          />
          <PlanAction
            icon={<ListOrdered className="h-5 w-5" />}
            eyebrow="First substitute"
            title={firstBench?.web_name ?? firstBench?.name ?? "Not available"}
            detail="Best autosub cover from the recommended bench"
            tone="emerald"
          />
        </div>

        <div className="grid gap-3 border-t border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-4 lg:px-7">
          <QuickFact label="GW forecast" value={`${points(recommendation.expected_gameweek_points)} pts`} />
          <QuickFact label={`Gain over ${data.horizon} GWs`} value={`${signed(recommendation.gain_vs_no_action)} pts`} positive={recommendation.gain_vs_no_action > 0} />
          <QuickFact label="Available" value={`${data.state_before?.free_transfers ?? 0} free transfer${data.state_before?.free_transfers === 1 ? "" : "s"}`} />
          <QuickFact label="In the bank" value={`£${(data.state_before?.bank ?? 0).toFixed(1)}m`} />
        </div>
      </section>

      <div className="flex flex-wrap gap-2 text-xs font-semibold text-slate-600">
        <InfoPill icon={<CalendarClock className="h-4 w-4" />} text={deadline ? `Deadline ${deadline}` : "Deadline unavailable"} />
        <InfoPill icon={<Target className="h-4 w-4" />} text={`${data.horizon}-gameweek forecast selected`} />
        <InfoPill icon={<ShieldCheck className="h-4 w-4" />} text="Squad and budget checked" />
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-slate-600">
            Planning with <strong className="text-slate-950">£{(data.state_before?.bank ?? 0).toFixed(1)}m</strong> in the bank and <strong className="text-slate-950">{data.state_before?.free_transfers ?? 0} free transfer{data.state_before?.free_transfers === 1 ? "" : "s"}</strong>.
            <span className="ml-1 text-xs text-slate-600">
              {guestMode ? "Fixed sample state." : data.manager_state_confirmation?.bank_source === "user_override" ? "Confirmed by you." : "Reconstructed from public FPL history."}
            </span>
            {!guestMode ? <span className="mt-1 block text-xs text-slate-600">FPL keeps transfers you’ve already made this gameweek private until the deadline, so this plan can’t include them.</span> : null}
          </div>
          {!guestMode ? <button type="button" onClick={() => setShowStateEditor((value) => !value)} className="inline-flex items-center gap-2 text-sm font-extrabold text-violet-700 hover:text-violet-900">
            <Settings2 className="h-4 w-4" /> Correct this
          </button> : null}
        </div>
        {showStateEditor ? (
          <div className="mt-4 grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <label className="text-xs font-bold text-slate-600">
              Money in bank (£m)
              <input type="number" min="0" max="20" step="0.1" value={bankDraft} onChange={(event) => setBankDraft(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-slate-950 outline-none focus:border-violet-500" />
            </label>
            <label className="text-xs font-bold text-slate-600">
              Free transfers
              <select value={freeTransfersDraft} onChange={(event) => setFreeTransfersDraft(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-950 outline-none focus:border-violet-500">
                {[0, 1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <div className="flex gap-2">
              <button type="button" onClick={applyManagerState} className="fpl-button px-4 py-2 text-sm">Recalculate</button>
              {(data.manager_state_confirmation?.bank_source === "user_override" || data.manager_state_confirmation?.free_transfers_source === "user_override") ? (
                <button type="button" onClick={useReconstructedState} className="fpl-secondary-button px-3 py-2 text-sm">Reset</button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {recommendation.transfers.length ? (
        <Panel>
          <h2 className="text-base font-extrabold text-slate-950">Transfer package</h2>
          <div className="mt-4 space-y-3">
            {recommendation.transfers.map((move, index) => (
              <div key={`${move.outgoing_id}-${move.incoming_id}-${index}`} className="grid gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-[1fr_auto_1fr_auto] sm:items-center">
                <div><div className="text-xs font-bold text-slate-600">SELL</div><div className="font-black text-slate-950">{move.outgoing_name}</div><div className="text-xs text-slate-500">£{(move.outgoing_price ?? 0).toFixed(1)}m</div></div>
                <span className="font-black text-slate-400">→</span>
                <div><div className="text-xs font-bold text-slate-600">BUY</div><div className="font-black text-slate-950">{move.incoming_name}</div><div className="text-xs text-slate-500">£{(move.incoming_price ?? 0).toFixed(1)}m</div></div>
                <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-extrabold ${(move.bank_effect ?? 0) >= 0 ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                  {(move.bank_effect ?? 0) >= 0 ? "Releases" : "Uses"} £{Math.abs(move.bank_effect ?? 0).toFixed(1)}m
                </span>
              </div>
            ))}
          </div>
          <div className="mt-4 rounded-xl bg-violet-50 px-4 py-3 text-sm font-semibold text-violet-950">
            {recommendation.funding_explanation ?? `Bank: £${recommendation.bank_before.toFixed(1)}m → £${recommendation.bank_after.toFixed(1)}m.`}
          </div>
        </Panel>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
        <Panel className="p-0 sm:p-0">
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-5 sm:px-6">
              <div>
                <h2 className="font-extrabold text-slate-950">Why this plan?</h2>
                <p className="mt-1 text-sm text-slate-500">The useful reasoning, without the model jargon</p>
              </div>
              <ChevronDown className="h-5 w-5 text-slate-400 transition group-open:rotate-180" />
            </summary>
            <div className="border-t border-slate-200 px-5 py-5 sm:px-6">
              <div className="rounded-2xl bg-slate-50 p-4 text-sm leading-6 text-slate-700">
                {decisionReason(recommendation, data.horizon, atTransferLimit)}
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                <QuickFact label="Wait this week" value={`${points(data.no_action?.expected_horizon_points ?? 0)} pts`} />
                <QuickFact label="Recommended plan" value={`${points(recommendation.expected_horizon_points)} pts`} />
                <QuickFact label="Expected difference" value={`${signed(recommendation.gain_vs_no_action)} pts`} positive={recommendation.gain_vs_no_action > 0} />
              </div>
              <p className="mt-4 text-xs leading-5 text-slate-500">
                The comparison includes points hits, the value of saving a free transfer, your exact selling prices and money left in the bank. Confirmed injured, suspended or non-playing players are treated as replacement priorities.
              </p>
              {futurePlan.length ? (
                <div className="mt-5 rounded-2xl border border-dashed border-slate-300 p-4">
                  <div className="text-xs font-extrabold uppercase tracking-[0.12em] text-slate-600">Recheck next week</div>
                  <p className="mt-1 text-sm text-slate-600">These are useful directions, not locked-in transfers. SquadMetric recalculates after injuries, prices and the next deadline.</p>
                  <div className="mt-3 space-y-2">
                    {futurePlan.map((step) => (
                      <div key={step.gameweek} className="flex flex-col justify-between gap-1 rounded-xl bg-slate-50 px-3 py-2 text-sm sm:flex-row sm:items-center">
                        <strong className="text-slate-950">GW{step.gameweek}</strong>
                        <span className="text-slate-600">{describeStep(step)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </details>
        </Panel>

        <Panel className="p-0 sm:p-0">
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-5 sm:px-6">
              <div>
                <h2 className="font-extrabold text-slate-950">Other moves considered</h2>
                <p className="mt-1 text-sm text-slate-500">The next-best legal options</p>
              </div>
              <ChevronDown className="h-5 w-5 text-slate-400 transition group-open:rotate-180" />
            </summary>
            <div className="space-y-2 border-t border-slate-200 px-5 py-5 sm:px-6">
              <p className="text-xs leading-5 text-slate-500">
                Points gained over {data.horizon} gameweeks compared with banking the transfer. The ranking also counts saved transfers, money left and risk, so an option can show more points and still rank lower.
              </p>
              {(data.alternatives ?? []).slice(0, 3).map((alternative, index) => (
                <AlternativeRow key={alternative.branch_id} alternative={alternative} rank={index + 2} />
              ))}
            </div>
          </details>
        </Panel>
      </div>

      <div className="flex flex-col gap-2 border-t border-slate-200 pt-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
        <span>SquadMetric is being tested. Something look wrong? <FeedbackLink className="font-extrabold text-violet-700 hover:text-violet-900" /></span>
        <span>Want to see when each chip looks strongest?</span>
        <Link href="/chips" className="font-extrabold text-violet-700 hover:text-violet-900">Open the Chip Guide →</Link>
      </div>
    </div>
  );
}

function replacesTransfers(chip: string): boolean {
  return chip === "wildcard" || chip === "freehit";
}

function planHeadline(recommendation: DecisionCenterRecommendation, atTransferLimit: boolean): string {
  if (replacesTransfers(recommendation.chip_action)) return `Play your ${formatChip(recommendation.chip_action)}`;
  const moves = recommendation.transfers.length ? "Make the transfer" : atTransferLimit ? "Make no transfer" : "Bank the transfer";
  return recommendation.chip_action === "save" ? moves : `${moves} and play ${formatChip(recommendation.chip_action)}`;
}

function ChipCall({ chip }: { chip: string }) {
  return (
    <div className="border-b border-amber-200 bg-amber-50 px-5 py-4 sm:px-7">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-amber-200 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.12em] text-amber-950">Experimental</span>
        <span className="font-black text-amber-950">This plan uses your {formatChip(chip)}</span>
      </div>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-amber-900">
        Chip timing is new. It improved results in simulations of three past seasons but has not yet been proven on real gameweeks. A chip can&apos;t be undone, so treat this as a suggestion and decide for yourself.
      </p>
    </div>
  );
}

function PlanAction({ icon, eyebrow, title, detail, tone }: { icon: React.ReactNode; eyebrow: string; title: string; detail: string; tone: "violet" | "amber" | "emerald" }) {
  const toneClasses = {
    violet: "bg-violet-100 text-violet-700",
    amber: "bg-amber-100 text-amber-700",
    emerald: "bg-emerald-100 text-emerald-700",
  };
  return (
    <div className="flex gap-4 p-5 sm:p-6">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${toneClasses[tone]}`}>{icon}</span>
      <div className="min-w-0">
        <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-600">{eyebrow}</div>
        <div className="mt-1 text-base font-black text-slate-950">{title}</div>
        <div className="mt-1 text-xs leading-5 text-slate-500">{detail}</div>
      </div>
    </div>
  );
}

function QuickFact({ label, value, positive }: { label: string; value: string; positive?: boolean }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <div className="text-[10px] font-extrabold uppercase tracking-[0.11em] text-slate-600">{label}</div>
      <div className={`mt-1 text-sm font-black ${positive ? "text-emerald-700" : "text-slate-950"}`}>{value}</div>
    </div>
  );
}

function InfoPill({ icon, text }: { icon: React.ReactNode; text: string }) {
  return <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-2 shadow-sm">{icon}{text}</span>;
}

function describeMoves(transfers: DecisionCenterTransfer[], chip: string | null | undefined, whenEmpty: string): string {
  const playsChip = Boolean(chip && chip !== "save");
  const moves = transfers.map((move) => `${move.outgoing_name} → ${move.incoming_name}`).join(", ");
  if (!playsChip) return moves || whenEmpty;
  return `Play ${formatChip(chip as string)}${moves ? `, ${moves}` : ""}`;
}

function describeStep(step: DecisionPathStep): string {
  return describeMoves(step.transfers, step.chip, "Currently projects as a roll");
}

function AlternativeRow({ alternative, rank }: { alternative: DecisionCenterAlternative; rank: number }) {
  const label = describeMoves(alternative.transfers, alternative.chip, "Bank the transfer");
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[10px] font-extrabold uppercase tracking-wide text-slate-600">Option {rank}</div>
          <div className="mt-1 text-sm font-bold text-slate-900">{label}</div>
        </div>
        <div className={`shrink-0 text-sm font-black ${alternative.gain_vs_no_action > 0 ? "text-emerald-700" : "text-slate-500"}`}>
          {signed(alternative.gain_vs_no_action)}
        </div>
      </div>
    </div>
  );
}

function transferTitle(recommendation: NonNullable<DecisionCenterResponse["recommendation"]>, atTransferLimit = false): string {
  if (replacesTransfers(recommendation.chip_action)) return `${formatChip(recommendation.chip_action)} replaces transfers`;
  if (!recommendation.transfers.length) return atTransferLimit ? "No transfer this week" : "Save it for next week";
  if (recommendation.transfers.length > 1) return `${recommendation.transfers.length} linked transfers`;
  return recommendation.transfers
    .map((transfer) => `${transfer.outgoing_name ?? "Player"} → ${transfer.incoming_name ?? "Player"}`)
    .join(", ");
}

function chipExplanation(recommendation: NonNullable<DecisionCenterResponse["recommendation"]>, horizon: number): string {
  return `This plan, including your ${formatChip(recommendation.chip_action)}, projects ${signed(recommendation.gain_vs_no_action)} points across the next ${horizon} gameweeks compared with waiting this week.`;
}

function transferLimitExplanation(horizon: number): string {
  return `The legal moves available now score lower than keeping your ${MAX_FREE_TRANSFERS} free transfers for later in the next ${horizon} gameweeks. You're at the limit, so waiting doesn't add another one.`;
}

function primaryExplanation(recommendation: NonNullable<DecisionCenterResponse["recommendation"]>, horizon: number, atTransferLimit: boolean): string {
  if (recommendation.chip_action !== "save") {
    return chipExplanation(recommendation, horizon);
  }
  if (recommendation.transfers.length) {
    return `Projected to gain ${signed(recommendation.gain_vs_no_action)} points across the next ${horizon} gameweeks.`;
  }
  if (atTransferLimit) return transferLimitExplanation(horizon);
  return `Keeping the free transfer is worth more than the legal moves currently available across the next ${horizon} gameweeks.`;
}

function decisionReason(recommendation: NonNullable<DecisionCenterResponse["recommendation"]>, horizon: number, atTransferLimit: boolean): string {
  if (recommendation.chip_action !== "save") {
    return chipExplanation(recommendation, horizon);
  }
  if (!recommendation.transfers.length) {
    if (atTransferLimit) return transferLimitExplanation(horizon);
    return `Keeping the transfer is projected to be more useful than the moves currently available after comparing the next ${horizon} gameweeks, money in the bank and the extra flexibility next week.`;
  }
  const move = transferTitle(recommendation);
  const hit = recommendation.hit_recommended
    ? ` Even after the -${recommendation.hit_cost} cost, it remains the strongest legal plan.`
    : " It uses only your available free transfers, so there is no points deduction.";
  return `${move} is the strongest legal move and projects ${signed(recommendation.gain_vs_no_action)} points more than waiting this week.${hit}`;
}

function signed(value: number): string {
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}`;
}

function confidenceLabel(value: "low" | "medium" | "high"): string {
  if (value === "high") return "High";
  if (value === "medium") return "Balanced";
  return "Close call";
}

function confidenceStyle(value: "low" | "medium" | "high"): string {
  if (value === "high") return "bg-emerald-100 text-emerald-800";
  if (value === "medium") return "bg-amber-100 text-amber-800";
  return "bg-slate-100 text-slate-700";
}
