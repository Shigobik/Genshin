import type { BannerDropResult, BannerId, ComputedBannerStats } from '../types/wish';
import { BANNER_META, supportsRateUpTracking } from './wishCalculator';

export const PRIMOS_PER_PULL = 160;

export type ForecastBannerId = Exclude<BannerId, 'beginner'>;
export type ForecastPityMode = 'soft' | 'hard';
export type ForecastGoalKind = 'featured' | 'any';

export interface ForecastMilestone {
  index: number; // 1-based 5★ drop number
  atPull: number; // cumulative position along [0 .. totalSpanPulls]
  outcome: BannerDropResult;
}

export interface ForecastTimelineCycle {
  index: number; // 1-based cycle number
  startPull: number;
  endPull: number;
  length: number;
  outcome: BannerDropResult;
  existingPct: number;
  addedPct: number;
  inGoal: boolean;
  topValue: number;
  topMuted: boolean;
}

export interface WishForecastResult {
  bannerId: ForecastBannerId;
  hasRateUp: boolean;
  isWeaponBanner: boolean;
  softPity5: number;
  hardPity5: number;
  pityThreshold: number;
  wins5050: boolean;
  primogems: number;
  fates: number;
  leftoverPrimos: number;
  totalPulls: number;
  currentPity5: number;
  currentPity4: number;
  currentGuaranteed: boolean;
  total5Star: number;
  featured5Star: number;
  standard5Star: number;
  total4Star: number;
  endingPity5: number;
  endingGuaranteed: boolean;
  pullsToNext5Star: number;
  primosToNext5Star: number;
  totalSpanPulls: number;
  milestones: ForecastMilestone[];
  goalTarget5Star: number;
  goalKind: ForecastGoalKind;
  goalCyclesCount: number;
  goalTotalPullsFromNow: number;
  goalMissingPulls: number;
  goalMissingPrimos: number;
  goalSurplusPulls: number;
  cycles: ForecastTimelineCycle[];
}

export function computeWishForecast(params: {
  bannerId: ForecastBannerId;
  stat: ComputedBannerStats;
  primogems: number;
  fates: number;
  pityMode: ForecastPityMode;
  wins5050: boolean;
  goalTarget5Star?: number;
  goalKind?: ForecastGoalKind;
}): WishForecastResult {
  const {
    bannerId,
    stat,
    primogems,
    fates,
    pityMode,
    wins5050,
    goalTarget5Star = 0,
    goalKind = 'featured',
  } = params;
  const meta = BANNER_META[bannerId];
  const hasRateUp = supportsRateUpTracking(bannerId);
  const pityThreshold = pityMode === 'soft' ? meta.softPity5 : meta.hardPity5;

  const safePrimos = Math.max(0, Math.floor(Number.isFinite(primogems) ? primogems : 0));
  const safeFates = Math.max(0, Math.floor(Number.isFinite(fates) ? fates : 0));
  const pullsFromPrimos = Math.floor(safePrimos / PRIMOS_PER_PULL);
  const leftoverPrimos = safePrimos % PRIMOS_PER_PULL;
  const totalPulls = safeFates + pullsFromPrimos;

  const safeGoalTarget = Math.max(
    0,
    Math.min(15, Math.floor(Number.isFinite(goalTarget5Star) ? goalTarget5Star : 0))
  );
  const effectiveGoalKind: ForecastGoalKind = hasRateUp ? goalKind : 'any';

  const currentPity5 = Math.max(0, stat.pity5Now);
  const currentPity4 = Math.max(0, stat.pity4Now);
  const currentGuaranteed = hasRateUp ? stat.nextIsGuaranteed : false;

  let pity5 = currentPity5;
  let guaranteed = currentGuaranteed;
  let total5Star = 0;
  let featured5Star = 0;
  let standard5Star = 0;
  let spentPulls = 0;
  const milestones: ForecastMilestone[] = [];

  let remainingPulls = totalPulls;
  while (remainingPulls > 0) {
    const needed = Math.max(1, pityThreshold - pity5);
    if (remainingPulls >= needed) {
      remainingPulls -= needed;
      spentPulls += needed;
      pity5 = 0;
      total5Star += 1;

      let outcome: BannerDropResult = 'win';
      if (!hasRateUp) {
        featured5Star += 1;
        outcome = 'win';
      } else if (guaranteed) {
        featured5Star += 1;
        guaranteed = false;
        outcome = 'guaranteed';
      } else if (wins5050) {
        featured5Star += 1;
        outcome = 'win';
      } else {
        standard5Star += 1;
        guaranteed = true;
        outcome = 'loss';
      }

      milestones.push({
        index: total5Star,
        atPull: currentPity5 + spentPulls,
        outcome,
      });
    } else {
      pity5 += remainingPulls;
      spentPulls += remainingPulls;
      remainingPulls = 0;
    }
  }

  const total4Star = Math.floor((currentPity4 + totalPulls) / meta.hardPity4);
  const pullsToNext5Star = Math.max(1, pityThreshold - pity5);
  const totalSpanPulls = currentPity5 + totalPulls + pullsToNext5Star;

  // Compute goal cycles along the same deterministic 5★ sequence
  let goalCyclesCount = 0;
  let goalEndPull = currentPity5;
  if (safeGoalTarget > 0) {
    let simPity = currentPity5;
    let simGuaranteed = currentGuaranteed;
    let simEndPull = 0;
    let goalHits = 0;
    let cycleIdx = 0;

    while (goalHits < safeGoalTarget && cycleIdx < 40) {
      cycleIdx += 1;
      const needed = Math.max(1, pityThreshold - simPity);
      simEndPull = cycleIdx === 1 ? currentPity5 + needed : simEndPull + needed;
      simPity = 0;

      let outcome: BannerDropResult = 'win';
      if (!hasRateUp) {
        outcome = 'win';
      } else if (simGuaranteed) {
        simGuaranteed = false;
        outcome = 'guaranteed';
      } else if (wins5050) {
        outcome = 'win';
      } else {
        simGuaranteed = true;
        outcome = 'loss';
      }

      const countsForGoal =
        !hasRateUp ||
        effectiveGoalKind === 'any' ||
        outcome === 'win' ||
        outcome === 'guaranteed';

      if (countsForGoal) {
        goalHits += 1;
      }
    }

    goalCyclesCount = cycleIdx;
    goalEndPull = simEndPull;
  }

  const goalTotalPullsFromNow = Math.max(0, goalEndPull - currentPity5);
  const goalMissingPulls = Math.max(0, goalTotalPullsFromNow - totalPulls);
  const goalMissingPrimos = Math.max(
    0,
    goalMissingPulls * PRIMOS_PER_PULL - leftoverPrimos
  );
  const goalSurplusPulls = Math.max(0, totalPulls - goalTotalPullsFromNow);

  // Build synchronized timeline cycles up to max(resourceCycles, goalCycles)
  const resourceCyclesCount = milestones.length + 1;
  const totalCycles = Math.max(resourceCyclesCount, goalCyclesCount);
  const userTotalReach = currentPity5 + totalPulls;
  const cycles: ForecastTimelineCycle[] = [];

  if (totalCycles <= 32) {
    let simPity = currentPity5;
    let simGuaranteed = currentGuaranteed;
    let prevEnd = 0;

    for (let c = 1; c <= totalCycles; c++) {
      const needed = Math.max(1, pityThreshold - simPity);
      const startPull = prevEnd;
      const endPull = c === 1 ? currentPity5 + needed : prevEnd + needed;
      const length = Math.max(1, endPull - startPull);
      simPity = 0;

      let outcome: BannerDropResult = 'win';
      if (!hasRateUp) {
        outcome = 'win';
      } else if (simGuaranteed) {
        simGuaranteed = false;
        outcome = 'guaranteed';
      } else if (wins5050) {
        outcome = 'win';
      } else {
        simGuaranteed = true;
        outcome = 'loss';
      }

      const existingInSeg = c === 1 ? Math.min(length, currentPity5) : 0;
      const addedInSeg = Math.max(
        0,
        Math.min(endPull, userTotalReach) - Math.max(startPull, currentPity5)
      );
      const existingPct = (existingInSeg / length) * 100;
      const addedPct = (addedInSeg / length) * 100;

      const isUserPartialEnd =
        userTotalReach > startPull && userTotalReach < endPull;
      const showMutedDefault = c === 1 && totalPulls === 0;

      const topValue = showMutedDefault
        ? pityThreshold
        : isUserPartialEnd
          ? userTotalReach
          : endPull;

      cycles.push({
        index: c,
        startPull,
        endPull,
        length,
        outcome,
        existingPct,
        addedPct,
        inGoal: safeGoalTarget > 0 && c <= goalCyclesCount,
        topValue,
        topMuted: showMutedDefault,
      });

      prevEnd = endPull;
    }
  }

  return {
    bannerId,
    hasRateUp,
    isWeaponBanner: bannerId === 'weapon',
    softPity5: meta.softPity5,
    hardPity5: meta.hardPity5,
    pityThreshold,
    wins5050,
    primogems: safePrimos,
    fates: safeFates,
    leftoverPrimos,
    totalPulls,
    currentPity5,
    currentPity4,
    currentGuaranteed,
    total5Star,
    featured5Star,
    standard5Star,
    total4Star,
    endingPity5: pity5,
    endingGuaranteed: guaranteed,
    pullsToNext5Star,
    primosToNext5Star: Math.max(0, pullsToNext5Star * PRIMOS_PER_PULL - leftoverPrimos),
    totalSpanPulls,
    milestones,
    goalTarget5Star: safeGoalTarget,
    goalKind: effectiveGoalKind,
    goalCyclesCount,
    goalTotalPullsFromNow,
    goalMissingPulls,
    goalMissingPrimos,
    goalSurplusPulls,
    cycles,
  };
}
