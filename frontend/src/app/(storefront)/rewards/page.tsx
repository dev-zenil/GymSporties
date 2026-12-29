"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Award, CheckCircle2, Clock, Gift, Lock } from "lucide-react";
import { StorefrontShell } from "@/components/storefront-shell";
import { LoadingScreen } from "@/components/loading-screen";
import { apiFetch } from "@/lib/api";
import { formatDateShort, formatINR } from "@/lib/format";
import { useCustomerAuth } from "@/lib/use-customer-auth";

interface LoyaltyPayload {
  has_started_cycle: boolean;
  active_cycle: {
    id: string;
    cycle_number: number;
    start_date: string;
    end_date: string;
    days_remaining: number;
    eligible_spend_paise: number;
  } | null;
  next_milestone: {
    title: string;
    threshold_paise: number;
    remaining_paise: number;
  } | null;
  milestones: Array<{
    id: string;
    title: string;
    threshold_paise: number;
    unlocked: boolean;
    rewards: Array<{
      reward_definition_id: string;
      customer_reward_id: string | null;
      title: string;
      description: string | null;
      reward_type: string;
      status: string;
      expires_at: string | null;
    }>;
  }>;
  prior_cycles: Array<{
    id: string;
    cycle_number: number;
    start_date: string;
    end_date: string;
    eligible_spend_paise: number;
    status: string;
  }>;
}

export default function RewardsPage() {
  const { profile, loading: authLoading } = useCustomerAuth();
  const [data, setData] = useState<LoyaltyPayload | null>(null);
  const [claimBanner, setClaimBanner] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<LoyaltyPayload>("/api/me/loyalty");
      setData(res);
    } catch {
      setData(null);
    }
  }, []);

  useEffect(() => {
    if (profile) {
      queueMicrotask(() => {
        void load();
      });
    }
  }, [profile, load]);

  const handleRequestRedemption = async (customerRewardId: string) => {
    setClaimBanner(null);
    const res = await apiFetch<{ claim_code: string }>(`/api/me/rewards/${customerRewardId}/request`, {
      method: "POST",
    });
    setClaimBanner(`Redemption requested! Show claim code ${res.claim_code} at the POS counter.`);
    await load();
  };

  return (
    <StorefrontShell>
      <div className="mx-auto max-w-[1280px] px-4 sm:px-8 py-6 sm:py-10 space-y-6">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#FFB70F]">
            Loyalty Milestones
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white mt-1">
            365-Day Loyalty &amp; Rewards
          </h1>
        </div>

        {claimBanner && (
          <div className="p-3.5 rounded-[8px] border border-[var(--gs-success)] bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)] text-sm font-semibold">
            {claimBanner}
          </div>
        )}

        {authLoading ? (
          <LoadingScreen fullScreen={false} label="Loading rewards..." />
        ) : !profile ? (
          <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-8 text-center space-y-3">
            <Award className="w-8 h-8 mx-auto text-[var(--gs-primary)]" />
            <p className="font-display font-semibold">Sign in to view your 365-day progress & unlock rewards</p>
            <Link
              href="/login?next=/rewards"
              className="inline-flex items-center px-4 py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-sm font-semibold"
            >
              Sign in with Mobile
            </Link>
          </div>
        ) : !data ? (
          <LoadingScreen fullScreen={false} label="Loading cycle data..." />
        ) : (
          <div className="space-y-6">
            {/* Cycle Summary */}
            <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-5 space-y-3">
              {data.active_cycle ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--gs-primary)]">
                      Cycle #{data.active_cycle.cycle_number} ({formatDateShort(data.active_cycle.start_date)} – {formatDateShort(data.active_cycle.end_date)})
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[4px] bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)] text-xs font-semibold font-mono-num">
                      <Clock className="w-3.5 h-3.5" />
                      {data.active_cycle.days_remaining} days left
                    </span>
                  </div>
                  <div className="flex items-baseline gap-3">
                    <span className="font-display text-3xl font-bold font-mono-num">
                      {formatINR(data.active_cycle.eligible_spend_paise)}
                    </span>
                    {data.next_milestone && (
                      <span className="text-sm text-[var(--gs-on-surface-variant)] font-mono-num">
                        / {formatINR(data.next_milestone.threshold_paise)} next milestone
                      </span>
                    )}
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[var(--gs-surface-container)] overflow-hidden border border-[var(--gs-outline-variant)]">
                    <div
                      className="h-full bg-[var(--gs-primary)]"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (data.active_cycle.eligible_spend_paise /
                              Math.max(1, data.next_milestone?.threshold_paise || data.active_cycle.eligible_spend_paise || 1)) *
                              100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </>
              ) : (
                <div className="space-y-1">
                  <h2 className="font-display font-bold text-base">Cycle starts on your first product purchase</h2>
                  <p className="text-xs text-[var(--gs-on-surface-variant)]">
                    Complete your first supplement order at our store counter to begin your 365-day reward clock.
                  </p>
                </div>
              )}
            </div>

            {/* Milestones Timeline */}
            <div className="space-y-3">
              <h2 className="font-display text-lg font-bold">Milestone Reward Timeline</h2>
              {data.milestones.map((ms) => (
                <div
                  key={ms.id}
                  className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {ms.unlocked ? (
                        <CheckCircle2 className="w-4 h-4 text-[var(--gs-success)]" />
                      ) : (
                        <Lock className="w-4 h-4 text-[var(--gs-on-surface-variant)]" />
                      )}
                      <h3 className="font-display font-bold text-sm">{ms.title}</h3>
                    </div>
                    <span className="font-mono-num text-xs font-semibold px-2 py-0.5 rounded-[4px] bg-[var(--gs-surface-low)] border border-[var(--gs-outline-variant)]">
                      {formatINR(ms.threshold_paise)}
                    </span>
                  </div>

                  <div className="space-y-2 pl-6">
                    {ms.rewards.map((rw) => (
                      <div
                        key={rw.reward_definition_id}
                        className="rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <Gift className="w-3.5 h-3.5 text-[var(--gs-secondary)]" />
                            <span className="text-sm font-semibold">{rw.title}</span>
                          </div>
                          {rw.description && (
                            <p className="text-xs text-[var(--gs-on-surface-variant)]">{rw.description}</p>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-[4px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)]">
                            {rw.status}
                          </span>
                          {rw.status === "UNLOCKED" && rw.customer_reward_id && (
                            <button
                              type="button"
                              onClick={() => handleRequestRedemption(rw.customer_reward_id!)}
                              className="px-3 py-1.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
                            >
                              Request Redemption
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {/* Prior Cycles */}
            {data.prior_cycles.length > 0 && (
              <div className="space-y-2">
                <h2 className="font-display text-base font-bold">Prior 365-Day Cycles</h2>
                <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] divide-y divide-[var(--gs-outline-variant)]">
                  {data.prior_cycles.map((cy) => (
                    <div key={cy.id} className="p-3.5 flex items-center justify-between text-xs">
                      <span>
                        Cycle #{cy.cycle_number} · {formatDateShort(cy.start_date)} – {formatDateShort(cy.end_date)}
                      </span>
                      <span className="font-mono-num font-semibold">{formatINR(cy.eligible_spend_paise)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </StorefrontShell>
  );
}
