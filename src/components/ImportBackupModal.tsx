import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import type {
  BannerId,
  BannersStore,
  CatalogItem,
  ComputedBannerStats,
  CustomCatalogStore,
  DropEvent,
  WishTrackerBackup,
} from '../types/wish';
import {
  BANNER_META,
  BANNER_ORDER,
  computeAllStatistics,
  parseSheetText,
} from '../utils/wishCalculator';
import {
  CatalogIcon,
  NavTabs,
  NumberInput,
  SelectField,
  useBodyScrollLock,
} from './UiControls';

interface ImportBackupModalProps {
  open: boolean;
  activeBannerId: BannerId;
  catalog: CatalogItem[];
  banners: BannersStore;
  bannerStats: Record<BannerId, ComputedBannerStats>;
  customCatalog: CustomCatalogStore;
  onImportBannerDrops: (payload: {
    bannerId: BannerId;
    mode: 'replace' | 'append';
    drops: DropEvent[];
    emptyPulls: number;
    newCustomItems: CatalogItem[];
  }) => void;
  onRestoreBackup: (backup: WishTrackerBackup) => void;
  onLoadDemo: () => void;
  onClearAll: () => void;
  onClose: () => void;
}

export function ImportBackupModal({
  open,
  activeBannerId,
  catalog,
  banners,
  bannerStats,
  customCatalog,
  onImportBannerDrops,
  onRestoreBackup,
  onLoadDemo,
  onClearAll,
  onClose,
}: ImportBackupModalProps) {
  const [tab, setTab] = useState<'sheets' | 'backup'>('sheets');
  const [targetBanner, setTargetBanner] = useState<BannerId>(activeBannerId);
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');
  const [rawText, setRawText] = useState('');
  const [emptyPullsInput, setEmptyPullsInput] = useState<string>('0');
  const [emptyPullsEdited, setEmptyPullsEdited] = useState(false);
  const [manualOverrides, setManualOverrides] = useState<Record<number, string>>({});
  const [confirmClear, setConfirmClear] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [previewScrollbarWidth, setPreviewScrollbarWidth] = useState(0);
  const wasOpenRef = useRef(false);
  const previewScrollRef = useRef<HTMLDivElement | null>(null);

  useBodyScrollLock(open);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (justOpened) {
      setTargetBanner(activeBannerId);
      setEmptyPullsEdited(false);
      setStatusMessage(null);
      setBackupError(null);
    }
  }, [open, activeBannerId]);

  useEffect(() => {
    if (!open || emptyPullsEdited) return;
    if (importMode === 'append') {
      setEmptyPullsInput(String(banners[targetBanner]?.emptyPulls ?? 0));
    } else {
      setEmptyPullsInput('0');
    }
  }, [open, importMode, targetBanner, banners, emptyPullsEdited]);

  const existingDropsTotal = useMemo(() => {
    const rows = bannerStats[targetBanner]?.rows ?? [];
    return rows.length > 0 ? rows[rows.length - 1].totalPull : 0;
  }, [bannerStats, targetBanner]);

  const parsedRows = useMemo(() => {
    if (!rawText.trim()) return [];
    return parseSheetText(rawText, catalog, {
      baseTotal: importMode === 'append' ? existingDropsTotal : 0,
    });
  }, [rawText, catalog, importMode, existingDropsTotal]);

  const catalogById = useMemo(() => {
    const map = new Map<string, CatalogItem>();
    for (const item of catalog) map.set(item.id, item);
    return map;
  }, [catalog]);

  const previewRows = useMemo(() => {
    let runningTotal = 0;
    let last4Total = 0;
    let last5Total = 0;

    if (importMode === 'append') {
      const existingRows = bannerStats[targetBanner]?.rows ?? [];
      for (const r of existingRows) {
        runningTotal = r.totalPull;
        if (r.item.rank === 5) last5Total = r.totalPull;
        else last4Total = r.totalPull;
      }
    }

    return parsedRows.map((row) => {
      const overrideId = manualOverrides[row.lineNumber];
      const resolvedItem = overrideId
        ? catalogById.get(overrideId) ?? row.matchedItem
        : row.matchedItem;

      runningTotal += row.step;
      let pityCount: number;
      if (resolvedItem?.rank === 5) {
        pityCount = runningTotal - last5Total;
        last5Total = runningTotal;
      } else {
        pityCount = runningTotal - last4Total;
        last4Total = runningTotal;
      }

      return {
        ...row,
        overrideId,
        resolvedItem,
        pityCount,
        computedTotal: runningTotal,
      };
    });
  }, [parsedRows, manualOverrides, catalogById, importMode, targetBanner, bannerStats]);

  const unmatchedCount = useMemo(
    () => previewRows.filter((r) => !r.resolvedItem).length,
    [previewRows]
  );

  useLayoutEffect(() => {
    const el = previewScrollRef.current;
    if (!el || previewRows.length === 0 || !open || tab !== 'sheets') {
      setPreviewScrollbarWidth(0);
      return;
    }

    const updateWidth = () => {
      setPreviewScrollbarWidth(Math.max(0, el.offsetWidth - el.clientWidth));
    };

    updateWidth();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [previewRows.length, open, tab]);

  const accountSummary = useMemo(() => computeAllStatistics(bannerStats), [bannerStats]);

  if (!open) return null;

  const handleApplySheetImport = () => {
    if (parsedRows.length === 0) return;

    const now = Date.now();
    const createdCustoms: CatalogItem[] = [];
    const seenNewCustomNames = new Map<string, string>();

    const drops: DropEvent[] = parsedRows.map((row, idx) => {
      const overrideId = manualOverrides[row.lineNumber];
      let itemId = overrideId || row.matchedItem?.id || '';

      if (!itemId) {
        const key = row.rawName.toLowerCase();
        const existingNewId = seenNewCustomNames.get(key);
        if (existingNewId) {
          itemId = existingNewId;
        } else {
          const newId = `custom:${now}_${idx}`;
          seenNewCustomNames.set(key, newId);
          createdCustoms.push({
            id: newId,
            kind: 'character',
            name: row.rawName,
            rank: 4,
            isCustom: true,
          });
          itemId = newId;
        }
      }

      return {
        id: `imp_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        itemId,
        step: row.step,
        createdAt: now - (parsedRows.length - idx) * 1000,
      };
    });

    onImportBannerDrops({
      bannerId: targetBanner,
      mode: importMode,
      drops,
      emptyPulls: Math.max(0, Number(emptyPullsInput) || 0),
      newCustomItems: createdCustoms,
    });

    setStatusMessage(
      `Импортировано ${drops.length} записей в «${BANNER_META[targetBanner].shortTitle}».`
    );
    setRawText('');
    setManualOverrides({});
    setEmptyPullsEdited(false);
  };

  const handleDownloadJson = () => {
    const payload: WishTrackerBackup = {
      version: 1,
      exportedAt: new Date().toISOString(),
      banners,
      customCatalog,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `genshin-wishes-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadCsv = (bannerId: BannerId) => {
    const stat = bannerStats[bannerId];
    const header = 'Гарант;Всего_круток;Название;Тип;Редкость\n';
    const lines = stat.rows
      .map(
        (r) =>
          `${r.pityCount};${r.totalPull};"${r.item.name.replace(/"/g, '""')}";${
            r.item.kind === 'character' ? 'Персонаж' : 'Оружие'
          };${r.item.rank}`
      )
      .join('\n');
    const blob = new Blob(['\uFEFF' + header + lines], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wishes-${bannerId}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUploadJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<WishTrackerBackup>;
      if (!parsed || !parsed.banners) {
        setBackupError('Неверный формат файла резервной копии.');
        return;
      }
      onRestoreBackup({
        version: 1,
        exportedAt: parsed.exportedAt || new Date().toISOString(),
        banners: parsed.banners,
        customCatalog: {
          customItems: Array.isArray(parsed.customCatalog?.customItems)
            ? parsed.customCatalog.customItems
            : [],
          iconOverrides: parsed.customCatalog?.iconOverrides ?? {},
          itemOverrides: parsed.customCatalog?.itemOverrides ?? {},
          ignoredSyncIds: Array.isArray(parsed.customCatalog?.ignoredSyncIds)
            ? parsed.customCatalog.ignoredSyncIds
            : [],
        },
      });
      setBackupError(null);
      setStatusMessage('Резервная копия успешно восстановлена.');
    } catch {
      setBackupError('Не удалось прочитать JSON-файл.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Импорт и резервная копия"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl md:h-[660px] max-h-[90vh] rounded-xl bg-surface border border-line shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 h-14 border-b border-line flex items-center justify-between gap-4 shrink-0">
          <NavTabs
            size="modal"
            value={tab}
            onChange={(next) => {
              setTab(next);
              setStatusMessage(null);
            }}
            items={[
              { key: 'sheets', label: 'Перенос из Google Таблицы' },
              { key: 'backup', label: 'Резервная копия и демо' },
            ]}
          />

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-control cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 flex-1 min-h-0 overflow-y-auto flex flex-col gap-4">
          {statusMessage && (
            <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-4 py-2.5 text-xs text-emerald-200 flex items-center gap-2 shrink-0">
              <Check className="w-4 h-4 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {tab === 'sheets' ? (
            <div className="flex-1 min-h-0 flex flex-col gap-4">
              {/* 5 Mini Banner Selector Buttons */}
              <div
                className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 shrink-0"
                role="radiogroup"
                aria-label="Куда импортировать"
              >
                {BANNER_ORDER.map((id) => {
                  const stat = bannerStats[id];
                  const active = targetBanner === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        setTargetBanner(id);
                        setEmptyPullsEdited(false);
                      }}
                      className={`rounded-lg border px-3 py-2.5 text-left transition-all cursor-pointer space-y-1 ${
                        active
                          ? 'bg-surface-active border-accent ring-1 ring-amber-400/50 shadow-[0_6px_18px_-10px_rgba(251,191,36,0.5)]'
                          : 'bg-canvas border-line opacity-75 hover:opacity-100 hover:bg-surface-hover hover:border-line-strong'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`text-xs font-semibold truncate ${
                            active ? 'text-accent-hover' : 'text-ink-body'
                          }`}
                        >
                          {BANNER_META[id].shortTitle}
                        </span>
                        {active && (
                          <span
                            aria-hidden="true"
                            className="w-1.5 h-1.5 rounded-full bg-accent shrink-0 shadow-[0_0_6px_rgba(251,191,36,0.9)]"
                          />
                        )}
                      </div>
                      <div className="text-[11px] font-mono-nums text-ink-muted">
                        Круток: {stat.totalPulls}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Mode Switch + Empty Pulls Counter */}
              <div className="flex flex-wrap items-center justify-start gap-2.5 shrink-0">
                <div
                  className="inline-flex items-center gap-1 p-1 h-11 rounded-lg bg-canvas border border-line"
                  role="group"
                  aria-label="Режим импорта"
                >
                  {(
                    [
                      { key: 'replace', label: 'Заменить' },
                      { key: 'append', label: 'Добавить' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setImportMode(opt.key)}
                      className={`h-full px-3.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        importMode === opt.key
                          ? 'bg-control text-ink'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <label
                  className="flex items-center gap-2 shrink-0"
                  title="Сколько пустых круток сделано после самого последнего выпадения"
                >
                  <NumberInput
                    min={0}
                    max={89}
                    value={emptyPullsInput}
                    onValueChange={(next) => {
                      setEmptyPullsEdited(true);
                      setEmptyPullsInput(next);
                    }}
                    widthClassName="w-20"
                  />
                  <span className="text-xs font-medium text-ink-muted whitespace-nowrap">
                    Пустых круток
                  </span>
                </label>
              </div>

              {/* Side-by-Side 2-Pane Workspace */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 flex-1 min-h-0">
                {/* Left Pane: 2-Column Paste Input */}
                <div className="flex flex-col gap-1.5 min-h-0">
                  <div className="text-xs font-medium text-ink-muted text-center min-h-[20px] flex items-center justify-center">
                    Столбцы из Таблицы
                  </div>
                  <div className="flex-1 min-h-[260px] rounded-lg border border-line bg-canvas flex flex-col overflow-hidden focus-within:border-accent/70 transition-colors">
                    {rawText.trim().length > 0 && (
                      <div className="border-b border-line bg-surface-sub px-3 py-2.5 flex items-center justify-between gap-2 text-xs font-mono-nums text-ink-muted shrink-0">
                        <div className="flex items-center min-w-0">
                          <span className="inline-block w-[10ch] shrink-0">
                            <span className="font-sans text-[11px] font-medium">Всего</span>
                          </span>
                          <span className="font-sans text-[11px] font-medium truncate">
                            Персонаж / Оружие
                          </span>
                        </div>
                        <span className="text-[11px] text-ink-subtle shrink-0">
                          Строк:{' '}
                          {
                            rawText
                              .split(/\r?\n/)
                              .map((l) => l.trim())
                              .filter(Boolean).length
                          }
                        </span>
                      </div>
                    )}
                    <textarea
                      value={rawText}
                      onChange={(e) => {
                        setRawText(e.target.value);
                        setManualOverrides({});
                      }}
                      onPaste={(e) => {
                        const pasted = e.clipboardData.getData('text');
                        if (!pasted) return;
                        const el = e.currentTarget;
                        const start = el.selectionStart ?? rawText.length;
                        const end = el.selectionEnd ?? rawText.length;
                        const formatted = pasted
                          .split(/\r?\n/)
                          .map((line) => {
                            const trimmed = line.trim();
                            if (!trimmed) return '';
                            const m = trimmed.match(/^(\d+)[\t;\s]+(.+)$/);
                            return m ? `${m[1].padEnd(10, ' ')}${m[2].trim()}` : trimmed;
                          })
                          .filter(Boolean)
                          .join('\n');
                        e.preventDefault();
                        const nextValue =
                          rawText.slice(0, start) + formatted + rawText.slice(end);
                        setRawText(nextValue);
                        setManualOverrides({});
                        window.requestAnimationFrame(() => {
                          const caret = start + formatted.length;
                          el.selectionStart = caret;
                          el.selectionEnd = caret;
                        });
                      }}
                      style={{ tabSize: 10 }}
                      placeholder={'10        Сахароза\n19        Фишль\n29        Гроза драконов'}
                      className="w-full flex-1 p-3 bg-transparent text-xs font-mono-nums text-ink placeholder:text-ink-subtle focus:outline-none resize-none"
                    />
                  </div>
                </div>

                {/* Right Pane: 4-Column Banner-Style Preview Table */}
                <div className="flex flex-col gap-1.5 min-h-0">
                  <div className="text-xs text-ink-body font-mono-nums text-center min-h-[20px] flex items-center justify-center gap-2">
                    <span>
                      {previewRows.length > 0
                        ? `Распознано: ${previewRows.length} · В каталоге: ${
                            previewRows.length - unmatchedCount
                          }`
                        : 'Распознано'}
                    </span>
                    {unmatchedCount > 0 && (
                      <span className="text-accent-hover">
                        · Не найдено: {unmatchedCount}
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-h-[260px] rounded-lg border border-line bg-canvas flex flex-col overflow-hidden">
                    {previewRows.length === 0 ? (
                      <div className="h-full px-5 flex flex-col items-center justify-center text-center gap-2 text-xs text-ink-subtle">
                        <p className="text-ink-muted">
                          Здесь появятся распознанные записи в виде таблицы
                        </p>
                        <p>
                          Вставьте 2 столбца: общее количество круток и название.
                        </p>
                      </div>
                    ) : (
                      <>
                        <div
                          className="border-b border-line bg-surface-sub text-[11px] font-medium text-ink-muted shrink-0"
                          style={{ paddingRight: `${previewScrollbarWidth}px` }}
                        >
                          <div className="flex items-center py-2.5">
                            <div className="flex-1 min-w-0 pl-3 pr-2">Персонаж / Оружие</div>
                            <div className="w-14 px-2 text-right whitespace-nowrap shrink-0">
                              Гарант
                            </div>
                            <div className="w-14 pl-2 pr-3 text-right whitespace-nowrap shrink-0">
                              Всего
                            </div>
                          </div>
                        </div>

                        <div ref={previewScrollRef} className="flex-1 overflow-y-auto">
                          <table className="w-full table-fixed text-left border-collapse">
                            <colgroup>
                              <col />
                              <col className="w-14" />
                              <col className="w-14" />
                            </colgroup>
                            <tbody className="divide-y divide-line/70 text-xs">
                          {previewRows.map((row) => {
                            const item = row.resolvedItem;
                            const isFive = item?.rank === 5;
                            return (
                              <tr
                                key={row.lineNumber}
                                className={`transition-colors ${
                                  isFive
                                    ? 'bg-amber-500/[0.05] hover:bg-amber-500/[0.09]'
                                    : 'hover:bg-surface-hover'
                                }`}
                              >
                                <td className="py-2 pl-3 pr-2">
                                  {item ? (
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <CatalogIcon item={item} size="sm" />
                                      <div className="min-w-0">
                                        <div
                                          className={`text-xs font-medium truncate ${
                                            isFive ? 'text-accent-text' : 'text-ink'
                                          }`}
                                        >
                                          {item.name}
                                        </div>
                                        <div className="text-[11px] text-ink-muted">
                                          {item.kind === 'character' ? 'Персонаж' : 'Оружие'} ·{' '}
                                          {item.rank}★
                                        </div>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="space-y-1.5">
                                      <div className="text-accent-hover font-medium">
                                        «{row.rawName}» — не найден
                                      </div>
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        {row.suggestions.slice(0, 2).map((sug) => (
                                          <button
                                            key={sug.id}
                                            type="button"
                                            onClick={() =>
                                              setManualOverrides((prev) => ({
                                                ...prev,
                                                [row.lineNumber]: sug.id,
                                              }))
                                            }
                                            className={`px-2 py-0.5 rounded border text-[11px] cursor-pointer ${
                                              row.overrideId === sug.id
                                                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                                                : 'bg-surface border-line text-ink-body hover:border-accent/50'
                                            }`}
                                          >
                                            {sug.name}?
                                          </button>
                                        ))}
                                        <SelectField
                                          size="sm"
                                          wrapperClassName="min-w-[150px] max-w-[190px]"
                                          value={row.overrideId ?? ''}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setManualOverrides((prev) => {
                                              const next = { ...prev };
                                              if (val) next[row.lineNumber] = val;
                                              else delete next[row.lineNumber];
                                              return next;
                                            });
                                          }}
                                        >
                                          <option value="">Создать «{row.rawName}»</option>
                                          {catalog.map((c) => (
                                            <option key={c.id} value={c.id}>
                                              {c.name} ({c.rank}★)
                                            </option>
                                          ))}
                                        </SelectField>
                                      </div>
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 px-2 w-14 text-right whitespace-nowrap font-mono-nums align-middle">
                                  <span
                                    className={`text-xs font-semibold ${
                                      isFive ? 'text-accent-hover' : 'text-rarity-4'
                                    }`}
                                  >
                                    {row.pityCount}
                                  </span>
                                </td>
                                <td className="py-2 pl-2 pr-3 w-14 text-right whitespace-nowrap font-mono-nums text-[11px] text-ink-muted align-middle">
                                  {row.computedTotal}
                                </td>
                              </tr>
                            );
                          })}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={!rawText && Object.keys(manualOverrides).length === 0 && emptyPullsInput === '0'}
                  onClick={() => {
                    setRawText('');
                    setManualOverrides({});
                    setEmptyPullsInput('0');
                    setStatusMessage(null);
                  }}
                  className="px-4 py-2 rounded-lg bg-control text-ink-soft text-xs font-medium hover:bg-control-hover disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  Очистить
                </button>
                <button
                  type="button"
                  disabled={parsedRows.length === 0}
                  onClick={handleApplySheetImport}
                  className="px-4 py-2 rounded-lg bg-accent text-canvas text-xs font-semibold hover:bg-accent-hover disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  Импортировать {parsedRows.length > 0 ? `(${parsedRows.length})` : ''}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col justify-between gap-4">
              {/* JSON Backup & Restore */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl bg-canvas border border-line p-4 space-y-2.5">
                  <div className="text-sm font-medium text-ink">
                    Скачать резервную копию (JSON)
                  </div>
                  <p className="text-xs text-ink-muted">
                    Сохраняет все 5 баннеров, счётчики, добавленных персонажей и загруженные иконки в один файл.
                  </p>
                  <button
                    type="button"
                    onClick={handleDownloadJson}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-control text-xs font-medium text-ink hover:bg-control-hover cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-accent-hover" />
                    Скачать JSON-файл
                  </button>
                </div>

                <div className="rounded-xl bg-canvas border border-line p-4 space-y-2.5">
                  <div className="text-sm font-medium text-ink">
                    Восстановить из файла (JSON)
                  </div>
                  <p className="text-xs text-ink-muted">
                    Загрузите ранее сохранённую копию, чтобы перенести данные на другое устройство.
                  </p>
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-control text-xs font-medium text-ink hover:bg-control-hover cursor-pointer">
                    <Upload className="w-4 h-4 text-accent-hover" />
                    Выбрать JSON-файл
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleUploadJsonFile}
                      className="hidden"
                    />
                  </label>
                  {backupError && <p className="text-xs text-rose-300">{backupError}</p>}
                </div>
              </div>

              {/* CSV Export per Banner */}
              <div className="rounded-xl bg-canvas border border-line p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-medium text-ink">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-300" />
                    Выгрузить CSV для Google Таблиц или Excel
                  </div>
                  <span className="text-xs font-mono-nums text-ink-subtle">
                    Всего круток: {accountSummary.totalPulls}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {BANNER_ORDER.map((id) => {
                    const stat = bannerStats[id];
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleDownloadCsv(id)}
                        className="rounded-lg bg-surface border border-line px-3 py-2.5 text-left hover:border-line-strong hover:bg-surface-hover transition-colors cursor-pointer space-y-1"
                      >
                        <div className="text-xs font-medium text-ink truncate">
                          {BANNER_META[id].shortTitle}
                        </div>
                        <div className="text-[11px] font-mono-nums text-ink-muted">
                          Круток: {stat.totalPulls}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Account Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl bg-canvas border border-line px-4 py-3">
                  <div className="text-[11px] text-ink-muted">Всего круток</div>
                  <div className="text-base font-semibold font-mono-nums text-ink mt-0.5">
                    {accountSummary.totalPulls}
                  </div>
                </div>
                <div className="rounded-xl bg-canvas border border-line px-4 py-3">
                  <div className="text-[11px] text-ink-muted">Выпало 5★</div>
                  <div className="text-base font-semibold font-mono-nums text-accent-hover mt-0.5">
                    {accountSummary.total5}
                  </div>
                </div>
                <div className="rounded-xl bg-canvas border border-line px-4 py-3">
                  <div className="text-[11px] text-ink-muted">Выпало 4★</div>
                  <div className="text-base font-semibold font-mono-nums text-rarity-4 mt-0.5">
                    {accountSummary.total4}
                  </div>
                </div>
                <div className="rounded-xl bg-canvas border border-line px-4 py-3">
                  <div className="text-[11px] text-ink-muted">Своих в каталоге</div>
                  <div className="text-base font-semibold font-mono-nums text-sky-300 mt-0.5">
                    {customCatalog.customItems.length}
                  </div>
                </div>
              </div>

              {/* Demo & Danger Zone */}
              <div className="rounded-xl bg-canvas border border-line p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-ink">
                    Тестовые данные и сброс
                  </div>
                  <p className="text-xs text-ink-muted">
                    Можно загрузить пример с реалистичными крутками для проверки оболочки или полностью очистить всё.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onLoadDemo();
                      setStatusMessage('Демо-данные загружены во все 5 баннеров.');
                    }}
                    className="px-3 py-2 rounded-lg bg-control text-xs font-medium text-ink hover:bg-control-hover cursor-pointer"
                  >
                    Загрузить пример
                  </button>

                  {!confirmClear ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      className="px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-xs font-medium text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                    >
                      Очистить всё
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onClearAll();
                          setConfirmClear(false);
                          setStatusMessage('Все записи удалены.');
                        }}
                        className="px-3 py-2 rounded-lg bg-rose-500 text-white text-xs font-semibold hover:bg-rose-400 cursor-pointer"
                      >
                        Точно удалить
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className="px-2.5 py-2 rounded-lg bg-control text-xs text-ink-soft cursor-pointer"
                      >
                        Отмена
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
