export interface LoyaltyMilestoneItem {
  id?: string;
  title: string;
  threshold_paise: number;
  unlocked?: boolean;
}

export interface LoyaltyProgressInput {
  active_cycle?: {
    eligible_spend_paise: number;
    days_remaining?: number;
  } | null;
  next_milestone?: {
    title: string;
    threshold_paise: number;
    remaining_paise?: number;
  } | null;
  milestones?: LoyaltyMilestoneItem[];
}

export function resolveLoyaltyProgress(
  loyalty: LoyaltyProgressInput | null | undefined,
  fallbackThresholdPaise = 1000000
) {
  const currentSpend = loyalty?.active_cycle?.eligible_spend_paise ?? 0;
  const sortedMilestones = [...(loyalty?.milestones ?? [])].sort(
    (a, b) => a.threshold_paise - b.threshold_paise
  );

  // Advance target to the first unreached milestone (Milestone 1 -> Milestone 2 -> ...)
  const nextFromList = sortedMilestones.find((m) => currentSpend < m.threshold_paise) ?? null;
  const nextMilestone = loyalty?.next_milestone ?? (
    nextFromList
      ? {
          title: nextFromList.title,
          threshold_paise: nextFromList.threshold_paise,
          remaining_paise: Math.max(0, nextFromList.threshold_paise - currentSpend),
        }
      : null
  );

  const highestMilestone =
    sortedMilestones.length > 0 ? sortedMilestones[sortedMilestones.length - 1] : null;

  const targetThreshold =
    nextMilestone?.threshold_paise ?? highestMilestone?.threshold_paise ?? fallbackThresholdPaise;

  const pct =
    targetThreshold > 0 ? Math.min(100, Math.round((currentSpend / targetThreshold) * 100)) : 0;

  const remainingPaise = nextMilestone
    ? Math.max(0, nextMilestone.threshold_paise - currentSpend)
    : 0;

  const milestoneIndex = nextMilestone
    ? sortedMilestones.findIndex((m) => m.threshold_paise === nextMilestone.threshold_paise)
    : -1;

  return {
    currentSpend,
    targetThreshold,
    pct,
    nextMilestone,
    remainingPaise,
    milestoneNumber: milestoneIndex >= 0 ? milestoneIndex + 1 : null,
    totalMilestones: sortedMilestones.length,
    allUnlocked: sortedMilestones.length > 0 && !nextMilestone,
  };
}
