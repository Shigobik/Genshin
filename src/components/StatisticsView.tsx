import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  AggregatedItemStat,
  BannerId,
  ComputedBannerStats,
} from '../types/wish';
import {
  BANNER_META,
  BANNER_ORDER,
  computeAllStatistics,
  formatConstellationOrRefinement,
  normalizeNameKey,
  supportsRateUpTracking,
} from '../utils/wishCalculator';
import { CatalogIcon, ItemMetaLine, SearchInput } from './UiControls';

interface StatisticsViewProps {
  bannerStats: Record<BannerId, ComputedBannerStats>;
}

type CategoryTab = 'char5' | 'weap5' | 'char4' | 'weap4';
type StatSort = 'count-desc' | 'name-asc';

const PRIMOGEMS_PER_PULL = 160;
const SESSION_SELECTED_ITEM_KEY = 'wish_tracker_stats_selected_item_v1';

const CATEGORY_TABS: ReadonlyArray<{
  key: CategoryTab;
  label: string;
  tone: 'gold' | 'purple';
}> = [
  { key: 'char5', label: 'Персонажи 5★', tone: 'gold' },
  { key: 'weap5', label: 'Оружие 5★', tone: 'gold' },
  { key: 'char4', label: 'Персонажи 4★', tone: 'purple' },
  { key: 'weap4', label: 'Оружие 4★', tone: 'purple' },
];

const BANNER_COLORS: Record<BannerId, string> = {
  character: '#fbbf24',
  weapon: '#38bdf8',
  standard: '#a78bfa',
  chronicled: '#34d399',
  beginner: '#94a3b8',
};

function formatInt(value: number): string {
  return Math.round(value).toLocaleString('ru-RU');
}

function readSessionSelectedId(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_SELECTED_ITEM_KEY);
  } catch {
    return null;
  }
}

export function StatisticsView({ bannerStats }: StatisticsViewProps) {
  const [activeTab, setActiveTab] = useState<CategoryTab>('char5');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<StatSort>('count-desc');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(() =>
    readSessionSelectedId()
  );
  const [hoveredBannerId, setHoveredBannerId] = useState<BannerId | null>(null);
  const [hoveredSummaryBannerId, setHoveredSummaryBannerId] =
    useState<BannerId | null>(null);
  const [listScrollbarWidth, setListScrollbarWidth] = useState(0);
  const listScrollRef = useRef<HTMLDivElement | null>(null);

  const summary = useMemo(() => computeAllStatistics(bannerStats), [bannerStats]);

  const totals = useMemo(() => {
    let char5 = 0;
    let weap5 = 0;
    let char4 = 0;
    let weap4 = 0;

    const perBannerRaw: Record<
      BannerId,
      { char5: number; weap5: number; char4: number; weap4: number }
    > = {
      character: { char5: 0, weap5: 0, char4: 0, weap4: 0 },
      weapon: { char5: 0, weap5: 0, char4: 0, weap4: 0 },
      standard: { char5: 0, weap5: 0, char4: 0, weap4: 0 },
      chronicled: { char5: 0, weap5: 0, char4: 0, weap4: 0 },
      beginner: { char5: 0, weap5: 0, char4: 0, weap4: 0 },
    };

    for (const entry of summary.items) {
      const isChar = entry.item.kind === 'character';
      const isFive = entry.item.rank === 5;
      if (isChar && isFive) char5 += entry.count;
      else if (!isChar && isFive) weap5 += entry.count;
      else if (isChar && !isFive) char4 += entry.count;
      else weap4 += entry.count;

      for (const id of BANNER_ORDER) {
        const count = entry.byBanner[id];
        if (!count) continue;
        if (isChar && isFive) perBannerRaw[id].char5 += count;
        else if (!isChar && isFive) perBannerRaw[id].weap5 += count;
        else if (isChar && !isFive) perBannerRaw[id].char4 += count;
        else perBannerRaw[id].weap4 += count;
      }
    }

    const byBanner = {} as Record<
      BannerId,
      {
        char5: number;
        weap5: number;
        char4: number;
        weap4: number;
        total5: number;
        total4: number;
        max5: number;
        max4: number;
      }
    >;

    for (const id of BANNER_ORDER) {
      const raw = perBannerRaw[id];
      byBanner[id] = {
        ...raw,
        total5: raw.char5 + raw.weap5,
        total4: raw.char4 + raw.weap4,
        max5: Math.max(1, raw.char5, raw.weap5),
        max4: Math.max(1, raw.char4, raw.weap4),
      };
    }

    const eventWins =
      bannerStats.character.win5050Wins + bannerStats.weapon.win5050Wins;
    const eventChecks =
      eventWins +
      bannerStats.character.win5050Losses +
      bannerStats.weapon.win5050Losses;
    const eventRate =
      eventChecks > 0 ? Math.round((eventWins / eventChecks) * 1000) / 10 : null;

    const total5 = char5 + weap5;
    const total4 = char4 + weap4;
    const max5 = Math.max(1, char5, weap5);
    const max4 = Math.max(1, char4, weap4);

    return {
      primogems: summary.totalPulls * PRIMOGEMS_PER_PULL,
      char5,
      weap5,
      char4,
      weap4,
      total5,
      total4,
      max5,
      max4,
      byBanner,
      eventRate,
    };
  }, [summary, bannerStats]);

  const filteredItems = useMemo(() => {
    const q = normalizeNameKey(search);
    const list = summary.items.filter((entry) => {
      if (activeTab === 'char5' && (entry.item.kind !== 'character' || entry.item.rank !== 5)) {
        return false;
      }
      if (activeTab === 'weap5' && (entry.item.kind !== 'weapon' || entry.item.rank !== 5)) {
        return false;
      }
      if (activeTab === 'char4' && (entry.item.kind !== 'character' || entry.item.rank !== 4)) {
        return false;
      }
      if (activeTab === 'weap4' && (entry.item.kind !== 'weapon' || entry.item.rank !== 4)) {
        return false;
      }
      if (!q) return true;
      return (
        normalizeNameKey(entry.item.name).includes(q) ||
        Boolean(entry.item.route && normalizeNameKey(entry.item.route).includes(q))
      );
    });

    const sortFn = (a: AggregatedItemStat, b: AggregatedItemStat) => {
      if (sortBy === 'name-asc') {
        return a.item.name.localeCompare(b.item.name, 'ru');
      }
      return b.count - a.count || a.item.name.localeCompare(b.item.name, 'ru');
    };

    return [...list].sort(sortFn);
  }, [summary.items, activeTab, search, sortBy]);

  // Set default selection once from the first item in active tab if nothing is selected yet,
  // and keep the user's selection across tab switches during the session.
  useEffect(() => {
    const stillExists =
      selectedItemId !== null &&
      summary.items.some((entry) => entry.item.id === selectedItemId);

    if (stillExists) return;

    const fallback = filteredItems[0] ?? summary.items[0] ?? null;
    if (fallback) {
      setSelectedItemId(fallback.item.id);
    } else if (selectedItemId !== null) {
      setSelectedItemId(null);
    }
  }, [selectedItemId, summary.items, filteredItems]);

  useEffect(() => {
    try {
      if (selectedItemId) {
        window.sessionStorage.setItem(SESSION_SELECTED_ITEM_KEY, selectedItemId);
      } else {
        window.sessionStorage.removeItem(SESSION_SELECTED_ITEM_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, [selectedItemId]);

  const activeSelectedItem = useMemo(() => {
    if (selectedItemId) {
      const found = summary.items.find((entry) => entry.item.id === selectedItemId);
      if (found) return found;
    }
    return filteredItems[0] ?? summary.items[0] ?? null;
  }, [selectedItemId, summary.items, filteredItems]);

  const itemDonutSegments = useMemo(() => {
    const total = activeSelectedItem?.count ?? 0;
    const radius = 50;
    const circumference = 2 * Math.PI * radius;
    let offsetAcc = 0;

    return BANNER_ORDER.map((id) => {
      const count = activeSelectedItem?.byBanner[id] ?? 0;
      const pct = total > 0 ? Math.round((count / total) * 1000) / 10 : 0;
      const rawLength = total > 0 ? (count / total) * circumference : 0;
      const gap = count > 0 && count < total ? 2.5 : 0;
      const length = Math.max(0, rawLength - gap);
      const seg = {
        id,
        count,
        pct,
        color: BANNER_COLORS[id],
        dasharray: `${length} ${circumference}`,
        dashoffset: -offsetAcc,
      };
      offsetAcc += rawLength;
      return seg;
    });
  }, [activeSelectedItem]);

  useLayoutEffect(() => {
    const el = listScrollRef.current;
    if (!el || filteredItems.length === 0) {
      setListScrollbarWidth(0);
      return;
    }

    const updateWidth = () => {
      setListScrollbarWidth(Math.max(0, el.offsetWidth - el.clientWidth));
    };

    updateWidth();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [filteredItems.length, activeTab]);

  const activeChartTotals = hoveredSummaryBannerId
    ? totals.byBanner[hoveredSummaryBannerId]
    : totals;

  const rarityPanels = [
    {
      key: 'rarity5',
      title: '5★ выпадения',
      total: activeChartTotals.total5,
      maxCount: activeChartTotals.max5,
      barClass: 'bg-accent',
      textClass: 'text-accent-hover',
      bars: [
        { key: 'char5', label: 'Персонажи', count: activeChartTotals.char5 },
        { key: 'weap5', label: 'Оружие', count: activeChartTotals.weap5 },
      ],
    },
    {
      key: 'rarity4',
      title: '4★ выпадения',
      total: activeChartTotals.total4,
      maxCount: activeChartTotals.max4,
      barClass: 'bg-purple-400',
      textClass: 'text-rarity-4',
      bars: [
        { key: 'char4', label: 'Персонажи', count: activeChartTotals.char4 },
        { key: 'weap4', label: 'Оружие', count: activeChartTotals.weap4 },
      ],
    },
  ];

  const activeDonutFocus = hoveredBannerId
    ? itemDonutSegments.find((s) => s.id === hoveredBannerId) ?? null
    : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
      {/* Left Half: Top Two Rarity Cards + Banner Summary + Selected Item */}
      <div className="space-y-5">
        {/* Block 1A & 1B: Two Separate Rarity Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {rarityPanels.map((panel) => (
            <section
              key={panel.key}
              className="rounded-xl bg-surface border border-line overflow-hidden flex flex-col"
            >
              <div className="px-5 py-3.5 border-b border-line bg-surface-sub flex items-center justify-between gap-2">
                <h2 className={`text-sm font-semibold ${panel.textClass}`}>
                  {panel.title}
                </h2>
                <span className="text-xs font-mono-nums text-ink-muted">
                  Всего: {formatInt(panel.total)}
                </span>
              </div>

              <div className="px-5 pt-4 pb-4 flex-1 flex flex-col justify-end">
                <div className="relative h-52 grid grid-cols-2 gap-4 items-end border-b border-line">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[78%] flex flex-col justify-between"
                  >
                    <div className="border-t border-dashed border-line/60" />
                    <div className="border-t border-dashed border-line/60" />
                    <div />
                  </div>

                  {panel.bars.map((bar) => {
                    const heightPct =
                      bar.count > 0
                        ? Math.max(8, Math.round((bar.count / panel.maxCount) * 78))
                        : 3;
                    const sharePct =
                      panel.total > 0
                        ? Math.round((bar.count / panel.total) * 1000) / 10
                        : 0;

                    return (
                      <div
                        key={bar.key}
                        className="relative z-10 h-full flex flex-col items-center justify-end gap-1.5"
                      >
                        <span
                          className={`text-sm font-bold font-mono-nums leading-none ${panel.textClass}`}
                        >
                          {formatInt(bar.count)}
                        </span>
                        <div
                          className={`w-full max-w-[78px] rounded-t-md transition-all duration-300 flex items-center justify-center ${
                            bar.count > 0 ? panel.barClass : 'bg-control'
                          }`}
                          style={{ height: `${heightPct}%` }}
                        >
                          {bar.count > 0 && heightPct >= 18 && (
                            <span className="text-xs sm:text-sm font-bold tracking-wide tabular-nums text-canvas/45 select-none leading-none">
                              {sharePct}%
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-4 pt-3 text-center">
                  {panel.bars.map((bar) => (
                    <span
                      key={bar.key}
                      className={`text-[11px] sm:text-xs font-medium leading-tight ${panel.textClass}`}
                    >
                      {bar.label}
                    </span>
                  ))}
                </div>
              </div>
            </section>
          ))}
        </div>

        {/* Block 2: Banner Summary (4 Columns, No Click Navigation) */}
        <section className="rounded-xl bg-surface border border-line overflow-hidden">
          <div className="px-5 py-3.5 border-b border-line bg-surface-sub flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">Сводка по баннерам</h2>
            <div className="flex items-center gap-2.5 text-xs font-mono-nums">
              <span className="text-ink-muted">
                Круток: {formatInt(summary.totalPulls)}
              </span>
              <span aria-hidden="true" className="text-ink-subtle">
                ·
              </span>
              <span className="font-semibold text-sky-400">
                Камни истока: {formatInt(totals.primogems)}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-line bg-surface-sub/60 text-xs font-medium text-ink-muted">
                  <th className="py-2.5 px-5">Баннер</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">5★</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">4★</th>
                  <th className="py-2.5 px-5 text-right whitespace-nowrap">Победы</th>
                </tr>
              </thead>
              <tbody
                className="divide-y divide-line/80"
                onMouseLeave={() => setHoveredSummaryBannerId(null)}
              >
                {BANNER_ORDER.map((id) => {
                  const stat = bannerStats[id];
                  const hasRateUp = supportsRateUpTracking(id);
                  return (
                    <tr
                      key={id}
                      onMouseEnter={() => setHoveredSummaryBannerId(id)}
                      className={`transition-colors ${
                        hoveredSummaryBannerId === id
                          ? 'bg-surface-hover'
                          : 'hover:bg-surface-hover/70'
                      }`}
                    >
                      <td className="py-2.5 px-5 font-medium text-ink truncate max-w-[220px]">
                        <span className="hidden sm:inline">{BANNER_META[id].title}</span>
                        <span className="sm:hidden">{BANNER_META[id].shortTitle}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-nums text-accent-hover">
                        {stat.count5}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-nums text-rarity-4">
                        {stat.count4}
                      </td>
                      <td className="py-2.5 px-5 text-right font-mono-nums whitespace-nowrap">
                        {hasRateUp && stat.win5050Rate !== null ? (
                          <span className="text-emerald-300">{stat.win5050Rate}%</span>
                        ) : (
                          <span className="text-ink-subtle">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}

                <tr
                  className="bg-surface-sub font-semibold"
                  onMouseEnter={() => setHoveredSummaryBannerId(null)}
                >
                  <td className="py-2.5 px-5 text-ink">Итого</td>
                  <td className="py-2.5 px-3 text-right font-mono-nums text-accent-hover">
                    {summary.total5}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-nums text-rarity-4">
                    {summary.total4}
                  </td>
                  <td className="py-2.5 px-5 text-right font-mono-nums whitespace-nowrap">
                    {totals.eventRate !== null ? (
                      <span className="text-emerald-300">{totals.eventRate}%</span>
                    ) : (
                      <span className="text-ink-subtle font-normal">—</span>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Block 3: Selected Item Banner Breakdown (Donut Chart) */}
        <section className="rounded-xl bg-surface border border-line overflow-hidden">
          {activeSelectedItem ? (
            <>
              <div className="px-5 py-3 border-b border-line bg-surface-sub flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <CatalogIcon item={activeSelectedItem.item} size="sm" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-ink truncate">
                      {activeSelectedItem.item.name}
                    </div>
                    <ItemMetaLine item={activeSelectedItem.item} size="xs" />
                  </div>
                </div>

                <span className="font-mono-nums text-xs font-medium text-ink-soft whitespace-nowrap shrink-0">
                  {formatConstellationOrRefinement(
                    activeSelectedItem.item.kind,
                    activeSelectedItem.count
                  )}
                </span>
              </div>

              <div className="px-5 py-6 sm:px-6 sm:py-[25px] flex flex-col sm:flex-row items-center gap-6 sm:gap-7">
                {/* Donut Chart */}
                <div className="relative w-44 h-44 sm:w-52 sm:h-52 shrink-0 flex items-center justify-center">
                  <svg viewBox="0 0 128 128" className="w-full h-full -rotate-90">
                    <circle
                      cx="64"
                      cy="64"
                      r="50"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="15"
                      className="text-canvas"
                    />
                    {itemDonutSegments.map((seg) =>
                      seg.count > 0 ? (
                        <circle
                          key={seg.id}
                          cx="64"
                          cy="64"
                          r="50"
                          fill="none"
                          stroke={seg.color}
                          strokeWidth={hoveredBannerId === seg.id ? 18 : 15}
                          strokeDasharray={seg.dasharray}
                          strokeDashoffset={seg.dashoffset}
                          className="transition-all duration-150"
                          opacity={
                            hoveredBannerId && hoveredBannerId !== seg.id ? 0.35 : 1
                          }
                          onMouseEnter={() => setHoveredBannerId(seg.id)}
                          onMouseLeave={() => setHoveredBannerId(null)}
                        />
                      ) : null
                    )}
                  </svg>

                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
                    <span className="text-xl font-bold font-mono-nums text-ink leading-tight">
                      {activeDonutFocus
                        ? activeDonutFocus.count
                        : activeSelectedItem.count}
                    </span>
                    <span className="text-xs text-ink-muted truncate max-w-[110px]">
                      {activeDonutFocus
                        ? BANNER_META[activeDonutFocus.id].shortTitle
                        : 'выпадений'}
                    </span>
                  </div>
                </div>

                {/* 5 Banners Count Breakdown */}
                <div className="flex-1 w-full min-w-0 divide-y divide-line/60">
                  {itemDonutSegments.map((seg) => {
                    const isEmpty = seg.count === 0;
                    const isDimmedByHover =
                      hoveredBannerId !== null && hoveredBannerId !== seg.id;

                    return (
                      <div
                        key={seg.id}
                        onMouseEnter={() => {
                          if (!isEmpty) setHoveredBannerId(seg.id);
                        }}
                        onMouseLeave={() => {
                          if (!isEmpty) setHoveredBannerId(null);
                        }}
                        className={`py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-xs sm:text-[13px] transition-opacity ${
                          isEmpty
                            ? 'opacity-55'
                            : isDimmedByHover
                              ? 'opacity-50'
                              : 'opacity-100'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            aria-hidden="true"
                            className={`w-2.5 h-2.5 rounded-xs shrink-0 ${
                              isEmpty ? 'opacity-40' : ''
                            }`}
                            style={{ backgroundColor: seg.color }}
                          />
                          <span
                            className={`truncate ${
                              isEmpty ? 'text-ink-subtle' : 'text-ink-soft'
                            }`}
                          >
                            {BANNER_META[seg.id].title}
                          </span>
                        </div>

                        <div className="flex items-center gap-3 font-mono-nums shrink-0">
                          <span
                            className={`text-xs w-11 text-right ${
                              isEmpty ? 'text-ink-subtle' : 'text-ink-muted'
                            }`}
                          >
                            {!isEmpty ? `${seg.pct}%` : '—'}
                          </span>
                          <span
                            className={`w-7 text-right ${
                              !isEmpty
                                ? 'font-semibold text-ink'
                                : 'font-normal text-ink-subtle'
                            }`}
                          >
                            {seg.count}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="p-8 text-center text-xs text-ink-subtle">
              Добавьте или импортируйте крутки, чтобы увидеть распределение предмета по баннерам
            </div>
          )}
        </section>
      </div>

      {/* Right Half: Matched exactly to Left Column height on desktop */}
      <div className="lg:relative">
        <section className="lg:absolute lg:inset-0 rounded-xl bg-surface border border-line overflow-hidden flex flex-col">
          {/* 4 Full-Width Browser-Style Tabs */}
          <div
            className="grid grid-cols-2 sm:grid-cols-4 bg-canvas/50 shrink-0"
            role="tablist"
            aria-label="Категории круток"
          >
            {CATEGORY_TABS.map((tabItem, idx) => {
              const active = activeTab === tabItem.key;
              const isLast = idx === CATEGORY_TABS.length - 1;
              const activeText =
                tabItem.tone === 'gold' ? 'text-accent-hover' : 'text-rarity-4';
              const inactiveText =
                tabItem.tone === 'gold'
                  ? 'text-accent-hover/65 hover:text-accent-hover'
                  : 'text-rarity-4/65 hover:text-rarity-4';
              const topBarColor =
                tabItem.tone === 'gold' ? 'bg-accent' : 'bg-purple-400';

              return (
                <button
                  key={tabItem.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tabItem.key)}
                  className={`relative h-12 px-3 text-xs font-semibold whitespace-nowrap transition-colors flex items-center justify-center cursor-pointer border-b ${
                    !isLast ? 'sm:border-r sm:border-r-line' : ''
                  } odd:border-r odd:border-r-line sm:odd:border-r ${
                    idx % 2 === 1 ? 'sm:border-r' : ''
                  } ${isLast ? 'sm:border-r-0 odd:border-r-0' : ''} ${
                    active
                      ? `bg-surface border-b-line sm:border-b-transparent ${activeText}`
                      : `bg-surface-sub/90 border-b-line hover:bg-surface-hover ${inactiveText}`
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] ${topBarColor}`}
                    />
                  )}
                  {tabItem.label}
                </button>
              );
            })}
          </div>

          {/* Search on Left (standard SearchInput), Sort Filters on Right */}
          <div className="px-4 py-3 border-b border-line flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Поиск..."
            />

            <div
              className="inline-flex items-center gap-1 p-1 h-10 rounded-lg bg-canvas border border-line shrink-0 self-start sm:self-auto"
              role="group"
              aria-label="Сортировка"
            >
              <button
                type="button"
                onClick={() => setSortBy('count-desc')}
                className={`h-full px-3 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  sortBy === 'count-desc'
                    ? 'bg-control text-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                По количеству
              </button>
              <button
                type="button"
                onClick={() => setSortBy('name-asc')}
                className={`h-full px-3 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  sortBy === 'name-asc'
                    ? 'bg-control text-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                По алфавиту
              </button>
            </div>
          </div>

          {/* 2-Column Header */}
          <div
            className="pl-5 py-2.5 border-b border-line bg-surface-sub flex items-center justify-between gap-3 text-xs font-medium text-ink-muted shrink-0"
            style={{ paddingRight: `${20 + listScrollbarWidth}px` }}
          >
            <span>
              {activeTab === 'char5' || activeTab === 'char4' ? 'Персонаж' : 'Оружие'}
            </span>
            <span>Количество</span>
          </div>

          {/* Scrollable Item List (clicking selects item for Block 3 on the left) */}
          {filteredItems.length === 0 ? (
            <div className="flex-1 p-12 flex items-center justify-center text-center text-xs text-ink-subtle">
              Нет записей в этой категории
            </div>
          ) : (
            <div
              ref={listScrollRef}
              className="divide-y divide-line/70 flex-1 min-h-0 max-h-[540px] lg:max-h-none overflow-y-auto"
            >
              {filteredItems.map((entry) => {
                const isSelected = activeSelectedItem?.item.id === entry.item.id;
                return (
                  <button
                    key={entry.item.id}
                    type="button"
                    onClick={() => {
                      setHoveredBannerId(null);
                      setSelectedItemId(entry.item.id);
                    }}
                    className={`w-full px-5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-surface-active/80'
                        : 'hover:bg-surface-hover'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <CatalogIcon item={entry.item} size="sm" />
                      <div className="min-w-0">
                        <div
                          className={`text-sm font-medium truncate ${
                            isSelected ? 'text-accent-text' : 'text-ink'
                          }`}
                        >
                          {entry.item.name}
                        </div>
                        <ItemMetaLine item={entry.item} size="xs" />
                      </div>
                    </div>

                    <span className="font-mono-nums text-xs font-medium text-ink-soft whitespace-nowrap shrink-0 text-right">
                      {formatConstellationOrRefinement(entry.item.kind, entry.count)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
