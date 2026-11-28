import { useMemo, useState } from 'react';
import { AlertTriangle, Check, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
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
  parseSheetText,
} from '../utils/wishCalculator';
import { CatalogIcon } from './CatalogIcon';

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
  const [manualOverrides, setManualOverrides] = useState<Record<number, string>>({});
  const [confirmClear, setConfirmClear] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const parsedRows = useMemo(() => {
    if (!rawText.trim()) return [];
    return parseSheetText(rawText, catalog);
  }, [rawText, catalog]);

  const unmatchedRows = useMemo(
    () =>
      parsedRows.filter(
        (r) => !r.matchedItem && !manualOverrides[r.lineNumber]
      ),
    [parsedRows, manualOverrides]
  );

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
    >
      <div className="w-full max-w-3xl rounded-xl bg-[#121927] border border-[#1E293B] shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#1E293B] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setTab('sheets');
                setStatusMessage(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                tab === 'sheets'
                  ? 'bg-[#1E293B] text-[#F1F5F9]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              Перенос из Google Таблицы
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('backup');
                setStatusMessage(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                tab === 'backup'
                  ? 'bg-[#1E293B] text-[#F1F5F9]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              Резервная копия и демо
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1E293B] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {statusMessage && (
            <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-4 py-2.5 text-xs text-emerald-200 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {tab === 'sheets' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#94A3B8]">
                    Куда импортировать
                  </span>
                  <select
                    value={targetBanner}
                    onChange={(e) => setTargetBanner(e.target.value as BannerId)}
                    className="w-full h-10 px-3 rounded-lg bg-[#0B101B] border border-[#1E293B] text-xs text-[#F1F5F9]"
                  >
                    {BANNER_ORDER.map((id) => (
                      <option key={id} value={id}>
                        {BANNER_META[id].title}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#94A3B8]">Режим</span>
                  <select
                    value={importMode}
                    onChange={(e) => setImportMode(e.target.value as 'replace' | 'append')}
                    className="w-full h-10 px-3 rounded-lg bg-[#0B101B] border border-[#1E293B] text-xs text-[#F1F5F9]"
                  >
                    <option value="replace">Заменить историю этого баннера</option>
                    <option value="append">Дописать в конец существующей</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#94A3B8]">
                    Пустых круток после последнего 4★ (сверху)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={89}
                    value={emptyPullsInput}
                    onChange={(e) => setEmptyPullsInput(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-[#0B101B] border border-[#1E293B] text-xs font-mono-nums text-[#F1F5F9]"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#94A3B8]">
                    Скопируйте 3 столбца из листа «Крутки» (шаг · общий номер · имя) и вставьте сюда:
                  </span>
                  <span className="text-[#64748B] font-mono-nums">
                    Пример: 10 10 Сахароза
                  </span>
                </div>
                <textarea
                  rows={6}
                  value={rawText}
                  onChange={(e) => {
                    setRawText(e.target.value);
                    setManualOverrides({});
                  }}
                  placeholder={'10\t10\tСахароза\n9\t19\tФишль\n10\t29\tГроза драконов'}
                  className="w-full p-3 rounded-lg bg-[#0B101B] border border-[#1E293B] text-xs font-mono-nums text-[#F1F5F9] placeholder:text-[#475569] focus:outline-none focus:border-amber-400/70"
                />
              </div>

              {parsedRows.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-[#CBD5E1] font-mono-nums">
                      Распознано строк: {parsedRows.length} · Найдено в каталоге:{' '}
                      {parsedRows.length - unmatchedRows.length}
                    </span>
                    {unmatchedRows.length > 0 && (
                      <span className="text-amber-300 inline-flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Не найдено или с опечаткой: {unmatchedRows.length} (можно выбрать замену ниже)
                      </span>
                    )}
                  </div>

                  <div className="rounded-lg border border-[#1E293B] bg-[#0B101B] max-h-56 overflow-y-auto divide-y divide-[#1E293B]/70">
                    {parsedRows.map((row) => {
                      const overrideId = manualOverrides[row.lineNumber];
                      const resolvedItem = overrideId
                        ? catalog.find((c) => c.id === overrideId) ?? row.matchedItem
                        : row.matchedItem;

                      return (
                        <div
                          key={row.lineNumber}
                          className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-mono-nums text-[#64748B] w-8">
                              +{row.step}
                            </span>
                            {resolvedItem ? (
                              <>
                                <CatalogIcon item={resolvedItem} size="xs" />
                                <span className="text-[#F1F5F9] font-medium truncate">
                                  {resolvedItem.name}
                                </span>
                                {overrideId && (
                                  <span className="text-emerald-300 text-[11px]">
                                    (исправлено из «{row.rawName}»)
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className="text-amber-300 font-medium">
                                «{row.rawName}» — не найден
                              </span>
                            )}
                          </div>

                          {!row.matchedItem && (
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
                                  className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                                    overrideId === sug.id
                                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                                      : 'bg-[#121927] border-[#1E293B] text-[#CBD5E1] hover:border-amber-400/50'
                                  }`}
                                >
                                  {sug.name}?
                                </button>
                              ))}
                              <select
                                value={overrideId ?? ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setManualOverrides((prev) => {
                                    const next = { ...prev };
                                    if (val) next[row.lineNumber] = val;
                                    else delete next[row.lineNumber];
                                    return next;
                                  });
                                }}
                                className="h-7 px-2 rounded bg-[#121927] border border-[#1E293B] text-[11px] text-[#E2E8F0] max-w-[170px]"
                              >
                                <option value="">Создать как «{row.rawName}»</option>
                                {catalog.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name} ({c.rank}★)
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={parsedRows.length === 0}
                  onClick={handleApplySheetImport}
                  className="px-4 py-2 rounded-lg bg-amber-400 text-[#0B101B] text-xs font-semibold hover:bg-amber-300 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  Импортировать {parsedRows.length > 0 ? `(${parsedRows.length})` : ''}
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-5">
              {/* JSON Backup & Restore */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#0B101B] border border-[#1E293B] p-4 space-y-2.5">
                  <div className="text-sm font-medium text-[#F1F5F9]">
                    Скачать резервную копию (JSON)
                  </div>
                  <p className="text-xs text-[#94A3B8]">
                    Сохраняет все 5 баннеров, счётчики, добавленных персонажей и загруженные иконки в один файл.
                  </p>
                  <button
                    type="button"
                    onClick={handleDownloadJson}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#1E293B] text-xs font-medium text-[#F1F5F9] hover:bg-[#2A3950] cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-amber-300" />
                    Скачать JSON-файл
                  </button>
                </div>

                <div className="rounded-xl bg-[#0B101B] border border-[#1E293B] p-4 space-y-2.5">
                  <div className="text-sm font-medium text-[#F1F5F9]">
                    Восстановить из файла (JSON)
                  </div>
                  <p className="text-xs text-[#94A3B8]">
                    Загрузите ранее сохранённую копию, чтобы перенести данные на другое устройство.
                  </p>
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#1E293B] text-xs font-medium text-[#F1F5F9] hover:bg-[#2A3950] cursor-pointer">
                    <Upload className="w-4 h-4 text-amber-300" />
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

              {/* CSV Export for Google Sheets */}
              <div className="rounded-xl bg-[#0B101B] border border-[#1E293B] p-4 space-y-3">
                <div className="flex items-center gap-2 text-sm font-medium text-[#F1F5F9]">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-300" />
                  Выгрузить CSV для Google Таблиц или Excel
                </div>
                <div className="flex flex-wrap gap-2">
                  {BANNER_ORDER.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleDownloadCsv(id)}
                      className="px-3 py-1.5 rounded-lg bg-[#121927] border border-[#1E293B] text-xs text-[#CBD5E1] hover:border-[#334155] hover:text-[#F1F5F9] cursor-pointer"
                    >
                      {BANNER_META[id].shortTitle} ({bannerStats[id].rows.length})
                    </button>
                  ))}
                </div>
              </div>

              {/* Demo & Danger Zone */}
              <div className="rounded-xl bg-[#0B101B] border border-[#1E293B] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-[#F1F5F9]">
                    Тестовые данные и сброс
                  </div>
                  <p className="text-xs text-[#94A3B8]">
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
                    className="px-3 py-2 rounded-lg bg-[#1E293B] text-xs font-medium text-[#F1F5F9] hover:bg-[#2A3950] cursor-pointer"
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
                        className="px-2.5 py-2 rounded-lg bg-[#1E293B] text-xs text-[#E2E8F0] cursor-pointer"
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
