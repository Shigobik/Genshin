import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Cloud,
  Copy,
  Download,
  FileSpreadsheet,
  Globe,
  Loader2,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  formatCloudSyncError,
  loadCloudBackupFromFirestore,
  saveCloudBackupToFirestore,
} from '../utils/firebase';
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
  formatRuDateTime,
  normalizeBannersStore,
  normalizeCustomCatalog,
  parseSheetText,
} from '../utils/wishCalculator';
import {
  CLOUDFLARE_WORKER_CODE,
  GACHA_BANNER_CONFIG,
  POWERSHELL_COMMAND,
  POWERSHELL_DIRECT_EXPORT_COMMAND,
  ProcessedBannerImportResult,
  StaticHostProxyError,
  fetchBannerPullsFromApi,
  getConfiguredProxyUrl,
  isLikelyStaticHost,
  parseDirectExportPayload,
  processGameBannerDrops,
  setConfiguredProxyUrl,
  type ParsedDirectExportPayload,
} from '../utils/gameGachaImporter';
import {
  CatalogIcon,
  ItemMetaLine,
  ModalCloseButton,
  NavTabs,
  NoticeBanner,
  NumberInput,
  SegmentedToggle,
  SelectField,
  Tooltip,
  useBodyScrollLock,
} from './UiControls';


interface ImportBackupModalProps {
  open: boolean;
  activeBannerId: BannerId;
  catalog: CatalogItem[];
  banners: BannersStore;
  bannerStats: Record<BannerId, ComputedBannerStats>;
  customCatalog: CustomCatalogStore;
  firebaseUser?: User | null;
  onImportBannerDrops: (payload: {
    bannerId: BannerId;
    mode: 'replace' | 'append';
    drops: DropEvent[];
    emptyPulls: number;
    newCustomItems: CatalogItem[];
  }) => void;
  onBatchImportBanners: (payload: {
    banners: BannersStore;
    newCustomItems: CatalogItem[];
    summaryText: string;
  }) => void;
  onRestoreBackup: (backup: WishTrackerBackup) => void;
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
  firebaseUser,
  onImportBannerDrops,
  onBatchImportBanners,
  onRestoreBackup,
  onClearAll,
  onClose,
}: ImportBackupModalProps) {
  const [tab, setTab] = useState<'game' | 'sheets' | 'backup'>('game');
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
  const [cloudBackupTimestamp, setCloudBackupTimestamp] = useState<string | null>(null);
  const [cloudAction, setCloudAction] = useState<'restore' | 'update' | null>(null);
  const wasOpenRef = useRef(false);
  const previewScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!firebaseUser) {
      setCloudBackupTimestamp(null);
      return;
    }
    if (!open || tab !== 'backup') return;

    let cancelled = false;
    loadCloudBackupFromFirestore(firebaseUser.uid)
      .then(({ updatedAt }) => {
        if (cancelled) return;
        setCloudBackupTimestamp(updatedAt ? formatRuDateTime(updatedAt) || null : null);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [open, tab, firebaseUser]);

  const handleUpdateCloudBackup = async () => {
    if (!firebaseUser) {
      setBackupError('Войдите через Google, чтобы сохранять бэкап в облако.');
      return;
    }
    setCloudAction('update');
    setBackupError(null);
    setStatusMessage(null);
    try {
      const updatedAt = await saveCloudBackupToFirestore(firebaseUser.uid, banners, customCatalog);
      setCloudBackupTimestamp(formatRuDateTime(updatedAt) || null);
      setStatusMessage('Облачный бэкап успешно обновлён.');
    } catch (err: unknown) {
      setBackupError(formatCloudSyncError(err));
    } finally {
      setCloudAction(null);
    }
  };

  const handleRestoreCloudBackup = async () => {
    if (!firebaseUser) {
      setBackupError('Войдите через Google, чтобы восстанавливать бэкап из облака.');
      return;
    }
    setCloudAction('restore');
    setBackupError(null);
    setStatusMessage(null);
    try {
      const { backup, updatedAt } = await loadCloudBackupFromFirestore(firebaseUser.uid);
      if (!backup) {
        setBackupError('В облаке ещё нет сохранённого бэкапа.');
        return;
      }
      onRestoreBackup(backup);
      if (updatedAt) {
        setCloudBackupTimestamp(formatRuDateTime(updatedAt) || null);
      }
      setStatusMessage('Данные успешно восстановлены из облачного бэкапа.');
    } catch (err: unknown) {
      setBackupError(formatCloudSyncError(err));
    } finally {
      setCloudAction(null);
    }
  };

  // Direct game import state
  const [gameImportSourceMode, setGameImportSourceMode] = useState<'direct' | 'url'>(() =>
    getConfiguredProxyUrl() || !isLikelyStaticHost() ? 'url' : 'direct'
  );
  const [gameAuthUrl, setGameAuthUrl] = useState('');
  const [pastedDirectExport, setPastedDirectExport] = useState<ParsedDirectExportPayload | null>(null);
  const [proxyUrlInput, setProxyUrlInput] = useState(() => getConfiguredProxyUrl());
  const [savedProxyUrl, setSavedProxyUrl] = useState(() => getConfiguredProxyUrl());
  const [proxyPanelOpen, setProxyPanelOpen] = useState(false);
  const [copiedWorkerCode, setCopiedWorkerCode] = useState(false);
  const [gameImportMode, setGameImportMode] = useState<'append' | 'replace'>('append');
  const [isGameLoading, setIsGameLoading] = useState(false);
  const [bannerProgressMap, setBannerProgressMap] = useState<Record<
    BannerId,
    {
      status: 'pending' | 'loading' | 'done';
      page: number;
      fetchedPulls: number;
      result?: ProcessedBannerImportResult;
    }
  > | null>(null);
  const [gameError, setGameError] = useState<string | null>(null);
  const [copiedCommand, setCopiedCommand] = useState(false);
  const [gameImportResults, setGameImportResults] = useState<{
    results: Record<BannerId, ProcessedBannerImportResult>;
    allNewCustoms: CatalogItem[];
    totalNewDrops: number;
    totalLoadedPulls: number;
  } | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useBodyScrollLock(open);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (justOpened) {
      setTargetBanner(activeBannerId);
      setEmptyPullsEdited(false);
      setStatusMessage(null);
      setBackupError(null);
      setGameError(null);
    }
  }, [open, activeBannerId]);

  useEffect(() => {
    if (!open && abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      setIsGameLoading(false);
      setBannerProgressMap(null);
    }
  }, [open]);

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

  const copyTextToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textArea = document.createElement('textarea');
      textArea.value = text;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
    }
  };

  const handleCopyPowerShellCommand = async () => {
    const cmd =
      gameImportSourceMode === 'direct' ? POWERSHELL_DIRECT_EXPORT_COMMAND : POWERSHELL_COMMAND;
    await copyTextToClipboard(cmd);
    setCopiedCommand(true);
    setTimeout(() => setCopiedCommand(false), 2500);
  };

  const handleCopyWorkerCode = async () => {
    await copyTextToClipboard(CLOUDFLARE_WORKER_CODE);
    setCopiedWorkerCode(true);
    setTimeout(() => setCopiedWorkerCode(false), 2500);
  };

  const handleSaveProxyUrl = () => {
    const res = setConfiguredProxyUrl(proxyUrlInput);
    if (!res.ok) {
      setGameError(res.error || 'Некорректный URL прокси.');
      return;
    }
    setSavedProxyUrl(res.normalized);
    setProxyUrlInput(res.normalized);
    setGameError(null);
    setStatusMessage(
      res.normalized ? 'Адрес прокси сохранён.' : 'Пользовательский прокси сброшен.'
    );
  };

  const applyPastedGameInput = (raw: string) => {
    const trimmed = raw.trim();
    const parsedExport = parseDirectExportPayload(trimmed);
    if (parsedExport) {
      setPastedDirectExport(parsedExport);
      setGameAuthUrl('');
      setGameError(null);
      return;
    }
    setPastedDirectExport(null);
    setGameAuthUrl(trimmed);
    setGameError(null);
  };

  const handlePasteAuthUrl = async () => {
    if (isGameLoading) return;
    try {
      if (!navigator.clipboard?.readText) {
        setGameError(
          'Браузер не разрешает чтение буфера по кнопке. Вставьте данные вручную (Ctrl+V).'
        );
        return;
      }
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setGameError('Буфер обмена пуст. Сначала выполните команду из шага 1.');
        return;
      }
      applyPastedGameInput(text);
    } catch {
      setGameError('Нет доступа к буферу обмена. Вставьте данные в поле вручную (Ctrl+V).');
    }
  };

  const handleFetchGamePulls = async () => {
    if (pastedDirectExport) {
      setGameError(null);
      setStatusMessage(null);
      const results: Record<BannerId, ProcessedBannerImportResult> = {} as Record<
        BannerId,
        ProcessedBannerImportResult
      >;
      const allNewCustoms: CatalogItem[] = [];
      const seenCustomIds = new Set<string>();
      let totalNewDrops = 0;
      let totalLoadedPulls = 0;

      for (const bId of BANNER_ORDER) {
        const existing = banners[bId] || { drops: [], emptyPulls: 0 };
        const rawPulls = pastedDirectExport.pullsByBanner[bId] ?? [];
        const processed = processGameBannerDrops(
          bId,
          rawPulls,
          catalogById,
          existing.drops,
          existing.emptyPulls,
          gameImportMode,
          false
        );

        results[bId] = processed;
        totalNewDrops += processed.newDrops.length;
        totalLoadedPulls += processed.totalPullsCount;
        for (const custom of processed.newCustomItems) {
          if (!seenCustomIds.has(custom.id)) {
            seenCustomIds.add(custom.id);
            allNewCustoms.push(custom);
          }
        }
      }

      setGameImportResults({
        results,
        allNewCustoms,
        totalNewDrops,
        totalLoadedPulls,
      });
      return;
    }

    const cleanUrl = gameAuthUrl.trim();
    if (!cleanUrl) return;

    if (!cleanUrl.includes('authkey=') || !cleanUrl.startsWith('http')) {
      setGameError(
        'Неверный формат данных. Вставьте JSON-экспорт из PowerShell (шаг 1) или ссылку, начинающуюся с https:// и содержащую authkey.'
      );
      return;
    }

    setGameError(null);
    setStatusMessage(null);
    setGameImportResults(null);
    setIsGameLoading(true);
    setBannerProgressMap({
      character: { status: 'pending', page: 0, fetchedPulls: 0 },
      weapon: { status: 'pending', page: 0, fetchedPulls: 0 },
      standard: { status: 'pending', page: 0, fetchedPulls: 0 },
      chronicled: { status: 'pending', page: 0, fetchedPulls: 0 },
      beginner: { status: 'pending', page: 0, fetchedPulls: 0 },
    });

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const results: Record<BannerId, ProcessedBannerImportResult> = {} as Record<
        BannerId,
        ProcessedBannerImportResult
      >;
      const allNewCustoms: CatalogItem[] = [];
      const seenCustomIds = new Set<string>();
      let totalNewDrops = 0;
      let totalLoadedPulls = 0;

      for (const bId of BANNER_ORDER) {
        if (controller.signal.aborted) break;

        const conf = GACHA_BANNER_CONFIG[bId];
        if (!conf) continue;

        setBannerProgressMap((prev) =>
          prev ? { ...prev, [bId]: { status: 'loading', page: 1, fetchedPulls: 0 } } : prev
        );

        const existing = banners[bId] || { drops: [], emptyPulls: 0 };
        const lastDrop = existing.drops[existing.drops.length - 1];
        const candidatePullId =
          gameImportMode === 'append' && lastDrop?.id.startsWith('game_')
            ? lastDrop.id.slice('game_'.length)
            : '';
        const stopAtPullId = /^\d+$/.test(candidatePullId) ? candidatePullId : undefined;

        const { pulls: rawPulls, stoppedEarly } = await fetchBannerPullsFromApi(
          cleanUrl,
          conf.gachaType,
          (progress) => {
            setBannerProgressMap((prev) =>
              prev
                ? {
                    ...prev,
                    [bId]: {
                      status: 'loading',
                      page: progress.page,
                      fetchedPulls: progress.totalFetched,
                    },
                  }
                : prev
            );
          },
          controller.signal,
          stopAtPullId,
          savedProxyUrl
        );

        const processed = processGameBannerDrops(
          bId,
          rawPulls,
          catalogById,
          existing.drops,
          existing.emptyPulls,
          gameImportMode,
          stoppedEarly
        );

        results[bId] = processed;
        totalNewDrops += processed.newDrops.length;
        totalLoadedPulls += processed.totalPullsCount;
        for (const custom of processed.newCustomItems) {
          if (!seenCustomIds.has(custom.id)) {
            seenCustomIds.add(custom.id);
            allNewCustoms.push(custom);
          }
        }

        setBannerProgressMap((prev) =>
          prev
            ? {
                ...prev,
                [bId]: {
                  status: 'done',
                  page: Math.max(1, Math.ceil(rawPulls.length / 20)),
                  fetchedPulls: rawPulls.length,
                  result: processed,
                },
              }
            : prev
        );
      }

      if (!controller.signal.aborted) {
        setGameImportResults({
          results,
          allNewCustoms,
          totalNewDrops,
          totalLoadedPulls,
        });
      }
    } catch (err: unknown) {
      if (!controller.signal.aborted) {
        if (err instanceof StaticHostProxyError) {
          setProxyPanelOpen(true);
        }
        setGameError(err instanceof Error ? err.message : 'Произошла ошибка при загрузке данных.');
      }
    } finally {
      setIsGameLoading(false);
      setBannerProgressMap(null);
      abortControllerRef.current = null;
    }
  };

  const handleCancelFetch = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsGameLoading(false);
    setBannerProgressMap(null);
  };

  const handleApplyGameImport = () => {
    if (!gameImportResults) return;

    const nextBanners: BannersStore = { ...banners };
    for (const [bId, res] of Object.entries(gameImportResults.results) as [
      BannerId,
      ProcessedBannerImportResult,
    ][]) {
      nextBanners[bId] = {
        drops: res.finalDrops,
        emptyPulls: res.finalEmptyPulls,
      };
    }

    onBatchImportBanners({
      banners: nextBanners,
      newCustomItems: gameImportResults.allNewCustoms,
      summaryText: `Импортировано из игры: ${gameImportResults.totalNewDrops} наград`,
    });

    setStatusMessage(
      `Успешно импортировано: ${gameImportResults.totalNewDrops} новых наград во все баннеры.`
    );
    setGameImportResults(null);
    setPastedDirectExport(null);
  };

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
    const fileName = `genshin-wishes-backup-${new Date().toISOString().slice(0, 10)}.json`;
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
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);

  };

  const handleDownloadCsv = (bannerId: BannerId) => {
    const stat = bannerStats[bannerId];
    const fileName = `wishes-${bannerId}-${new Date().toISOString().slice(0, 10)}.csv`;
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
    a.download = fileName;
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
      if (!parsed || typeof parsed.banners !== 'object' || !parsed.banners) {
        setBackupError('Неверный формат файла резервной копии.');
        return;
      }
      onRestoreBackup({
        version: 1,
        exportedAt: parsed.exportedAt || new Date().toISOString(),
        banners: normalizeBannersStore(parsed.banners),
        customCatalog: normalizeCustomCatalog(parsed.customCatalog),
      });
      setBackupError(null);
      setStatusMessage('Резервная копия успешно восстановлена.');
    } catch {
      setBackupError('Не удалось прочитать JSON-файл.');
    }
  };

  const activeNotice = gameError
    ? {
        tone: 'error' as const,
        text: gameError,
        onClose: () => setGameError(null),
      }
    : backupError
      ? {
          tone: 'error' as const,
          text: backupError,
          onClose: () => setBackupError(null),
        }
      : statusMessage
        ? {
            tone: 'success' as const,
            text: statusMessage,
            onClose: () => setStatusMessage(null),
          }
        : null;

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
      <div className="relative w-full max-w-4xl">
        {activeNotice && (
          <div className="absolute left-0 right-0 bottom-full mb-2.5 z-10 w-full">
            <NoticeBanner
              tone={activeNotice.tone}
              message={activeNotice.text}
              autoDismissMs={activeNotice.tone === 'success' ? 4000 : undefined}
              onClose={activeNotice.onClose}
            />
          </div>
        )}

        <div className="w-full md:h-[min(680px,calc(100vh-7.5rem))] max-h-[calc(100vh-7.5rem)] rounded-xl bg-surface border border-line shadow-2xl flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-5 h-14 border-b border-line flex items-center justify-between gap-4 shrink-0">
            <NavTabs
              size="modal"
              value={tab}
              onChange={(next) => {
                setTab(next);
                setStatusMessage(null);
                setBackupError(null);
                setGameError(null);
              }}
              items={[
                { key: 'game', label: 'Прямой импорт из игры' },
                { key: 'sheets', label: 'Перенос из Google Таблицы' },
                { key: 'backup', label: 'Резервная копия' },
              ]}
            />

            <ModalCloseButton onClick={onClose} />
          </div>

          {/* Content */}
          <div className="p-5 flex-1 min-h-0 overflow-y-auto flex flex-col gap-4">
            {tab === 'game' ? (
            <div key="tab-game" className="flex-1 min-h-0 flex flex-col gap-3.5">
              {/* Step 1: PowerShell Command */}
              <div className="rounded-xl bg-canvas border border-line p-4 space-y-2.5 shrink-0">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                    <h3 className="text-sm font-semibold text-ink">
                      Шаг 1. Команда PowerShell
                    </h3>
                    <SegmentedToggle
                      size="md"
                      surface="modal"
                      disabled={isGameLoading}
                      ariaLabel="Способ загрузки из игры"
                      value={gameImportSourceMode}
                      onChange={setGameImportSourceMode}
                      options={[
                        { key: 'direct', label: 'Без сервера (GitHub)' },
                        { key: 'url', label: 'По ссылке' },
                      ]}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyPowerShellCommand}
                    className="inline-flex items-center justify-center gap-1.5 w-full sm:w-[172px] h-10 px-3 rounded-lg bg-accent text-canvas text-xs font-semibold hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedCommand ? (
                      <>
                        <Check className="w-4 h-4 shrink-0" />
                        Скопировано
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4 shrink-0" />
                        Копировать команду
                      </>
                    )}
                  </button>
                </div>
                <p className="text-xs text-ink-muted leading-relaxed">
                  {gameImportSourceMode === 'direct'
                    ? 'Откройте «Историю молитв» в игре, затем запустите терминал Windows (Win + X → Терминал или PowerShell), вставьте команду и нажмите Enter. Скрипт сам выгрузит все 5 баннеров и скопирует готовые данные в буфер (работает на GitHub Pages без сервера).'
                    : 'Откройте «Историю молитв» в игре, затем запустите терминал Windows (Win + X → Терминал или PowerShell), вставьте команду и нажмите Enter. После копирования ссылки терминал закроется сам.'}
                </p>
              </div>

              {/* Step 2: Action Button Header + URL/JSON Input with Clear + Paste + Mode Toggle */}
              <div className="rounded-xl bg-canvas border border-line p-4 space-y-2.5 shrink-0">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <h3 className="text-sm font-semibold text-ink">
                    {gameImportSourceMode === 'direct'
                      ? 'Шаг 2. Вставьте данные из буфера обмена'
                      : 'Шаг 2. Вставьте ссылку из буфера обмена'}
                  </h3>

                  <button
                    type="button"
                    disabled={(!gameAuthUrl.trim() && !pastedDirectExport) || isGameLoading}
                    onClick={handleFetchGamePulls}
                    className="inline-flex items-center justify-center gap-1.5 w-full sm:w-[172px] h-10 px-3 rounded-lg bg-accent text-canvas text-xs font-semibold hover:bg-accent-hover transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isGameLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        Загрузить историю
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4 shrink-0" />
                        {pastedDirectExport ? 'Обработать данные' : 'Загрузить историю'}
                      </>
                    )}
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <div className="h-10 flex-1 min-w-0 rounded-lg border border-line bg-surface pl-3 pr-1.5 flex items-center gap-1 focus-within:border-accent/70 transition-colors">
                    <input
                      type="text"
                      value={
                        pastedDirectExport
                          ? `Готовые данные из игры · ${pastedDirectExport.totalPulls} круток (5 баннеров)`
                          : gameAuthUrl
                      }
                      readOnly={Boolean(pastedDirectExport)}
                      disabled={isGameLoading}
                      onPaste={(e) => {
                        const pasted = e.clipboardData.getData('text');
                        if (pasted && pasted.trim().startsWith('{')) {
                          e.preventDefault();
                          applyPastedGameInput(pasted);
                        }
                      }}
                      onChange={(e) => {
                        if (pastedDirectExport) return;
                        applyPastedGameInput(e.target.value);
                      }}
                      placeholder={
                        gameImportSourceMode === 'direct'
                          ? 'Вставьте скопированные данные (JSON) или ссылку getGachaLog...'
                          : 'https://public-operation-hk4e-sg.hoyoverse.com/gacha_info/api/getGachaLog?authkey=...'
                      }
                      className="w-full min-w-0 bg-transparent text-xs text-ink placeholder:text-ink-subtle focus:outline-none disabled:opacity-60"
                    />
                    {(gameAuthUrl.length > 0 || pastedDirectExport) && !isGameLoading && (
                      <Tooltip content="Очистить поле" className="inline-flex shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setGameAuthUrl('');
                            setPastedDirectExport(null);
                            setGameError(null);
                          }}
                          aria-label="Очистить поле"
                          className="w-7 h-7 rounded-md flex items-center justify-center text-ink-muted hover:text-ink hover:bg-control transition-colors shrink-0 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </Tooltip>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isGameLoading}
                    onClick={handlePasteAuthUrl}
                    className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-lg bg-control border border-line text-ink-soft text-xs font-medium hover:bg-control-hover hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <ClipboardPaste className="w-4 h-4" />
                    Вставить
                  </button>

                  <SegmentedToggle
                    size="md"
                    surface="page"
                    disabled={isGameLoading}
                    ariaLabel="Режим импорта из игры"
                    value={gameImportMode}
                    onChange={setGameImportMode}
                    options={[
                      { key: 'append', label: 'Только новые' },
                      { key: 'replace', label: 'Полная замена' },
                    ]}
                  />
                </div>

                {(gameImportSourceMode === 'url' || proxyPanelOpen || savedProxyUrl) && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setProxyPanelOpen((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted hover:text-ink transition-colors cursor-pointer"
                    >
                      <Globe className="w-3.5 h-3.5 text-sky-400" />
                      <span>
                        Прокси для ссылки на GitHub Pages (Cloudflare Worker / Vercel)
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                          savedProxyUrl
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-surface text-ink-subtle'
                        }`}
                      >
                        {savedProxyUrl ? 'Настроен' : 'Не задан'}
                      </span>
                      {proxyPanelOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {proxyPanelOpen && (
                      <div className="mt-2 rounded-lg bg-surface border border-line p-3 space-y-2">
                        <p className="text-[11px] text-ink-muted leading-relaxed">
                          Если хотите импортировать именно по короткой ссылке на статическом GitHub Pages, разверните бесплатный Cloudflare Worker (или задеплойте репозиторий на Vercel) и вставьте его URL ниже.
                        </p>
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                          <input
                            type="url"
                            value={proxyUrlInput}
                            onChange={(e) => setProxyUrlInput(e.target.value)}
                            placeholder="https://genshin-proxy.your-name.workers.dev"
                            className="h-9 flex-1 min-w-0 rounded-lg border border-line bg-canvas px-3 text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent/70"
                          />
                          <button
                            type="button"
                            onClick={handleSaveProxyUrl}
                            className="h-9 px-3 rounded-lg bg-control border border-line text-xs font-medium text-ink hover:bg-control-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Сохранить URL
                          </button>
                          <button
                            type="button"
                            onClick={handleCopyWorkerCode}
                            className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-control border border-line text-xs font-medium text-ink-soft hover:text-ink hover:bg-control-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {copiedWorkerCode ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                Код Worker скопирован
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                Код Cloudflare Worker
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Bottom Workspace: Single Overall Progress Bar (0 -> 100%) + Live Streaming 5-Row List */}
              <div className="flex-1 min-h-[250px] rounded-xl bg-canvas border border-line flex flex-col overflow-hidden">
                {(isGameLoading && bannerProgressMap) || gameImportResults ? (
                  (() => {
                    const isDone = !isGameLoading && Boolean(gameImportResults);
                    const doneCount = isDone
                      ? BANNER_ORDER.length
                      : BANNER_ORDER.filter((id) => bannerProgressMap?.[id]?.status === 'done')
                          .length;

                    const overallPct = isDone
                      ? 100
                      : Math.min(
                          99,
                          Math.round(
                            BANNER_ORDER.reduce((acc, id) => {
                              const entry = bannerProgressMap?.[id];
                              if (!entry) return acc;
                              if (entry.status === 'done') return acc + 20;
                              if (entry.status === 'loading') {
                                return acc + Math.min(18, 2 + entry.page * 2.5);
                              }
                              return acc;
                            }, 0)
                          )
                        );

                    const livePullsTotal = isDone
                      ? gameImportResults!.totalLoadedPulls
                      : BANNER_ORDER.reduce(
                          (acc, id) => acc + (bannerProgressMap?.[id]?.fetchedPulls ?? 0),
                          0
                        );

                    const liveNewDropsTotal = isDone
                      ? gameImportResults!.totalNewDrops
                      : BANNER_ORDER.reduce(
                          (acc, id) =>
                            acc + (bannerProgressMap?.[id]?.result?.newDrops.length ?? 0),
                          0
                        );

                    return (
                      <>
                        {/* Single Overall Progress Header */}
                        <div className="px-4 py-3 border-b border-line bg-surface-sub space-y-2 shrink-0">
                          <div className="flex items-center justify-between gap-3 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              {isDone ? (
                                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                              ) : (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-accent-hover shrink-0" />
                              )}
                              <span className="font-medium text-ink truncate">
                                {isDone
                                  ? `Готово · Новых наград (4★ и 5★): ${liveNewDropsTotal}`
                                  : `Загрузка баннеров (${doneCount} из ${BANNER_ORDER.length}) · Найдено наград: ${liveNewDropsTotal}`}
                              </span>
                            </div>

                            <div className="flex items-center gap-2.5 font-mono-nums shrink-0">
                              <span className="text-ink-muted hidden sm:inline">
                                Проверено круток: {livePullsTotal}
                              </span>
                              <span
                                aria-hidden="true"
                                className="text-ink-subtle hidden sm:inline"
                              >
                                ·
                              </span>
                              <span
                                className={`font-semibold ${
                                  isDone ? 'text-emerald-300' : 'text-accent-hover'
                                }`}
                              >
                                {overallPct}%
                              </span>
                            </div>
                          </div>

                          <div className="h-2 w-full rounded-full bg-canvas overflow-hidden border border-line/60">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                isDone ? 'bg-emerald-400' : 'bg-accent'
                              }`}
                              style={{ width: `${overallPct}%` }}
                            />
                          </div>
                        </div>

                        {/* Live Streaming 5-Row Banner List */}
                        <div className="flex-1 min-h-0 divide-y divide-line/70 flex flex-col">
                          {BANNER_ORDER.map((bId) => {
                            const entry = bannerProgressMap?.[bId];
                            const res = isDone
                              ? gameImportResults?.results[bId]
                              : entry?.result;
                            const status = isDone ? 'done' : entry?.status ?? 'pending';

                            const syncNote = res
                              ? gameImportMode === 'replace'
                                ? 'Полная замена'
                                : res.stoppedEarly
                                  ? res.newDrops.length > 0
                                    ? 'Быстрая стыковка'
                                    : 'Быстрая сверка'
                                  : res.matchedExisting
                                    ? 'Стыковка с историей'
                                    : res.newDrops.length > 0
                                      ? 'Добавлено в конец'
                                      : 'Без изменений'
                              : status === 'loading'
                                ? `Загрузка, стр. ${entry?.page ?? 1}`
                                : 'Ожидание';

                            return (
                              <div
                                key={bId}
                                className="flex-1 px-4 py-2 flex items-center justify-between gap-3 min-h-0"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {status === 'done' ? (
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                  ) : status === 'loading' ? (
                                    <Loader2 className="w-4 h-4 animate-spin text-accent-hover shrink-0" />
                                  ) : (
                                    <span
                                      aria-hidden="true"
                                      className="w-2 h-2 mx-1 rounded-full bg-line-strong shrink-0"
                                    />
                                  )}

                                  <span
                                    className={`text-xs font-medium truncate ${
                                      status === 'pending' ? 'text-ink-muted' : 'text-ink'
                                    }`}
                                  >
                                    {BANNER_META[bId].title}
                                  </span>

                                  <span
                                    aria-hidden="true"
                                    className="text-ink-subtle hidden sm:inline shrink-0"
                                  >
                                    ·
                                  </span>
                                  <span
                                    className={`text-[11px] hidden sm:inline truncate ${
                                      status === 'loading'
                                        ? 'text-accent-hover'
                                        : status === 'pending'
                                          ? 'text-ink-subtle'
                                          : 'text-ink-muted'
                                    }`}
                                  >
                                    {syncNote}
                                  </span>
                                </div>

                                <div className="flex items-center gap-2.5 font-mono-nums text-xs shrink-0">
                                  {res ? (
                                    <>
                                      <span className="text-ink-muted">
                                        {res.stoppedEarly
                                          ? `Проверено: ${res.totalPullsCount}`
                                          : `Круток: ${res.totalPullsCount}`}
                                      </span>
                                      <span aria-hidden="true" className="text-ink-subtle">
                                        ·
                                      </span>
                                      <span
                                        className={
                                          res.newDrops.length > 0
                                            ? 'text-accent-hover font-semibold'
                                            : 'text-ink-subtle'
                                        }
                                      >
                                        +{res.newDrops.length} наград
                                      </span>
                                    </>
                                  ) : status === 'loading' ? (
                                    <span className="text-ink-muted">
                                      Круток: {entry?.fetchedPulls ?? 0}
                                    </span>
                                  ) : (
                                    <span className="text-ink-subtle">—</span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="px-4 py-2.5 border-t border-line bg-surface-sub/60 flex items-center justify-between gap-3 shrink-0">
                          <span className="text-xs text-ink-muted truncate">
                            {isDone && gameImportResults
                              ? gameImportResults.allNewCustoms.length > 0
                                ? `Новых предметов для каталога: ${gameImportResults.allNewCustoms.length}`
                                : 'Проверьте итоги и сохраните историю'
                              : 'Идёт поочерёдная загрузка баннеров...'}
                          </span>

                          <div className="flex items-center gap-2.5 shrink-0">
                            {isDone ? (
                              <button
                                type="button"
                                onClick={() => setGameImportResults(null)}
                                className="h-9 px-4 rounded-lg bg-control text-ink-soft text-xs font-medium hover:bg-control-hover whitespace-nowrap cursor-pointer"
                              >
                                Сбросить
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={handleCancelFetch}
                                className="h-9 px-4 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs font-medium hover:bg-rose-500/25 whitespace-nowrap cursor-pointer"
                              >
                                Отмена
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={!isDone || !gameImportResults}
                              onClick={handleApplyGameImport}
                              className="h-9 px-4 rounded-lg bg-accent text-canvas text-xs font-semibold hover:bg-accent-hover transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                            >
                              {isDone && gameImportResults
                                ? `Сохранить в историю (${gameImportResults.totalNewDrops})`
                                : 'Сохранить в историю'}
                            </button>
                          </div>
                        </div>
                      </>
                    );
                  })()
                ) : (
                  <div className="flex-1 px-6 py-5 flex flex-col items-center justify-center text-center gap-2 text-xs text-ink-subtle">
                    <p className="text-ink-muted font-medium">
                      Прямой импорт из клиента игры Genshin Impact
                    </p>
                    <p className="max-w-lg leading-relaxed">
                      После вставки ссылки приложение по очереди загрузит все 5 баннеров за последние 6 месяцев, посчитает шаги по 3★ круткам и в режиме «Только новые» аккуратно добавит недостающие награды без дубликатов.
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : tab === 'sheets' ? (
            <div key="tab-sheets" className="flex-1 min-h-0 flex flex-col gap-4">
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
                <SegmentedToggle
                  size="lg"
                  surface="modal"
                  ariaLabel="Режим импорта"
                  value={importMode}
                  onChange={setImportMode}
                  options={[
                    { key: 'replace', label: 'Заменить' },
                    { key: 'append', label: 'Добавить' },
                  ]}
                />

                <Tooltip
                  content="Сколько пустых круток сделано после самого последнего выпадения"
                  className="inline-flex shrink-0"
                >
                  <label className="flex items-center gap-2 shrink-0">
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
                </Tooltip>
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
                                        <ItemMetaLine item={item} size="xs" />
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
            <div key="tab-backup" className="flex-1 min-h-0 flex flex-col justify-between gap-3">
              {/* JSON Backup & Restore */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
                <div className="rounded-xl bg-canvas border border-line p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="text-sm font-medium text-ink">
                      Скачать резервную копию (JSON)
                    </div>
                    <p className="text-xs text-ink-muted">
                      Сохраняет все 5 баннеров, счётчики, добавленных персонажей и загруженные иконки в один файл.
                    </p>
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={handleDownloadJson}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-control text-xs font-medium text-ink hover:bg-control-hover cursor-pointer"
                    >
                      <Download className="w-4 h-4 text-accent-hover" />
                      Скачать JSON-файл
                    </button>
                  </div>
                </div>

                <div className="rounded-xl bg-canvas border border-line p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="text-sm font-medium text-ink">
                      Восстановить из файла (JSON)
                    </div>
                    <p className="text-xs text-ink-muted">
                      Загрузите ранее сохранённую копию, чтобы перенести данные на другое устройство.
                    </p>
                  </div>
                  <div>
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
                  </div>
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

              {/* Cloud Backup Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
                <div className="rounded-xl bg-canvas border border-line p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="text-sm font-medium text-ink flex items-center gap-2">
                      <Cloud className="w-4 h-4 text-sky-400" />
                      Восстановить из облака
                    </div>
                    <p className="text-xs text-ink-muted">
                      Заменяет текущие данные сохранённой резервной копией из облака (требуется вход через Google).
                    </p>
                  </div>
                  <div>
                    <button
                      type="button"
                      disabled={cloudAction !== null || !firebaseUser}
                      onClick={handleRestoreCloudBackup}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-control text-xs font-medium text-ink hover:bg-control-hover cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {cloudAction === 'restore' ? (
                        <Loader2 className="w-4 h-4 animate-spin text-accent-hover" />
                      ) : (
                        <Cloud className="w-4 h-4 text-accent-hover" />
                      )}
                      Восстановить бэкап
                    </button>
                  </div>
                </div>

                <div className="rounded-xl bg-canvas border border-line p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="text-sm font-medium text-ink flex items-center gap-2">
                      <RefreshCw className="w-4 h-4 text-emerald-400" />
                      Обновить бэкап в облаке
                    </div>
                    <p className="text-xs text-ink-muted">
                      Сохраняет копию раз в неделю автоматически или вручную (требуется вход через Google).
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <button
                      type="button"
                      disabled={cloudAction !== null || !firebaseUser}
                      onClick={handleUpdateCloudBackup}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-control text-xs font-medium text-ink hover:bg-control-hover cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {cloudAction === 'update' ? (
                        <Loader2 className="w-4 h-4 animate-spin text-accent-hover" />
                      ) : (
                        <RefreshCw className="w-4 h-4 text-emerald-400" />
                      )}
                      Обновить бэкап
                    </button>
                    {cloudBackupTimestamp && (
                      <span className="text-xs text-ink-muted font-mono-nums">
                        {cloudBackupTimestamp}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Account Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl bg-canvas border border-line px-4 py-3 flex items-center justify-between gap-2">
                  <div className="text-[11px] text-ink-muted min-w-0">Всего круток</div>
                  <div className="text-base font-semibold font-mono-nums text-ink shrink-0">
                    {accountSummary.totalPulls}
                  </div>
                </div>
                <div className="rounded-xl bg-canvas border border-line px-4 py-3 flex items-center justify-between gap-2">
                  <div className="text-[11px] text-ink-muted min-w-0">Выпало 5★</div>
                  <div className="text-base font-semibold font-mono-nums text-accent-hover shrink-0">
                    {accountSummary.total5}
                  </div>
                </div>
                <div className="rounded-xl bg-canvas border border-line px-4 py-3 flex items-center justify-between gap-2">
                  <div className="text-[11px] text-ink-muted min-w-0">Выпало 4★</div>
                  <div className="text-base font-semibold font-mono-nums text-rarity-4 shrink-0">
                    {accountSummary.total4}
                  </div>
                </div>
                <div className="rounded-xl bg-canvas border border-line px-4 py-3 flex items-center justify-between gap-2">
                  <div className="text-[11px] text-ink-muted min-w-0">Своих в каталоге</div>
                  <div className="text-base font-semibold font-mono-nums text-sky-300 shrink-0">
                    {customCatalog.customItems.length}
                  </div>
                </div>
              </div>

              {/* Danger Zone (Clear All) */}
              <div className="rounded-xl bg-canvas border border-line p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-ink">
                    Сброс данных
                  </div>
                  <p className="text-xs text-ink-muted">
                    Полная очистка всех записей круток и настроек каталога.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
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
    </div>
  );
}
