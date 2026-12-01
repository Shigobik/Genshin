import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Plus, Search, X } from 'lucide-react';
import type {
  BannerId,
  CatalogItem,
  ComputedBannerStats,
  ComputedDropRow,
} from '../types/wish';
import { BANNER_META, normalizeNameKey } from '../utils/wishCalculator';
import {
  CatalogIcon,
  ItemMetaLine,
  KindFilterToggle,
  NumberInput,
  RankFilterToggle,
  SplitActionButton,
  Tooltip,
  useBodyScrollLock,
} from './UiControls';

interface StagedDrop {
  key: string;
  item: CatalogItem;
  mode: 'ten' | 'single';
  pos?: number; // 1..10 when mode === 'ten'
}

interface ComputedStagedDrop extends StagedDrop {
  step: number;
  pityCount: number;
  hardLimit: number;
  totalPullAfter: number;
}

interface AddDropModalProps {
  open: boolean;
  initialBannerId: BannerId;
  editingRow: ComputedDropRow | null;
  bannerStats: Record<BannerId, ComputedBannerStats>;
  catalog: CatalogItem[];
  frequentItems: CatalogItem[];
  showRecentDrops?: boolean;
  onSave: (payload: {
    editId?: string;
    bannerId: BannerId;
    items: Array<{ itemId: string; step: number; note?: string }>;
    nextEmptyPulls?: number;
  }) => void;
  onOpenCreateCustom: (initialName: string) => void;
  onClose: () => void;
}

function makeKey(): string {
  return `st_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function AddDropModal({
  open,
  initialBannerId,
  editingRow,
  bannerStats,
  catalog,
  frequentItems,
  showRecentDrops = true,
  onSave,
  onOpenCreateCustom,
  onClose,
}: AddDropModalProps) {
  const [rankFilter, setRankFilter] = useState<'all' | 5 | 4>('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'character' | 'weapon'>('all');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [query, setQuery] = useState('');
  const [pullInput, setPullInput] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [stagedRows, setStagedRows] = useState<StagedDrop[]>([]);
  const [stageError, setStageError] = useState<string | null>(null);

  useBodyScrollLock(open);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const numberInputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);

  const bannerId: BannerId = editingRow ? editingRow.bannerId : initialBannerId;
  const bannerMeta = BANNER_META[bannerId];
  const activeStat = bannerStats[bannerId];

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
    setStageError(null);
    setStagedRows([]);
    setRankFilter('all');
    setKindFilter('all');

    if (editingRow) {
      setSelectedItemId(editingRow.itemId);
      setQuery(editingRow.item.name);
      setPullInput(String(editingRow.step));
    } else {
      setSelectedItemId('');
      setQuery('');
      setPullInput('');
    }
  }, [open, editingRow]);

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

  const recentBannerDrops = useMemo(() => {
    if (!activeStat?.rows || activeStat.rows.length === 0) return [];
    const uniqueRows: ComputedDropRow[] = [];
    const seenItemIds = new Set<string>();
    for (let i = activeStat.rows.length - 1; i >= 0; i--) {
      const row = activeStat.rows[i];
      if (seenItemIds.has(row.item.id)) continue;
      seenItemIds.add(row.item.id);
      uniqueRows.push(row);
      if (uniqueRows.length >= 5) break;
    }
    return uniqueRows;
  }, [activeStat]);

  const clearTopInputs = () => {
    setSelectedItemId('');
    setQuery('');
    setPullInput('');
    setStageError(null);
    setHighlightedIdx(0);
    setDropdownOpen(false);
  };

  const handleSelectOption = (item: CatalogItem) => {
    setSelectedItemId(item.id);
    setQuery(item.name);
    setDropdownOpen(false);
    setStageError(null);
    setHighlightedIdx(0);
    window.requestAnimationFrame(() => {
      numberInputRef.current?.focus();
      numberInputRef.current?.select();
    });
  };

  // Validate and build a StagedDrop from current top row inputs
  const parseTopDraft = ():
    | { ok: true; draft: StagedDrop }
    | { ok: false; error: string } => {
    if (!selectedItem) {
      return { ok: false, error: 'Сначала выберите персонажа или оружие из списка' };
    }

    const trimmedNum = pullInput.trim();
    const numeric = trimmedNum === '' ? 0 : Number(trimmedNum);

    if (!Number.isFinite(numeric) || numeric < 0 || !Number.isInteger(numeric)) {
      return { ok: false, error: 'Введите целое число от 1 до 10 (или 0 для одиночной)' };
    }

    if (numeric === 0) {
      if (stagedRows.some((r) => r.mode === 'ten')) {
        return {
          ok: false,
          error: 'Для второго дропа из этой десятки укажите его номер от 1 до 10',
        };
      }
      return {
        ok: true,
        draft: {
          key: makeKey(),
          item: selectedItem,
          mode: 'single',
        },
      };
    }

    if (numeric > 10) {
      return {
        ok: false,
        error: 'Для десятки укажите номер от 1 до 10 (или 0 / пусто для одиночной)',
      };
    }

    if (stagedRows.some((r) => r.mode === 'single')) {
      return {
        ok: false,
        error: 'Одиночные крутки и десятку лучше сохранять отдельно',
      };
    }

    if (stagedRows.some((r) => r.mode === 'ten' && r.pos === numeric)) {
      return {
        ok: false,
        error: `Позиция ${numeric} в этой десятке уже занята`,
      };
    }

    return {
      ok: true,
      draft: {
        key: makeKey(),
        item: selectedItem,
        mode: 'ten',
        pos: numeric,
      },
    };
  };

  const handleStageCurrentRow = () => {
    const parsed = parseTopDraft();
    if (!parsed.ok) {
      setStageError(parsed.error);
      return;
    }
    setStagedRows((prev) => [...prev, parsed.draft]);
    clearTopInputs();
  };

  const handleRemoveStaged = (key: string) => {
    setStagedRows((prev) => prev.filter((r) => r.key !== key));
    setStageError(null);
  };

  // Compute simulated cards + final banner counters from stagedRows
  const simulation = useMemo(() => {
    if (editingRow || stagedRows.length === 0) {
      return {
        cards: [] as ComputedStagedDrop[],
        nextEmptyPulls: activeStat?.emptyPulls ?? 0,
        finalTotal: activeStat?.totalPulls ?? 0,
        finalPity4: activeStat?.pity4Now ?? 0,
        finalPity5: activeStat?.pity5Now ?? 0,
      };
    }

    const totalNow = activeStat?.totalPulls ?? 0;
    const emptyNow = activeStat?.emptyPulls ?? 0;
    const pity4Now = activeStat?.pity4Now ?? 0;
    const pity5Now = activeStat?.pity5Now ?? 0;

    let runningTotal = totalNow - emptyNow;
    let last4Total = totalNow - pity4Now;
    let last5Total = totalNow - pity5Now;

    const isTenBatch = stagedRows[0].mode === 'ten';

    if (isTenBatch) {
      const sorted = [...stagedRows].sort((a, b) => (a.pos ?? 1) - (b.pos ?? 1));
      const cards: ComputedStagedDrop[] = sorted.map((row, idx) => {
        const pos = row.pos ?? 1;
        const prevPos = sorted[idx - 1]?.pos ?? 0;
        const step = idx === 0 ? emptyNow + pos : pos - prevPos;
        runningTotal += step;

        let pityCount: number;
        if (row.item.rank === 5) {
          pityCount = runningTotal - last5Total;
          last5Total = runningTotal;
        } else {
          pityCount = runningTotal - last4Total;
          last4Total = runningTotal;
        }

        return {
          ...row,
          step,
          pityCount,
          hardLimit:
            row.item.rank === 5 ? bannerMeta.hardPity5 : bannerMeta.hardPity4,
          totalPullAfter: runningTotal,
        };
      });

      const lastPos = sorted[sorted.length - 1].pos ?? 10;
      const nextEmptyPulls = 10 - lastPos;
      const finalTotal = runningTotal + nextEmptyPulls;

      return {
        cards,
        nextEmptyPulls,
        finalTotal,
        finalPity4: finalTotal - last4Total,
        finalPity5: finalTotal - last5Total,
      };
    }

    // Sequential single pulls
    let pendingEmpty = emptyNow;
    const cards: ComputedStagedDrop[] = stagedRows.map((row) => {
      const step = pendingEmpty + 1;
      pendingEmpty = 0;
      runningTotal += step;

      let pityCount: number;
      if (row.item.rank === 5) {
        pityCount = runningTotal - last5Total;
        last5Total = runningTotal;
      } else {
        pityCount = runningTotal - last4Total;
        last4Total = runningTotal;
      }

      return {
        ...row,
        step,
        pityCount,
        hardLimit: row.item.rank === 5 ? bannerMeta.hardPity5 : bannerMeta.hardPity4,
        totalPullAfter: runningTotal,
      };
    });

    const finalTotal = runningTotal;
    return {
      cards,
      nextEmptyPulls: 0,
      finalTotal,
      finalPity4: finalTotal - last4Total,
      finalPity5: finalTotal - last5Total,
    };
  }, [editingRow, stagedRows, activeStat, bannerMeta]);

  if (!open) return null;

  const handleSaveAll = () => {
    if (editingRow) {
      if (!selectedItem) {
        setStageError('Выберите персонажа или оружие из списка');
        return;
      }
      const stepNum = Math.max(1, Math.round(Number(pullInput) || 1));
      onSave({
        editId: editingRow.id,
        bannerId,
        items: [
          {
            itemId: selectedItem.id,
            step: stepNum,
            note: editingRow.note,
          },
        ],
      });
      return;
    }

    if (selectedItem) {
      const parsed = parseTopDraft();
      if (!parsed.ok) {
        setStageError(parsed.error);
        return;
      }
      const combined = [...stagedRows, parsed.draft];
      const emptyNow = activeStat?.emptyPulls ?? 0;

      if (combined[0].mode === 'ten') {
        const sorted = [...combined].sort((a, b) => (a.pos ?? 1) - (b.pos ?? 1));
        const items = sorted.map((row, idx) => {
          const pos = row.pos ?? 1;
          const prevPos = sorted[idx - 1]?.pos ?? 0;
          return {
            itemId: row.item.id,
            step: idx === 0 ? emptyNow + pos : pos - prevPos,
          };
        });
        const lastPos = sorted[sorted.length - 1].pos ?? 10;
        onSave({
          bannerId,
          items,
          nextEmptyPulls: 10 - lastPos,
        });
        return;
      }

      let pendingEmpty = emptyNow;
      const items = combined.map((row) => {
        const step = pendingEmpty + 1;
        pendingEmpty = 0;
        return {
          itemId: row.item.id,
          step,
        };
      });
      onSave({
        bannerId,
        items,
        nextEmptyPulls: 0,
      });
      return;
    }

    if (simulation.cards.length === 0) return;

    onSave({
      bannerId,
      items: simulation.cards.map((c) => ({
        itemId: c.item.id,
        step: c.step,
      })),
      nextEmptyPulls: simulation.nextEmptyPulls,
    });
  };

  const canSave = editingRow
    ? Boolean(selectedItem && Number(pullInput) >= 1)
    : stagedRows.length > 0 || Boolean(selectedItem);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs overflow-y-auto flex items-start sm:items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={editingRow ? 'Редактирование выпадения' : `Добавить дроп — ${bannerMeta.title}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-xl bg-surface border border-line shadow-2xl my-auto">
        {/* Header: Banner title */}
        <div className="px-5 py-4 border-b border-line rounded-t-xl flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink truncate">
              {bannerMeta.title}
            </h2>
            <p className="text-xs text-ink-muted mt-0.5 font-mono-nums">
              {editingRow
                ? 'Редактирование записи'
                : `4★: ${activeStat?.pity4Now ?? 0} / ${bannerMeta.hardPity4} · 5★: ${activeStat?.pity5Now ?? 0} / ${bannerMeta.hardPity5}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-control cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-3.5">
          {/* Two unified filter controls aligned from left */}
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

          {/* 3-element input bar: [Dropdown] [Number] [Add + Clear] */}
          <div className="flex items-center gap-2">
            {/* 1. Searchable Dropdown */}
            <div className="relative flex-1 min-w-0">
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
                    setStageError(null);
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
                    <div className="p-3 text-center space-y-2">
                      <div className="text-xs text-ink-muted">
                        Ничего не найдено по «{query}»
                      </div>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          onOpenCreateCustom(query.trim());
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-control text-accent-hover text-xs font-medium hover:bg-control-hover cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Добавить в каталог
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 2. Number field */}
            <NumberInput
              ref={numberInputRef}
              min={editingRow ? 1 : 0}
              max={editingRow ? 90 : 10}
              value={pullInput}
              onValueChange={(val) => {
                setPullInput(val);
                setStageError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !editingRow) {
                  e.preventDefault();
                  handleStageCurrentRow();
                }
              }}
              placeholder={editingRow ? 'Шаг' : '1–10'}
              aria-label={
                editingRow
                  ? 'Через сколько круток'
                  : 'Номер в десятке от 1 до 10, или 0 для одиночной крутки'
              }
            />

            {/* 3. Paired Add + Clear button */}
            {!editingRow ? (
              <SplitActionButton
                left={{
                  icon: <Check className="w-4 h-4" />,
                  onClick: handleStageCurrentRow,
                  disabled: !selectedItem,
                  title: 'Добавить в список ниже',
                  tone: 'emerald',
                }}
                right={{
                  icon: <X className="w-4 h-4" />,
                  onClick: clearTopInputs,
                  disabled: !query && !pullInput && !selectedItemId,
                  title: 'Очистить строку',
                  tone: 'rose',
                }}
              />
            ) : (
              <Tooltip content="Очистить выбор" className="inline-flex shrink-0">
                <button
                  type="button"
                  onClick={clearTopInputs}
                  aria-label="Очистить выбор"
                  className="h-11 w-11 inline-flex items-center justify-center rounded-lg border border-line bg-canvas text-ink-muted hover:text-rose-300 hover:bg-control shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </Tooltip>
            )}
          </div>

          {stageError && <p className="text-xs text-rose-300">{stageError}</p>}

          {/* Staged Drop Cards (Pending Save) */}
          {!editingRow && simulation.cards.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="text-[11px] font-medium text-ink-subtle px-0.5">
                К сохранению ({simulation.cards.length})
              </div>
              {simulation.cards.map((card) => {
                const isFive = card.item.rank === 5;
                return (
                  <div
                    key={card.key}
                    className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 ${
                      isFive
                        ? 'bg-amber-500/[0.08] border-accent/40'
                        : 'bg-purple-500/[0.08] border-purple-400/35'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <CatalogIcon item={card.item} size="sm" />
                      <div className="min-w-0">
                        <div
                          className={`text-sm font-medium truncate ${
                            isFive ? 'text-accent-text' : 'text-rarity-4-text'
                          }`}
                        >
                          {card.item.name}
                        </div>
                        <ItemMetaLine item={card.item} />
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div
                        className={`font-mono-nums text-sm font-semibold whitespace-nowrap ${
                          isFive ? 'text-accent-hover' : 'text-rarity-4'
                        }`}
                      >
                        {card.pityCount} из {card.hardLimit}
                      </div>
                      <Tooltip content="Убрать" className="inline-flex shrink-0">
                        <button
                          type="button"
                          onClick={() => handleRemoveStaged(card.key)}
                          aria-label="Убрать"
                          className="p-1 rounded-md text-ink-subtle hover:text-rose-300 hover:bg-control cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </Tooltip>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Recent drops in this banner (5 rows, same card style, without pity or delete button) */}
          {!editingRow && showRecentDrops && recentBannerDrops.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center gap-3 py-1">
                <div className="h-px bg-line flex-1" />
                <span className="text-[11px] font-medium text-ink-subtle">
                  Последние в этом баннере
                </span>
                <div className="h-px bg-line flex-1" />
              </div>

              <div className="space-y-2">
                {recentBannerDrops.map((row) => {
                  const isFive = row.item.rank === 5;
                  const isSelected = selectedItemId === row.item.id;
                  return (
                    <Tooltip
                      key={row.id}
                      content="Нажмите, чтобы выбрать для добавления"
                      className="block w-full"
                    >
                      <div
                        onClick={() => handleSelectOption(row.item)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelectOption(row.item);
                          }
                        }}
                        className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                          isFive
                            ? 'bg-amber-500/[0.06] border-accent/30 hover:border-accent hover:bg-amber-500/[0.12]'
                            : 'bg-purple-500/[0.06] border-purple-400/25 hover:border-purple-400/60 hover:bg-purple-500/[0.12]'
                        } ${isSelected ? 'ring-1 ring-accent' : ''}`}
                      >
                      <div className="flex items-center gap-3 min-w-0">
                        <CatalogIcon item={row.item} size="sm" />
                        <div className="min-w-0">
                          <div
                            className={`text-sm font-medium truncate ${
                              isFive ? 'text-accent-text' : 'text-rarity-4-text'
                            }`}
                          >
                            {row.item.name}
                          </div>
                          <ItemMetaLine item={row.item} />
                        </div>
                      </div>

                      <div className="text-[11px] text-ink-subtle shrink-0">
                        <span className="hidden sm:inline">Выбрать</span>
                      </div>
                      </div>
                    </Tooltip>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-line bg-surface-sub rounded-b-xl flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-ink-muted font-mono-nums">
            {!editingRow && simulation.cards.length > 0 && (
              <span>
                Станет: {simulation.finalTotal} · 4★: {simulation.finalPity4} / 5★:{' '}
                {simulation.finalPity5}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium bg-control text-ink-soft hover:bg-control-hover cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={!canSave}
              onClick={handleSaveAll}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-accent text-canvas hover:bg-accent-hover disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              Сохранить
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
