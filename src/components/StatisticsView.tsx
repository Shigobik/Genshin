import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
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
} from '../utils/wishCalculator';
import { CatalogIcon } from './CatalogIcon';

interface StatisticsViewProps {
  bannerStats: Record<BannerId, ComputedBannerStats>;
  onSelectBanner: (bannerId: BannerId) => void;
}

type StatSort = 'count-desc' | 'name-asc';

export function StatisticsView({ bannerStats, onSelectBanner }: StatisticsViewProps) {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<StatSort>('count-desc');
  const [selectedStat, setSelectedStat] = useState<AggregatedItemStat | null>(null);

  const summary = useMemo(() => computeAllStatistics(bannerStats), [bannerStats]);

  const categories = useMemo(() => {
    const q = normalizeNameKey(search);
    const filtered = summary.items.filter((entry) => {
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

    const char4 = filtered
      .filter((e) => e.item.kind === 'character' && e.item.rank === 4)
      .sort(sortFn);
    const char5 = filtered
      .filter((e) => e.item.kind === 'character' && e.item.rank === 5)
      .sort(sortFn);
    const weap4 = filtered
      .filter((e) => e.item.kind === 'weapon' && e.item.rank === 4)
      .sort(sortFn);
    const weap5 = filtered
      .filter((e) => e.item.kind === 'weapon' && e.item.rank === 5)
      .sort(sortFn);

    return [
      {
        key: 'char4',
        title: 'Персонажи 4★',
        totalDrops: char4.reduce((acc, e) => acc + e.count, 0),
        rankClass: 'text-purple-300',
        rows: char4,
      },
      {
        key: 'char5',
        title: 'Персонажи 5★',
        totalDrops: char5.reduce((acc, e) => acc + e.count, 0),
        rankClass: 'text-amber-300',
        rows: char5,
      },
      {
        key: 'weap4',
        title: 'Оружие 4★',
        totalDrops: weap4.reduce((acc, e) => acc + e.count, 0),
        rankClass: 'text-purple-300',
        rows: weap4,
      },
      {
        key: 'weap5',
        title: 'Оружие 5★',
        totalDrops: weap5.reduce((acc, e) => acc + e.count, 0),
        rankClass: 'text-amber-300',
        rows: weap5,
      },
    ];
  }, [summary.items, search, sortBy]);

  return (
    <div className="space-y-6">
      {/* Banner Totals Matrix (replaces "Кол-во в банерах") */}
      <section className="rounded-xl bg-[#121927] border border-[#1E293B] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E293B] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              Сводка по всем баннерам
            </h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Все показатели рассчитываются автоматически из вашей истории выпадений
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-[#94A3B8] font-mono-nums">
            <span>Всего круток: {summary.totalPulls}</span>
            <span aria-hidden="true">·</span>
            <span>
              Средний 5★: {summary.avgPity5 !== null ? `${summary.avgPity5}` : '—'}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#1E293B] bg-[#0E1522] text-xs font-medium text-[#94A3B8]">
                <th className="py-3 px-5">Баннер</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">4★ дропы</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">5★ дропы</th>
                <th className="py-3 px-4 text-right whitespace-nowrap hidden sm:table-cell">
                  Средний 5★
                </th>
                <th className="py-3 px-5 text-right whitespace-nowrap">Всего круток</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E293B]/80">
              {BANNER_ORDER.map((id) => {
                const stat = bannerStats[id];
                return (
                  <tr
                    key={id}
                    onClick={() => onSelectBanner(id)}
                    className="hover:bg-[#172031] transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-5 font-medium text-[#F1F5F9]">
                      {BANNER_META[id].title}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-nums text-purple-300">
                      {stat.count4}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-nums text-amber-300">
                      {stat.count5}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-nums text-[#94A3B8] hidden sm:table-cell">
                      {stat.avgPity5 !== null ? stat.avgPity5 : '—'}
                    </td>
                    <td className="py-3 px-5 text-right font-mono-nums text-[#E2E8F0]">
                      {stat.totalPulls}
                    </td>
                  </tr>
                );
              })}
              <tr className="bg-[#0E1522] font-semibold">
                <td className="py-3 px-5 text-[#F1F5F9]">Всего по аккаунту</td>
                <td className="py-3 px-4 text-right font-mono-nums text-purple-300">
                  {summary.total4}
                </td>
                <td className="py-3 px-4 text-right font-mono-nums text-amber-300">
                  {summary.total5}
                </td>
                <td className="py-3 px-4 text-right font-mono-nums text-[#CBD5E1] hidden sm:table-cell">
                  {summary.avgPity5 !== null ? summary.avgPity5 : '—'}
                </td>
                <td className="py-3 px-5 text-right font-mono-nums text-[#F1F5F9]">
                  {summary.totalPulls}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Filter & Sort Toolbar for 4 tables */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Найти персонажа или оружие в статистике..."
            className="w-full h-10 pl-10 pr-3 rounded-lg bg-[#121927] border border-[#1E293B] text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-amber-400/70"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#121927] border border-[#1E293B] self-start">
          <button
            type="button"
            onClick={() => setSortBy('count-desc')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
              sortBy === 'count-desc'
                ? 'bg-[#1E293B] text-[#F1F5F9]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            По количеству
          </button>
          <button
            type="button"
            onClick={() => setSortBy('name-asc')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
              sortBy === 'name-asc'
                ? 'bg-[#1E293B] text-[#F1F5F9]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            По алфавиту
          </button>
        </div>
      </div>

      {/* 4 Frequency Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {categories.map((cat) => (
          <section
            key={cat.key}
            className="rounded-xl bg-[#121927] border border-[#1E293B] overflow-hidden flex flex-col"
          >
            <div className="px-4 py-3 border-b border-[#1E293B] bg-[#0E1522] flex items-center justify-between">
              <h3 className={`text-sm font-semibold ${cat.rankClass}`}>{cat.title}</h3>
              <span className="font-mono-nums text-xs text-[#94A3B8]">
                Уникальных: {cat.rows.length} · Всего: {cat.totalDrops}
              </span>
            </div>

            {cat.rows.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#64748B]">
                Нет записей в этой категории
              </div>
            ) : (
              <div className="divide-y divide-[#1E293B]/70 max-h-[460px] overflow-y-auto">
                {cat.rows.map((entry) => (
                  <button
                    key={entry.item.id}
                    type="button"
                    onClick={() => setSelectedStat(entry)}
                    className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#172031] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <CatalogIcon item={entry.item} size="sm" />
                      <span className="text-sm font-medium text-[#F1F5F9] truncate">
                        {entry.item.name}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 font-mono-nums text-xs">
                      <span className="text-[#94A3B8]">
                        {formatConstellationOrRefinement(entry.item.kind, entry.count)}
                      </span>
                      <span className="text-sm font-semibold text-[#F1F5F9] w-7 text-right">
                        {entry.count}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>

      {/* Item Drop History Modal */}
      {selectedStat && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`История выпадений: ${selectedStat.item.name}`}
        >
          <div className="w-full max-w-lg rounded-xl bg-[#121927] border border-[#1E293B] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-5 py-4 border-b border-[#1E293B] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <CatalogIcon item={selectedStat.item} size="md" />
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-[#F1F5F9] truncate">
                    {selectedStat.item.name}
                  </h3>
                  <div className="text-xs text-[#94A3B8] font-mono-nums">
                    Выпало: {selectedStat.count} ·{' '}
                    {formatConstellationOrRefinement(selectedStat.item.kind, selectedStat.count)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStat(null)}
                aria-label="Закрыть"
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1E293B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto divide-y divide-[#1E293B]/80">
              {selectedStat.drops.map((d, idx) => (
                <div
                  key={d.dropId}
                  className="py-2.5 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono-nums text-xs text-[#64748B] w-6">
                      #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectBanner(d.bannerId);
                        setSelectedStat(null);
                      }}
                      className="text-[#E2E8F0] hover:text-amber-300 truncate cursor-pointer text-left"
                    >
                      {BANNER_META[d.bannerId].title}
                    </button>
                  </div>
                  <div className="font-mono-nums text-xs text-[#94A3B8] shrink-0">
                    Гарант <strong className="text-[#F1F5F9]">{d.pityCount}</strong> · Крутка{' '}
                    {d.totalPull}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
