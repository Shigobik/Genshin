import { useMemo, useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import type { BannerDropResult, BannerId, ComputedBannerStats } from '../types/wish';
import { BANNER_META } from '../utils/wishCalculator';
import {
  computeWishForecast,
  PRIMOS_PER_PULL,
  type ForecastBannerId,
  type ForecastPityMode,
} from '../utils/wishForecast';
import {
  GameCurrencyIcon,
  ModalCloseButton,
  NumberInput,
  OutcomeBadge,
  SegmentedToggle,
  Tooltip,
  useBodyScrollLock,
  type GameCurrencyType,
} from './UiControls';

interface ForecastModalProps {
  open: boolean;
  activeBannerId: BannerId;
  bannerStats: Record<BannerId, ComputedBannerStats>;
  onClose: () => void;
}

type RateUpMode = 'loss' | 'win';

const MAX_TIMELINE_CYCLES = 16;
const MAX_GOAL_TARGET = 15;

interface TimelineSegment {
  key: string;
  index: number;
  endPull: number;
  length: number;
  existingPct: number;
  addedPct: number;
  inGoal: boolean;
  topValue: number;
  topMuted: boolean;
  outcome: BannerDropResult | null;
}

function getOutcomeLabel(outcome: BannerDropResult): string {
  if (outcome === 'win') return 'Победа';
  if (outcome === 'loss') return 'Проигрыш';
  return 'Гарант';
}

function getOutcomeTextClass(outcome: BannerDropResult): string {
  if (outcome === 'win') return 'text-emerald-300';
  if (outcome === 'loss') return 'text-rose-300';
  return 'text-accent-hover';
}

export function ForecastModal({
  open,
  activeBannerId,
  bannerStats,
  onClose,
}: ForecastModalProps) {
  const [primosInput, setPrimosInput] = useState<string>('');
  const [fatesInput, setFatesInput] = useState<string>('');
  const [pityMode, setPityMode] = useState<ForecastPityMode>('soft');
  const [rateUpMode, setRateUpMode] = useState<RateUpMode>('loss');
  const [goalInput, setGoalInput] = useState<string>('0');

  useBodyScrollLock(open);

  const targetBanner: ForecastBannerId =
    activeBannerId === 'beginner' ? 'character' : activeBannerId;
  const targetMeta = BANNER_META[targetBanner];
  const fateIconType: GameCurrencyType =
    targetBanner === 'standard' ? 'acquaint' : 'intertwined';
  const fateLabel =
    fateIconType === 'acquaint'
      ? 'Судьбоносные встречи'
      : 'Переплетающиеся судьбы';

  const primogems = useMemo(() => {
    const num = Number(primosInput.trim());
    return Number.isFinite(num) && num > 0 ? Math.floor(num) : 0;
  }, [primosInput]);

  const fates = useMemo(() => {
    const num = Number(fatesInput.trim());
    return Number.isFinite(num) && num > 0 ? Math.floor(num) : 0;
  }, [fatesInput]);

  const pullsFromPrimos = Math.floor(primogems / PRIMOS_PER_PULL);
  const primosFromFates = fates * PRIMOS_PER_PULL;

  const goalTarget5Star = useMemo(() => {
    const num = Number(goalInput.trim());
    if (!Number.isFinite(num) || num <= 0) return 0;
    return Math.min(MAX_GOAL_TARGET, Math.floor(num));
  }, [goalInput]);

  const forecast = useMemo(
    () =>
      computeWishForecast({
        bannerId: targetBanner,
        stat: bannerStats[targetBanner],
        primogems,
        fates,
        pityMode,
        wins5050: rateUpMode === 'win',
        goalTarget5Star,
      }),
    [targetBanner, bannerStats, primogems, fates, pityMode, rateUpMode, goalTarget5Star]
  );

  const hasGoal = forecast.goalTarget5Star > 0;

  const pityOptions = useMemo(
    () =>
      [
        { key: 'soft' as const, label: `Гарант ${targetMeta.softPity5}` },
        { key: 'hard' as const, label: `Гарант ${targetMeta.hardPity5}` },
      ] as const,
    [targetMeta.softPity5, targetMeta.hardPity5]
  );

  const rateUpOptions = useMemo(
    () =>
      [
        {
          key: 'loss' as const,
          label: 'Проигрыш',
          activeClassName: 'bg-rose-500/15 text-rose-300',
        },
        {
          key: 'win' as const,
          label: 'Победа',
          activeClassName: 'bg-emerald-500/15 text-emerald-300',
        },
      ] as const,
    []
  );

  const showSegmentedTimeline =
    forecast.cycles.length > 0 && forecast.cycles.length <= MAX_TIMELINE_CYCLES;

  const display5Star = forecast.total5Star;

  const fiveStarTooltip =
    forecast.hasRateUp && forecast.total5Star > 0 ? (
      <div className="text-left min-w-[148px] space-y-1 font-normal">
        <div className="flex items-center justify-between gap-4 font-medium text-ink">
          <span>Всего 5★</span>
          <span className="font-mono-nums font-semibold text-accent-hover">
            {forecast.total5Star}
          </span>
        </div>
        <div className="border-t border-line pt-1 space-y-0.5">
          <div className="flex items-center justify-between gap-4">
            <span className="text-ink-muted">Ивентовых</span>
            <span className="font-mono-nums font-semibold text-emerald-300">
              {forecast.featured5Star}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-ink-muted">Стандартных</span>
            <span
              className={`font-mono-nums font-semibold ${
                forecast.standard5Star > 0 ? 'text-rose-300' : 'text-ink-muted'
              }`}
            >
              {forecast.standard5Star}
            </span>
          </div>
        </div>
      </div>
    ) : (
      `Всего 5★: ${forecast.total5Star}`
    );

  const segments = useMemo<TimelineSegment[]>(() => {
    const tailOutcome: BannerDropResult | null = forecast.hasRateUp
      ? forecast.endingGuaranteed
        ? 'guaranteed'
        : forecast.wins5050
          ? 'win'
          : 'loss'
      : null;

    if (!showSegmentedTimeline) {
      const length = Math.max(1, forecast.pityThreshold);
      const addedPct = Math.min(100, (forecast.endingPity5 / length) * 100);
      return [
        {
          key: 'active-cycle',
          index: 0,
          endPull: length,
          length,
          existingPct: 0,
          addedPct,
          inGoal: hasGoal,
          topValue: forecast.endingPity5,
          topMuted: false,
          outcome: tailOutcome,
        },
      ];
    }

    return forecast.cycles.map((c) => ({
      key: `c-${c.index}`,
      index: c.index,
      endPull: c.endPull,
      length: c.length,
      existingPct: c.existingPct,
      addedPct: c.addedPct,
      inGoal: c.inGoal,
      topValue: c.topValue,
      topMuted: c.topMuted,
      outcome: forecast.hasRateUp ? c.outcome : null,
    }));
  }, [forecast, showSegmentedTimeline, hasGoal]);

  const stepGoal = (delta: number) => {
    const next = Math.max(0, Math.min(MAX_GOAL_TARGET, goalTarget5Star + delta));
    setGoalInput(String(next));
  };

  const hasInputsToClear = Boolean(primosInput || fatesInput || goalTarget5Star > 0);

  const handleClearInputs = () => {
    setPrimosInput('');
    setFatesInput('');
    setGoalInput('0');
  };

  const last5Outcome = useMemo<BannerDropResult | null>(() => {
    if (!forecast.hasRateUp) return null;
    const stat = bannerStats[targetBanner];
    if (!stat || !Array.isArray(stat.rows)) return null;
    for (let i = stat.rows.length - 1; i >= 0; i--) {
      const row = stat.rows[i];
      if (row.item.rank === 5 && row.bannerResult) {
        return row.bannerResult;
      }
    }
    return null;
  }, [forecast.hasRateUp, bannerStats, targetBanner]);

  const leftColorClass =
    last5Outcome === 'win'
      ? 'text-emerald-300'
      : last5Outcome === 'loss'
        ? 'text-rose-300'
        : last5Outcome === 'guaranteed'
          ? 'text-accent-hover'
          : 'text-ink-muted';

  const rightOutcome: BannerDropResult | null = forecast.hasRateUp
    ? forecast.endingGuaranteed
      ? 'guaranteed'
      : rateUpMode === 'win'
        ? 'win'
        : 'loss'
    : null;

  const rightColorClass = rightOutcome
    ? getOutcomeTextClass(rightOutcome)
    : 'text-accent-hover';

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs overflow-y-auto flex items-start sm:items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Прогноз круток"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-xl bg-surface border border-line shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink">Прогноз круток</h2>
            <p className="text-xs text-ink-muted mt-0.5 font-mono-nums truncate">
              {targetMeta.title} · {forecast.currentPity5}/{targetMeta.hardPity5}
              {forecast.hasRateUp
                ? ` · ${forecast.currentGuaranteed ? 'Гарант' : '50/50'}`
                : ''}
            </p>
          </div>
          <ModalCloseButton onClick={onClose} />
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Inputs */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5 min-w-0">
              <label className="block space-y-1.5">
                <span className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
                  <GameCurrencyIcon type="primogem" size="xs" />
                  <span className="truncate">Камни истока</span>
                </span>
                <NumberInput
                  min={0}
                  max={9999999}
                  value={primosInput}
                  onValueChange={(val) => setPrimosInput(val.replace(/[^\d]/g, ''))}
                  placeholder="0"
                  widthClassName="w-full"
                />
              </label>
              <div className="flex items-center justify-end gap-1.5 text-xs font-mono-nums font-semibold text-accent-hover pt-0.5">
                <GameCurrencyIcon type={fateIconType} size="xs" />
                <span>{pullsFromPrimos}</span>
                {forecast.leftoverPrimos > 0 && (
                  <Tooltip
                    content={
                      <div className="text-left min-w-[152px] space-y-0.5 font-normal">
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-ink-muted">Остаток камней</span>
                          <span className="font-mono-nums font-semibold text-ink">
                            {forecast.leftoverPrimos}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-ink-muted">До ещё 1 крутки</span>
                          <span className="font-mono-nums font-semibold text-accent-hover">
                            {PRIMOS_PER_PULL - forecast.leftoverPrimos}
                          </span>
                        </div>
                      </div>
                    }
                  >
                    <span className="inline-flex items-center gap-1 text-ink-subtle font-normal cursor-default">
                      (+{forecast.leftoverPrimos})
                    </span>
                  </Tooltip>
                )}
              </div>
            </div>

            <div className="space-y-1.5 min-w-0">
              <label className="block space-y-1.5">
                <span className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
                  <GameCurrencyIcon type={fateIconType} size="xs" />
                  <span className="truncate">{fateLabel}</span>
                </span>
                <NumberInput
                  min={0}
                  max={99999}
                  value={fatesInput}
                  onValueChange={(val) => setFatesInput(val.replace(/[^\d]/g, ''))}
                  placeholder="0"
                  widthClassName="w-full"
                />
              </label>
              <div className="flex items-center justify-end gap-1.5 text-xs font-mono-nums font-semibold text-ink-soft pt-0.5">
                <GameCurrencyIcon type="primogem" size="xs" />
                <span>{primosFromFates}</span>
              </div>
            </div>
          </div>

          {/* Filter toggles */}
          <div
            className={`grid gap-3 ${
              forecast.hasRateUp ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
            }`}
          >
            <SegmentedToggle
              size="md"
              surface="modal"
              fullWidth
              ariaLabel="Порог гаранта"
              value={pityMode}
              onChange={setPityMode}
              options={pityOptions}
            />

            {forecast.hasRateUp && (
              <SegmentedToggle
                size="md"
                surface="modal"
                fullWidth
                ariaLabel="Исход 50/50"
                value={rateUpMode}
                onChange={setRateUpMode}
                options={rateUpOptions}
              />
            )}
          </div>

          {/* Goal stepper */}
          <div className="flex items-center justify-end gap-2.5">
            <span className="text-xs font-medium text-ink-muted whitespace-nowrap">
              Цель 5★
            </span>
            <div className="h-10 inline-flex items-center rounded-lg bg-canvas border border-line overflow-hidden">
              <button
                type="button"
                onClick={() => stepGoal(-1)}
                disabled={goalTarget5Star <= 0}
                aria-label="Уменьшить цель"
                className="w-9 h-full inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-control transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={MAX_GOAL_TARGET}
                value={goalInput}
                onChange={(e) => {
                  const digits = e.target.value.replace(/[^\d]/g, '');
                  if (!digits) {
                    setGoalInput('0');
                    return;
                  }
                  const clamped = Math.min(MAX_GOAL_TARGET, Number(digits));
                  setGoalInput(String(clamped));
                }}
                aria-label="Количество желаемых 5★"
                className="w-10 h-full bg-transparent text-center font-mono-nums text-sm font-semibold text-sky-300 focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <button
                type="button"
                onClick={() => stepGoal(1)}
                disabled={goalTarget5Star >= MAX_GOAL_TARGET}
                aria-label="Увеличить цель"
                className="w-9 h-full inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-control transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Single Forecast Block */}
          <div className="rounded-xl bg-canvas border border-line p-4 space-y-3.5">
            {/* Summary counters + optional goal deficit */}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 min-h-6 font-mono-nums">
              <div className="flex items-center gap-5">
                <Tooltip content="Минимум наград 4★">
                  <div className="whitespace-nowrap">
                    <span className="text-xs text-ink-muted mr-1.5">4★</span>
                    <span className="text-base font-semibold text-rarity-4">
                      {forecast.total4Star}
                    </span>
                  </div>
                </Tooltip>

                <Tooltip content={fiveStarTooltip}>
                  <div className="whitespace-nowrap">
                    <span className="text-xs text-ink-muted mr-1.5">5★</span>
                    <span className="text-base font-semibold text-accent-hover">
                      {display5Star}
                    </span>
                  </div>
                </Tooltip>
              </div>

              {hasGoal && (
                <div className="flex items-center gap-2 text-xs font-semibold whitespace-nowrap">
                  {forecast.goalMissingPulls > 0 ? (
                    <>
                      <span className="font-sans font-medium text-ink-muted">
                        Не хватает:
                      </span>
                      <span className="inline-flex items-center gap-1 text-sky-300">
                        <GameCurrencyIcon type={fateIconType} size="xs" />
                        <span>{forecast.goalMissingPulls}</span>
                      </span>
                      <span className="text-ink-subtle" aria-hidden="true">
                        ·
                      </span>
                      <span className="inline-flex items-center gap-1 text-ink-soft">
                        <GameCurrencyIcon type="primogem" size="xs" />
                        <span>{forecast.goalMissingPrimos}</span>
                      </span>
                    </>
                  ) : (
                    <span className="font-sans text-emerald-300">
                      Хватает
                      {forecast.goalSurplusPulls > 0 && (
                        <span className="font-mono-nums font-normal text-ink-muted ml-1.5">
                          (+{forecast.goalSurplusPulls})
                        </span>
                      )}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Segmented timeline with optional synchronized blue goal bar */}
            <div className="pt-3 border-t border-line">
              <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1.5">
                {/* Row 1: Top pull numbers above every segment */}
                <div aria-hidden="true" />
                <div className="flex items-end gap-[3px] min-w-0">
                  {segments.map((seg) => {
                    const topTooltip =
                      seg.index === 0 ? (
                        `В текущем цикле: ${seg.topValue}`
                      ) : seg.topMuted ? (
                        `Порог гаранта: ${seg.endPull}`
                      ) : seg.topValue < seg.endPull ? (
                        <div className="text-left min-w-[150px] space-y-0.5 font-normal">
                          <div className="flex items-center justify-between gap-4">
                            <span className="text-ink-muted">Достижимо сейчас</span>
                            <span className="font-mono-nums font-semibold text-accent-hover">
                              {seg.topValue}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-4">
                            <span className="text-ink-muted">Порог гаранта</span>
                            <span className="font-mono-nums font-semibold text-ink">
                              {seg.endPull}
                            </span>
                          </div>
                        </div>
                      ) : seg.index <= forecast.total5Star ? (
                        `${seg.index}-я 5★ на ${seg.topValue} крутке`
                      ) : (
                        `Рубеж ${seg.index}-й 5★: ${seg.topValue}`
                      );

                    return (
                      <div
                        key={seg.key}
                        className="flex justify-center min-w-0"
                        style={{ flexGrow: seg.length, flexBasis: 0 }}
                      >
                        <Tooltip content={topTooltip}>
                          <span
                            className={`font-mono-nums text-xs font-semibold leading-none select-none cursor-default ${
                              seg.topMuted ? 'text-ink-muted' : 'text-accent-hover'
                            }`}
                          >
                            {seg.topValue}
                          </span>
                        </Tooltip>
                      </div>
                    );
                  })}
                </div>
                <div aria-hidden="true" />

                {/* Row 2: Left pity, single or merged dual bar, right pulls left */}
                <Tooltip content="Откручено с последней 5★">
                  <span
                    className={`font-mono-nums text-sm font-semibold leading-none select-none cursor-default ${leftColorClass}`}
                  >
                    {forecast.currentPity5}
                  </span>
                </Tooltip>

                <div className="flex flex-col justify-center gap-[3px] h-[23px] min-w-0">
                  {/* Top track: Current resources (gold) */}
                  <div className="flex items-stretch gap-[3px] min-w-0">
                    {segments.map((seg, idx) => {
                      const isFirst = idx === 0;
                      const isLast = idx === segments.length - 1;
                      const radiusClass = hasGoal
                        ? `${isFirst ? 'rounded-tl-full' : ''} ${
                            isLast ? 'rounded-tr-full' : ''
                          }`.trim()
                        : `${isFirst ? 'rounded-l-full' : ''} ${
                            isLast ? 'rounded-r-full' : ''
                          }`.trim();

                      return (
                        <div
                          key={seg.key}
                          aria-label={
                            seg.outcome
                              ? `${seg.topValue} круток · ${getOutcomeLabel(seg.outcome)}`
                              : `${seg.topValue} круток`
                          }
                          className={`h-2.5 bg-control border border-line/60 overflow-hidden flex min-w-0 ${radiusClass}`}
                          style={{ flexGrow: seg.length, flexBasis: 0 }}
                        >
                          {seg.existingPct > 0 && (
                            <div
                              className={`h-full transition-all duration-200 ${
                                forecast.totalPulls > 0 ? 'bg-accent/45' : 'bg-accent/90'
                              }`}
                              style={{ width: `${seg.existingPct}%` }}
                            />
                          )}
                          {seg.addedPct > 0 && (
                            <div
                              className="h-full bg-accent transition-all duration-200"
                              style={{ width: `${seg.addedPct}%` }}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Bottom track: Target 5★ goal (sky blue) */}
                  {hasGoal && (
                    <div className="flex items-stretch gap-[3px] min-w-0">
                      {segments.map((seg, idx) => {
                        const isFirst = idx === 0;
                        const isLast = idx === segments.length - 1;
                        const radiusClass = `${isFirst ? 'rounded-bl-full' : ''} ${
                          isLast ? 'rounded-br-full' : ''
                        }`.trim();

                        return (
                          <div
                            key={seg.key}
                            className={`h-2.5 bg-control border border-line/60 overflow-hidden flex min-w-0 ${radiusClass}`}
                            style={{ flexGrow: seg.length, flexBasis: 0 }}
                          >
                            {seg.inGoal && (
                              <div className="h-full w-full bg-sky-400 transition-all duration-200" />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <Tooltip
                  content={
                    <div className="text-left min-w-[154px] space-y-1 font-normal">
                      <div className="text-ink-muted pb-1 border-b border-line font-medium">
                        До следующей 5★
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-ink-muted">Круток</span>
                        <span className={`font-mono-nums font-semibold ${rightColorClass}`}>
                          {forecast.pullsToNext5Star}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-ink-muted">Камней истока</span>
                        <span className="font-mono-nums font-semibold text-ink">
                          {forecast.primosToNext5Star}
                        </span>
                      </div>
                    </div>
                  }
                >
                  <span
                    className={`font-mono-nums text-sm font-semibold leading-none text-right select-none cursor-default ${rightColorClass}`}
                  >
                    {forecast.pullsToNext5Star}
                  </span>
                </Tooltip>

                {/* Row 3: Reserved height for standardized 'Гарант' badge row */}
                {forecast.hasRateUp && (
                  <>
                    <div aria-hidden="true" />
                    <div className="flex items-center gap-[3px] h-[18px] min-w-0">
                      {segments.map((seg) => (
                        <div
                          key={seg.key}
                          className="flex justify-center min-w-0"
                          style={{ flexGrow: seg.length, flexBasis: 0 }}
                        >
                          {seg.outcome === 'guaranteed' ? (
                            <OutcomeBadge result="guaranteed" />
                          ) : null}
                        </div>
                      ))}
                    </div>
                    <div aria-hidden="true" />
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-line bg-surface-sub flex items-center justify-end">
          <button
            type="button"
            disabled={!hasInputsToClear}
            onClick={handleClearInputs}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-control text-ink-soft hover:bg-control-hover hover:text-ink transition-colors disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Очистить поля</span>
          </button>
        </div>
      </div>
    </div>
  );
}
