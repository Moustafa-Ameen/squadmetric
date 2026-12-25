"use client";

import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  RotateCcw,
  Shield,
  Sparkles,
  Target,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { ChipExpiryNotice } from "@/components/ChipExpiryNotice";
import { Panel } from "@/components/Panel";
import { SectionHeader } from "@/components/SectionHeader";
import { getChipOpportunities, getChipStatuses } from "@/lib/api";
import { isGuestDemoMode } from "@/lib/accountStorage";
import { chipPlayability } from "@/lib/chipAvailability";
import type {
  ChipAvailabilityStatus,
  ChipExpiry,
  ChipOpportunitiesResponse,
  ChipOpportunity,
  ChipOpportunityCandidate,
  ChipStatusRow,
} from "@/lib/types";

type ChipCard = {
  key: string;
  name: string;
  subtitle: string;
  icon: LucideIcon;
  status?: ChipAvailabilityStatus;
  usedGameweek?: number | null;
  availableFrom?: number | null;
};

const fallbackChips: ChipCard[] = [
  { key: "wc1", name: "Wildcard 1", subtitle: "first half", icon: RotateCcw },
  { key: "fh1", name: "Free Hit 1", subtitle: "first half", icon: Zap },
  { key: "bb1", name: "Bench Boost 1", subtitle: "first half", icon: Shield },
  { key: "tc1", name: "Triple Captain 1", subtitle: "first half", icon: Sparkles },
  { key: "wc2", name: "Wildcard 2", subtitle: "second half", icon: RotateCcw },
  { key: "fh2", name: "Free Hit 2", subtitle: "second half", icon: Zap },
  { key: "bb2", name: "Bench Boost 2", subtitle: "second half", icon: Shield },
  { key: "tc2", name: "Triple Captain 2", subtitle: "second half", icon: Sparkles },
];

const methodology = [
  {
    name: "Triple Captain",
    icon: Sparkles,
    text: "An in-form, high-minutes attacker meeting a defence allowing strong expected-goal numbers, with doubles preferred.",
  },
  {
    name: "Bench Boost",
    icon: Shield,
    text: "A week where affordable squad-depth options combine strong fixtures with reliable projected starts.",
  },
  {
    name: "Free Hit",
    icon: Zap,
    text: "A published blank or double Gameweek where temporary fixture coverage has unusual league-wide value.",
  },
  {
    name: "Wildcard",
    icon: RotateCcw,
    text: "A five-Gameweek fixture swing shared by several teams, creating a useful window for a structural rebuild.",
  },
];

function iconForChip(chipType: string): LucideIcon {
  if (chipType === "freehit") return Zap;
  if (chipType === "bboost") return Shield;
  if (chipType === "3xc") return Sparkles;
  return RotateCcw;
}

function liveChipCard(chip: ChipStatusRow): ChipCard {
  return {
    key: chip.key,
    name: chip.name,
    subtitle: chip.subtitle,
    icon: iconForChip(chip.chip_type),
    status: chip.status,
    usedGameweek: chip.used_gameweek,
    availableFrom: chip.available_from,
  };
}

function chipStatusLabel(chip: ChipCard): string {
  if (chip.status === "used") return `Used in GW${chip.usedGameweek}`;
  if (chip.status === "available") return "Available";
  if (chip.status === "not_yet_available") return `Available from GW${chip.availableFrom}`;
  if (chip.status === "expired") return "Window closed";
  return "Connect your team for status";
}

function confidenceClass(confidence: ChipOpportunity["confidence"]): string {
  if (confidence === "high") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (confidence === "medium") return "border-amber-200 bg-amber-50 text-amber-700";
  return "border-slate-200 bg-slate-50 text-slate-600";
}

function alternativeLabel(alternative: ChipOpportunityCandidate): string {
  const gameweek = alternative.gameweek ? `GW${alternative.gameweek}` : "later window";
  if (alternative.player) return `${gameweek} · ${alternative.player}`;
  if (alternative.blank_teams?.length || alternative.double_teams?.length) {
    return `${gameweek} · ${alternative.blank_teams?.length ?? 0} blanks, ${alternative.double_teams?.length ?? 0} doubles`;
  }
  if (alternative.teams?.length) {
    return `${gameweek} · ${alternative.teams.slice(0, 3).map((team) => team.team).join(", ")}`;
  }
  return gameweek;
}

function formatUpdated(value?: string | null): string {
  if (!value) return "live";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(date);
}

/** The best window may need the next chip set, so say what to do with the current one. */
function BeforeExpiry({ opportunity, chips }: { opportunity: ChipOpportunity; chips: ChipStatusRow[] }) {
  const window = opportunity.before_expiry;
  if (!window || chipPlayability(opportunity.chip_type, window.last_gameweek, chips).state === "blocked") return null;
  const slot = chips.find((chip) => chip.chip_type === opportunity.chip_type && chip.stop_event === window.last_gameweek);
  return (
    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">
      <strong>{slot ? `Your ${slot.name} expires` : `If you still have your first ${opportunity.chip}, it expires`} at the GW{window.last_gameweek} deadline.</strong>{" "}
      {window.candidate
        ? `Its strongest visible window before then is ${alternativeLabel(window.candidate)}.`
        : "No strong window is visible before then."}
    </div>
  );
}

export default function ChipsPage() {
  const [opportunities, setOpportunities] = useState<ChipOpportunitiesResponse | null>(null);
  const [chipStatus, setChipStatus] = useState<{
    status: "no_team" | "unavailable" | "ready";
    message: string;
    chips: ChipStatusRow[];
    expiry?: ChipExpiry | null;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const teamId = isGuestDemoMode()
      ? undefined
      : window.localStorage.getItem("fpl_team_id") || undefined;
    getChipOpportunities()
      .then((response) => {
        if (active) setOpportunities(response);
      })
      .catch(() => {
        if (active) {
          setOpportunities({
            status: "unavailable",
            message: "Chip opportunities are temporarily unavailable.",
            opportunities: [],
          });
        }
      });
    getChipStatuses(teamId)
      .then((response) => {
        if (active) setChipStatus(response);
      })
      .catch(() => {
        if (active) {
          setChipStatus({
            status: "unavailable",
            message: "Live chip availability is temporarily unavailable.",
            chips: [],
          });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const liveChipRows = chipStatus?.status === "ready" ? chipStatus.chips : [];
  const liveChips = liveChipRows.map(liveChipCard);
  const chipCards = liveChips.length ? liveChips : fallbackChips;
  const opportunityCards =
    opportunities?.status === "ready"
      ? opportunities.opportunities
          .map((opportunity) => ({
            opportunity,
            playability: chipPlayability(
              opportunity.chip_type,
              opportunity.recommended_gameweek,
              liveChipRows,
            ),
            alternatives: opportunity.alternatives.filter(
              (alternative) =>
                chipPlayability(opportunity.chip_type, alternative.gameweek ?? null, liveChipRows)
                  .state !== "blocked",
            ),
          }))
          .sort(
            (a, b) =>
              Number(a.playability.state === "blocked") - Number(b.playability.state === "blocked"),
          )
      : [];

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Chip Guide"
        subtitle="The strongest upcoming windows for each chip, based on public fixtures and form."
      />

      <ChipExpiryNotice expiry={chipStatus?.status === "ready" ? chipStatus.expiry : null} />

      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700">
              <Target className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs font-semibold uppercase tracking-[0.14em] text-violet-700">
                Upcoming opportunities
              </div>
              <h2 className="mt-1 text-[18px] font-semibold text-primary">
                Strongest currently visible opportunities
              </h2>
              <p className="mt-1 max-w-3xl text-[13px] leading-6 text-slate-600">
                These are league-wide suggestions, not personalized instructions. With your team connected,
                windows for chips you&apos;ve already used are flagged. You remain in control of every chip.
              </p>
            </div>
          </div>
          {opportunities?.status === "ready" ? (
            <div className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-500">
              GW{opportunities.target_gameweek}–GW{opportunities.horizon_end_gameweek}
            </div>
          ) : null}
        </div>

        {!opportunities ? (
          <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
            Ranking upcoming chip opportunities…
          </div>
        ) : opportunities.status === "unavailable" ? (
          <div className="mt-5 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>{opportunities.message}</div>
          </div>
        ) : (
          <>
            <div className="mt-5 grid gap-4 xl:grid-cols-2">
              {opportunityCards.map(({ opportunity, playability, alternatives }) => {
                const Icon = iconForChip(opportunity.chip_type);
                const blocked = playability.state === "blocked";
                return (
                  <article key={opportunity.chip_type} className={`rounded-2xl border p-5 ${blocked ? "border-dashed border-amber-300 bg-white" : "border-slate-200 bg-slate-50"}`}>
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <div className={`flex h-10 w-10 items-center justify-center rounded-xl border ${blocked ? "border-slate-200 bg-white text-slate-400" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
                          <Icon className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="text-xs font-semibold uppercase tracking-[0.13em] text-slate-500">
                            {opportunity.chip}
                          </div>
                          <div className={`mt-1 text-sm font-bold ${blocked ? "text-amber-700" : "text-emerald-700"}`}>
                            {blocked
                              ? `Not available to you${opportunity.recommended_gameweek ? ` in GW${opportunity.recommended_gameweek}` : ""}`
                              : opportunity.recommended_gameweek
                                ? `Best visible window · GW${opportunity.recommended_gameweek}`
                                : "No strong window yet"}
                          </div>
                        </div>
                      </div>
                      <div className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] ${confidenceClass(opportunity.confidence)}`}>
                        {opportunity.confidence} confidence
                      </div>
                    </div>

                    {playability.state === "blocked" ? (
                      <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                        <span>{playability.reason}</span>
                      </div>
                    ) : null}

                    <h3 className="mt-5 text-lg font-semibold leading-7 text-slate-950">{opportunity.headline}</h3>
                    <p className="mt-2 text-sm leading-6 text-slate-600">{opportunity.summary}</p>

                    {opportunity.why_now.length ? (
                      <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                        <div className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-700">Why this window</div>
                        <ul className="mt-3 space-y-2 text-xs leading-5 text-slate-600">
                          {opportunity.why_now.map((reason) => (
                            <li key={reason} className="flex gap-2">
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                              <span>{reason}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    <BeforeExpiry opportunity={opportunity} chips={liveChipRows} />

                    <div className="mt-4 text-xs leading-5 text-slate-500">
                      <span className="font-semibold text-slate-700">Why you might wait: </span>
                      {opportunity.why_wait}
                    </div>

                    {alternatives.length ? (
                      <div className="mt-4 border-t border-slate-200 pt-4">
                        <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                          {blocked ? "Windows you can still play" : "Alternatives"}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {alternatives.slice(0, 3).map((alternative) => (
                            <span key={alternativeLabel(alternative)} className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-600">
                              {alternativeLabel(alternative)}
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
            <div className="mt-4 text-xs text-slate-500">
              Updated {formatUpdated(opportunities.data_cutoff)} · recommendations are not personalized
            </div>
          </>
        )}
      </Panel>

      <Panel>
        <div className="mb-4">
          <h2 className="text-[18px] font-semibold text-slate-950">Your chips</h2>
          <p className="mt-1 text-[13px] text-slate-600">
            Your chip usage flags windows above that you can no longer play. It doesn&apos;t change how they&apos;re ranked.
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {chipCards.map((chip) => {
            const Icon = chip.icon;
            const available = chip.status === "available";
            return (
              <div key={chip.key} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-950">{chip.name}</div>
                    <div className="mt-1 text-xs text-slate-500">{chip.subtitle}</div>
                  </div>
                  <Icon className="h-5 w-5 text-violet-700" />
                </div>
                <div className={`mt-4 rounded-full border px-3 py-1 text-[11px] ${available ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-white text-slate-500"}`}>
                  {chipStatusLabel(chip)}
                </div>
              </div>
            );
          })}
        </div>
      </Panel>

      <Panel>
        <div className="mb-4">
          <h2 className="text-[18px] font-semibold text-slate-950">How opportunities are found</h2>
          <p className="mt-1 text-[13px] text-slate-600">
            Each chip has different evidence. There is no universal chip threshold.
          </p>
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          {methodology.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.name} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center gap-2 font-semibold text-slate-950">
                  <Icon className="h-4 w-4 text-violet-700" />
                  {item.name}
                </div>
                <p className="mt-2 text-sm leading-6 text-slate-600">{item.text}</p>
              </div>
            );
          })}
        </div>
      </Panel>

      <Panel>
        <div className="flex items-start gap-3">
          <CalendarClock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div>
            <h2 className="text-[18px] font-semibold text-slate-950">Timing can still change</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Fixture postponements, doubles, injuries and role changes can move these rankings. Treat the cards as evidence-backed windows to consider, then recheck near the deadline.
            </p>
          </div>
        </div>
      </Panel>
    </div>
  );
}
