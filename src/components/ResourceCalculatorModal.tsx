import { useEffect, useMemo, useRef, useState } from 'react';
import { Package, Search, X } from 'lucide-react';
import type { CatalogItem } from '../types/wish';
import { normalizeNameKey } from '../utils/wishCalculator';
import {
  CatalogIcon,
  ItemMetaLine,
  KindFilterToggle,
  ModalCloseButton,
  RankFilterToggle,
  useBodyScrollLock,
} from './UiControls';

interface ResourceCalculatorModalProps {
  open: boolean;
  catalog: CatalogItem[];
  frequentItems: CatalogItem[];
  onClose: () => void;
}

export function ResourceCalculatorModal({
  open,
  catalog,
  frequentItems,
  onClose,
}: ResourceCalculatorModalProps) {
  const [rankFilter, setRankFilter] = useState<'all' | 5 | 4>('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'character' | 'weapon'>('all');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [query, setQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);

  useBodyScrollLock(open);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);

  const catalogById = useMemo(() => {
    const map = new Map<string, CatalogItem>();
    for (const item of catalog) map.set(item.id, item);
    return map;
  }, [catalog]);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open || !justOpened) return;

    setDropdownOpen(false);
    setHighlightedIdx(0);
    setRankFilter('all');
    setKindFilter('all');
    setSelectedItemId('');
    setQuery('');
  }, [open]);

  const selectedItem = selectedItemId ? catalogById.get(selectedItemId) ?? null : null;

  const filteredOptions = useMemo(() => {
    const matchesFilters = (item: CatalogItem) => {
      if (rankFilter !== 'all' && item.rank !== rankFilter) return false;
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      return true;
    };

    const rawQuery =
      selectedItem && normalizeNameKey(query) === normalizeNameKey(selectedItem.name)
        ? ''
        : query;
    const q = normalizeNameKey(rawQuery);

    if (!q) {
      const topFreq = frequentItems.filter(matchesFilters).slice(0, 6);
      const freqIds = new Set(topFreq.map((i) => i.id));
      const rest = catalog
        .filter((i) => !freqIds.has(i.id) && matchesFilters(i))
        .slice(0, 40);
      return [...topFreq, ...rest];
    }

    const prefixMatches: CatalogItem[] = [];
    const substringMatches: CatalogItem[] = [];

    for (const item of catalog) {
      if (!matchesFilters(item)) continue;
      const nameNorm = normalizeNameKey(item.name);
      const routeNorm = item.route ? normalizeNameKey(item.route) : '';
      const aliasNorms = (item.aliases ?? []).map(normalizeNameKey);

      if (nameNorm.startsWith(q) || aliasNorms.some((a) => a.startsWith(q))) {
        prefixMatches.push(item);
      } else if (
        nameNorm.includes(q) ||
        routeNorm.includes(q) ||
        aliasNorms.some((a) => a.includes(q))
      ) {
        substringMatches.push(item);
      }
    }

    return [...prefixMatches, ...substringMatches].slice(0, 40);
  }, [catalog, frequentItems, query, selectedItem, rankFilter, kindFilter]);

  const handleSelectOption = (item: CatalogItem) => {
    setSelectedItemId(item.id);
    setQuery(item.name);
    setDropdownOpen(false);
    setHighlightedIdx(0);
  };

  const clearSelection = () => {
    setSelectedItemId('');
    setQuery('');
    setDropdownOpen(false);
    setHighlightedIdx(0);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs overflow-y-auto flex items-start sm:items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Калькулятор ресурсов"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-xl bg-surface border border-line shadow-2xl my-auto">
        {/* Header */}
        <div className="px-5 py-4 border-b border-line rounded-t-xl flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink">Калькулятор ресурсов</h2>
            <p className="text-xs text-ink-muted mt-0.5">Выберите персонажа или оружие</p>
          </div>
          <ModalCloseButton onClick={onClose} className="shrink-0" />
        </div>

        {/* Body */}
        <div className="p-5 space-y-3.5">
          {/* Selected Item Card Preview */}
          {selectedItem && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 flex items-center gap-3 ${
                selectedItem.rank === 5
                  ? 'bg-amber-500/[0.08] border-accent/40'
                  : 'bg-purple-500/[0.08] border-purple-400/35'
              }`}
            >
              <CatalogIcon item={selectedItem} size="md" />
              <div className="min-w-0 flex-1">
                <div
                  className={`text-sm font-medium truncate ${
                    selectedItem.rank === 5 ? 'text-accent-text' : 'text-rarity-4-text'
                  }`}
                >
                  {selectedItem.name}
                </div>
                <ItemMetaLine item={selectedItem} />
              </div>
            </div>
          )}

          {/* Filter Controls */}
          <div className="flex flex-wrap items-center justify-start gap-2.5">
            <RankFilterToggle
              surface="modal"
              value={rankFilter}
              onChange={(next) => {
                setRankFilter(next);
                setHighlightedIdx(0);
              }}
            />

            <KindFilterToggle
              surface="modal"
              value={kindFilter}
              onChange={(next) => {
                setKindFilter(next);
                setHighlightedIdx(0);
              }}
            />
          </div>

          {/* Searchable Dropdown */}
          <div className="relative">
            <div
              className={`h-11 rounded-lg bg-canvas border flex items-center gap-2 px-3 transition-colors ${
                dropdownOpen
                  ? 'border-accent/70'
                  : 'border-line hover:border-line-strong'
              }`}
            >
              {selectedItem ? (
                <CatalogIcon item={selectedItem} size="xs" />
              ) : (
                <Search className="w-4 h-4 text-ink-subtle shrink-0" />
              )}

              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onClick={() => {
                  setDropdownOpen(true);
                  setHighlightedIdx(0);
                }}
                onBlur={() => {
                  setDropdownOpen(false);
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setQuery(val);
                  if (
                    selectedItem &&
                    normalizeNameKey(val) !== normalizeNameKey(selectedItem.name)
                  ) {
                    setSelectedItemId('');
                  }
                  setDropdownOpen(true);
                  setHighlightedIdx(0);
                }}
                onKeyDown={(e) => {
                  if (!dropdownOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                    e.preventDefault();
                    setDropdownOpen(true);
                    return;
                  }
                  if (!dropdownOpen) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setHighlightedIdx((i) =>
                      filteredOptions.length > 0
                        ? Math.min(filteredOptions.length - 1, i + 1)
                        : 0
                    );
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setHighlightedIdx((i) => Math.max(0, i - 1));
                  } else if (e.key === 'Enter' && filteredOptions[highlightedIdx]) {
                    e.preventDefault();
                    handleSelectOption(filteredOptions[highlightedIdx]);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setDropdownOpen(false);
                  }
                }}
                placeholder="Персонаж или оружие..."
                className="w-full bg-transparent text-sm text-ink placeholder:text-ink-subtle focus:outline-none min-w-0"
              />

              {selectedItem && (
                <span
                  className={`text-xs font-mono-nums shrink-0 ${
                    selectedItem.rank === 5 ? 'text-accent-hover' : 'text-rarity-4'
                  }`}
                >
                  {selectedItem.rank}★
                </span>
              )}
            </div>

            {dropdownOpen && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-40 rounded-lg bg-surface-sub border border-line-strong shadow-2xl max-h-64 overflow-y-auto divide-y divide-line/60">
                {filteredOptions.map((item, idx) => {
                  const active = idx === highlightedIdx || item.id === selectedItemId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectOption(item);
                      }}
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      className={`w-full px-3 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                        active ? 'bg-surface-active' : 'hover:bg-surface-hover'
                      }`}
                    >
                      <CatalogIcon item={item} size="sm" />
                      <span className="text-sm font-medium text-ink truncate flex-1">
                        {item.name}
                      </span>
                      <span className="text-xs font-mono-nums shrink-0 flex items-center gap-1.5">
                        {item.rank === 5 && item.isStandard && (
                          <span className="text-[11px] text-ink-muted">Стандарт</span>
                        )}
                        <span
                          className={item.rank === 5 ? 'text-accent-hover' : 'text-rarity-4'}
                        >
                          {item.rank}★
                        </span>
                      </span>
                    </button>
                  );
                })}

                {filteredOptions.length === 0 && (
                  <div className="p-3 text-center">
                    <div className="text-xs text-ink-muted">
                      Ничего не найдено по «{query}»
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-line bg-surface-sub rounded-b-xl flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium bg-control text-ink-soft hover:bg-control-hover cursor-pointer"
          >
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
}