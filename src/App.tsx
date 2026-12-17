import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calculator,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Cloud,
  CloudCheck,
  Layers,
  List,
  LogOut,
  Minus,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Settings,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  ensureWeeklyCloudBackup,
  formatCloudSyncError,
  signInWithGoogle,
  logoutUser,
  saveBannerToFirestore,
  saveCatalogSettingsToFirestore,
  saveUserDataToFirestore,
  subscribeToUserCloudData,
} from './utils/firebase';
import { AddDropModal } from './components/AddDropModal';
import { CatalogManagerView } from './components/CatalogManagerView';
import { ForecastModal } from './components/ForecastModal';
import { ImportBackupModal } from './components/ImportBackupModal';
import { ResourceCalculatorModal } from './components/ResourceCalculatorModal';
import { ChangelogModal, SettingsModal } from './components/SettingsModal';
import { StatisticsView } from './components/StatisticsView';
import {
  BrandStarIcon,
  CatalogIcon,
  IconRefreshContext,
  ItemMetaLine,
  KindFilterToggle,
  NavTabs,
  NoticeBanner,
  NumberInput,
  OutcomeBadge,
  RankFilterToggle,
  SearchInput,
  SegmentedToggle,
  ShowMoreButton,
  SplitActionButton,
  Tooltip,
  UndoToast,
} from './components/UiControls';
import type {
  BannerId,
  BannersStore,
  BannerState,
  CatalogItem,
  ComputedBannerStats,
  ComputedDropRow,
  CustomCatalogStore,
  DropEvent,
  ItemKind,
  ItemOverride,
  ItemRank,
} from './types/wish';
import { loadResourceData } from './utils/resourceCalculator';
import {
  applyItemOverrides,
  BANNER_META,
  BANNER_ORDER,
  buildCatalogMap,
  cleanupDuplicateCustomItems,
  computeBannerStats,
  createEmptyBannersStore,
  createEmptyCustomCatalog,
  DEFAULT_STANDARD_5STAR_IDS,
  findOfficialItemByName,
  formatConstellationOrRefinement,
  formatDropGameTime,
  hasAnyWishOrCatalogData,
  normalizeBannersStore,
  normalizeCustomCatalog,
  normalizeNameKey,
  supportsRateUpTracking,
} from './utils/wishCalculator';

function pluralizeRu(count: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(count));
  const mod100 = abs % 100;
  if (mod100 >= 11 && mod100 <= 14) return many;
  const mod10 = abs % 10;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

const STORAGE_KEY_BANNERS = 'genshin_wishes_banners_v1';
const STORAGE_KEY_CUSTOM = 'genshin_wishes_custom_catalog_v1';
const STORAGE_KEY_OFFICIAL_CATALOG = 'genshin_wishes_official_catalog_v1';
const STORAGE_KEY_HIDDEN_BANNERS = 'genshin_wishes_hidden_banners_v1';
const STORAGE_KEY_SHOW_RECENT_IN_ADD_MODAL = 'genshin_wishes_show_recent_in_add_modal_v1';
const STORAGE_KEY_SHOW_DATE_COLUMN = 'genshin_wishes_show_date_column_v1';

type AppTab = 'banners' | 'statistics' | 'catalog';
type SortMode = 'newest' | 'oldest';
type DisplayMode = 'flat' | 'cycles';

function loadHiddenBanners(): BannerId[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_HIDDEN_BANNERS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter((id): id is BannerId =>
      BANNER_ORDER.includes(id as BannerId)
    );
    // Keep at least one banner visible
    return valid.length >= BANNER_ORDER.length ? [] : valid;
  } catch {
    return [];
  }
}

function loadShowRecentInAddModal(): boolean {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_SHOW_RECENT_IN_ADD_MODAL);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

function loadShowDateColumn(): boolean {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_SHOW_DATE_COLUMN);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

function loadBannersStore(): BannersStore {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_BANNERS);
    if (!raw) return createEmptyBannersStore();
    return normalizeBannersStore(JSON.parse(raw));
  } catch {
    return createEmptyBannersStore();
  }
}

function loadCustomCatalog(): CustomCatalogStore {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_CUSTOM);
    if (!raw) return createEmptyCustomCatalog();
    return normalizeCustomCatalog(JSON.parse(raw));
  } catch {
    return createEmptyCustomCatalog();
  }
}

function loadCachedOfficialCatalog(): {
  items: CatalogItem[];
  updatedAt: number | null;
} {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_OFFICIAL_CATALOG);
    if (!raw) return { items: [], updatedAt: null };
    const parsed = JSON.parse(raw) as { items?: CatalogItem[]; updatedAt?: number };
    return {
      items: Array.isArray(parsed.items) ? parsed.items : [],
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : null,
    };
  } catch {
    return { items: [], updatedAt: null };
  }
}

function serializeBannerState(state: BannerState): string {
  return JSON.stringify({
    emptyPulls: Math.max(0, Math.min(1000, Math.round(Number(state.emptyPulls) || 0))),
    drops: Array.isArray(state.drops) ? state.drops : [],
  });
}

function serializeCatalogStore(catalog: CustomCatalogStore): string {
  return JSON.stringify({
    customItems: Array.isArray(catalog.customItems) ? catalog.customItems : [],
    iconOverrides: catalog.iconOverrides ?? {},
    itemOverrides: catalog.itemOverrides ?? {},
    ignoredSyncIds: Array.isArray(catalog.ignoredSyncIds) ? catalog.ignoredSyncIds : [],
  });
}

const GITHUB_CATALOG_JSON_URL =
  'https://raw.githubusercontent.com/Shigobik/Genshin/main/data/wish-catalog.json';

async function fetchCatalogFromUrl(
  url: string,
  signal?: AbortSignal
): Promise<{ items: CatalogItem[]; updatedAt: number } | null> {
  try {
    const res = await fetch(url, { signal });
    const cType = res.headers.get('content-type') || '';
    if (!res.ok || cType.includes('text/html')) return null;
    const data = (await res.json()) as { items?: CatalogItem[]; updatedAt?: number };
    if (!Array.isArray(data?.items)) return null;
    return {
      items: data.items,
      updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    return null;
  }
}

async function fetchOfficialCatalogJson(options?: {
  bustCache?: boolean;
  signal?: AbortSignal;
}): Promise<{ items: CatalogItem[]; updatedAt: number } | null> {
  const qs = options?.bustCache ? `?t=${Date.now()}` : '';

  if (options?.bustCache) {
    const [githubRes, localRes] = await Promise.allSettled([
      fetchCatalogFromUrl(`${GITHUB_CATALOG_JSON_URL}${qs}`, options.signal),
      fetchCatalogFromUrl(`./data/wish-catalog.json${qs}`, options.signal),
    ]);

    if (
      (githubRes.status === 'rejected' &&
        githubRes.reason instanceof Error &&
        githubRes.reason.name === 'AbortError') ||
      (localRes.status === 'rejected' &&
        localRes.reason instanceof Error &&
        localRes.reason.name === 'AbortError')
    ) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const githubData = githubRes.status === 'fulfilled' ? githubRes.value : null;
    const localData = localRes.status === 'fulfilled' ? localRes.value : null;

    if (githubData && localData) {
      return localData.updatedAt > githubData.updatedAt ? localData : githubData;
    }
    return githubData ?? localData;
  }

  const localData = await fetchCatalogFromUrl(`./data/wish-catalog.json${qs}`, options?.signal);
  if (localData) return localData;

  return fetchCatalogFromUrl(`${GITHUB_CATALOG_JSON_URL}${qs}`, options?.signal);
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('banners');
  const [selectedBanner, setSelectedBanner] = useState<BannerId>('character');

  const initialCachedCatalog = useMemo(() => loadCachedOfficialCatalog(), []);
  const [officialCatalog, setOfficialCatalog] = useState<CatalogItem[]>(
    () => initialCachedCatalog.items
  );
  const [catalogUpdatedAt, setCatalogUpdatedAt] = useState<number | null>(
    () => initialCachedCatalog.updatedAt
  );
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [iconRefreshVersion, setIconRefreshVersion] = useState(0);

  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingItemId, setSyncingItemId] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const [banners, setBanners] = useState<BannersStore>(() => loadBannersStore());
  const [customCatalog, setCustomCatalog] = useState<CustomCatalogStore>(() =>
    loadCustomCatalog()
  );

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  // Banner table controls
  const [searchQuery, setSearchQuery] = useState('');
  const [rankFilter, setRankFilter] = useState<'all' | 5 | 4>('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'character' | 'weapon'>('all');
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('flat');
  const [visibleLimit, setVisibleLimit] = useState(80);
  const [visibleCyclesLimit, setVisibleCyclesLimit] = useState(12);
  const [collapsedCycles, setCollapsedCycles] = useState<Set<string>>(() => new Set());
  const [editingEmptyPulls, setEditingEmptyPulls] = useState(false);
  const [emptyPullsDraft, setEmptyPullsDraft] = useState('0');

  // Modals & Undo
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [resourceCalcOpen, setResourceCalcOpen] = useState(false);
  const [forecastOpen, setForecastOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<ComputedDropRow | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [hiddenBanners, setHiddenBanners] = useState<BannerId[]>(() => loadHiddenBanners());
  const [showRecentInAddModal, setShowRecentInAddModal] = useState<boolean>(() =>
    loadShowRecentInAddModal()
  );
  const [showDateColumn, setShowDateColumn] = useState<boolean>(() => loadShowDateColumn());
  const [createCustomOpen, setCreateCustomOpen] = useState(false);
  const [createCustomInitialName, setCreateCustomInitialName] = useState('');

  const [undoToasts, setUndoToasts] = useState<
    Array<{
      id: string;
      label: string;
      banners: BannersStore;
      customCatalog?: CustomCatalogStore;
    }>
  >([]);

  const pushUndoToast = useCallback(
    (label: string, snapshotBanners: BannersStore, snapshotCatalog?: CustomCatalogStore) => {
      const toastId = `undo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setUndoToasts((prev) => [
        ...prev,
        { id: toastId, label, banners: snapshotBanners, customCatalog: snapshotCatalog },
      ]);
    },
    []
  );

  const appendUniqueCustomItems = useCallback((newCustomItems: CatalogItem[]) => {
    if (newCustomItems.length === 0) return;
    setCustomCatalog((prev) => {
      const existingIds = new Set(prev.customItems.map((c) => c.id));
      const uniqueNew = newCustomItems.filter((c) => !existingIds.has(c.id));
      return uniqueNew.length > 0
        ? { ...prev, customItems: [...uniqueNew, ...prev.customItems] }
        : prev;
    });
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_BANNERS, JSON.stringify(banners));
    } catch {
      // Ignore storage quota errors
    }
  }, [banners]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_CUSTOM, JSON.stringify(customCatalog));
    } catch {
      // Ignore storage quota errors
    }
  }, [customCatalog]);

  const visibleBanners = useMemo(() => {
    const hiddenSet = new Set(hiddenBanners);
    const list = BANNER_ORDER.filter((id) => !hiddenSet.has(id));
    return list.length > 0 ? list : BANNER_ORDER;
  }, [hiddenBanners]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY_HIDDEN_BANNERS,
        JSON.stringify(hiddenBanners)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [hiddenBanners]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY_SHOW_RECENT_IN_ADD_MODAL,
        String(showRecentInAddModal)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [showRecentInAddModal]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_SHOW_DATE_COLUMN, String(showDateColumn));
    } catch {
      // Ignore storage quota errors
    }
  }, [showDateColumn]);

  useEffect(() => {
    if (!visibleBanners.includes(selectedBanner)) {
      setSelectedBanner(visibleBanners[0]);
      setEditingEmptyPulls(false);
      setVisibleLimit(80);
      setVisibleCyclesLimit(12);
    }
  }, [visibleBanners, selectedBanner]);

  const bannersRef = useRef(banners);
  bannersRef.current = banners;
  const customCatalogRef = useRef(customCatalog);
  customCatalogRef.current = customCatalog;
  const firebaseUserRef = useRef<User | null>(firebaseUser);
  firebaseUserRef.current = firebaseUser;

  const cloudReadyRef = useRef(false);
  const lastSyncedBannerJsonRef = useRef<Partial<Record<BannerId, string>>>({});
  const lastSyncedCatalogJsonRef = useRef<string>('');
  const pendingBannersRef = useRef<Set<BannerId>>(new Set());
  const pendingCatalogRef = useRef(false);
  const flushTimerRef = useRef<number | null>(null);
  const isFlushingRef = useRef(false);
  const weeklyBackupTimerRef = useRef<number | null>(null);
  const weeklyBackupCheckedUidRef = useRef<string | null>(null);

  const flushCloudChanges = useCallback(async () => {
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }

    const user = firebaseUserRef.current;
    if (!user || !cloudReadyRef.current || isFlushingRef.current) return;

    const bannerIdsToSave = [...pendingBannersRef.current];
    const shouldSaveCatalog = pendingCatalogRef.current;
    if (bannerIdsToSave.length === 0 && !shouldSaveCatalog) return;

    pendingBannersRef.current.clear();
    pendingCatalogRef.current = false;
    isFlushingRef.current = true;
    setCloudSyncing(true);
    setCloudError(null);

    try {
      for (const id of bannerIdsToSave) {
        const snapshotState = bannersRef.current[id];
        await saveBannerToFirestore(user.uid, id, snapshotState);
        lastSyncedBannerJsonRef.current[id] = serializeBannerState(snapshotState);
      }

      if (shouldSaveCatalog) {
        const snapshotCatalog = customCatalogRef.current;
        await saveCatalogSettingsToFirestore(user.uid, snapshotCatalog);
        lastSyncedCatalogJsonRef.current = serializeCatalogStore(snapshotCatalog);
      }
    } catch (err) {
      for (const id of bannerIdsToSave) pendingBannersRef.current.add(id);
      if (shouldSaveCatalog) pendingCatalogRef.current = true;
      setCloudError(formatCloudSyncError(err));
    } finally {
      isFlushingRef.current = false;
      setCloudSyncing(false);

      // If more changes arrived while flushing, schedule another quick flush
      if (pendingBannersRef.current.size > 0 || pendingCatalogRef.current) {
        flushTimerRef.current = window.setTimeout(() => {
          void flushCloudChanges();
        }, 800);
      }
    }
  }, []);

  const scheduleCloudFlush = useCallback(() => {
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
    }
    flushTimerRef.current = window.setTimeout(() => {
      void flushCloudChanges();
    }, 800);
  }, [flushCloudChanges]);

  useEffect(() => {
    let unsubCloud: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, (u) => {
      if (unsubCloud) {
        unsubCloud();
        unsubCloud = null;
      }
      if (flushTimerRef.current !== null) {
        window.clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }

      if (weeklyBackupTimerRef.current !== null) {
        window.clearTimeout(weeklyBackupTimerRef.current);
        weeklyBackupTimerRef.current = null;
      }

      pendingBannersRef.current.clear();
      pendingCatalogRef.current = false;
      lastSyncedBannerJsonRef.current = {};
      lastSyncedCatalogJsonRef.current = '';
      cloudReadyRef.current = false;
      setCloudError(null);
      setFirebaseUser(u);

      if (!u) {
        weeklyBackupCheckedUidRef.current = null;
        setCloudSyncing(false);
        return;
      }

      const scheduleWeeklyBackupCheck = (uid: string) => {
        if (weeklyBackupCheckedUidRef.current === uid) return;
        if (weeklyBackupTimerRef.current !== null) {
          window.clearTimeout(weeklyBackupTimerRef.current);
        }
        weeklyBackupTimerRef.current = window.setTimeout(() => {
          weeklyBackupTimerRef.current = null;
          if (
            firebaseUserRef.current?.uid !== uid ||
            !cloudReadyRef.current ||
            weeklyBackupCheckedUidRef.current === uid
          ) {
            return;
          }
          weeklyBackupCheckedUidRef.current = uid;
          void ensureWeeklyCloudBackup(
            uid,
            bannersRef.current,
            customCatalogRef.current
          ).catch(() => {});
        }, 1500);
      };

      setCloudSyncing(true);
      unsubCloud = subscribeToUserCloudData(u.uid, {
        onBannerSnapshot: (bannerId, remoteData, meta) => {
          if (meta.hasPendingWrites) return;
          if (!remoteData) return;

          const remoteJson = serializeBannerState(remoteData);
          if (pendingBannersRef.current.has(bannerId)) return;

          lastSyncedBannerJsonRef.current[bannerId] = remoteJson;
          if (remoteJson !== serializeBannerState(bannersRef.current[bannerId])) {
            setBanners((prev) => ({ ...prev, [bannerId]: remoteData }));
          }
        },
        onCatalogSnapshot: (remoteCatalog, meta) => {
          if (meta.hasPendingWrites) return;
          if (!remoteCatalog) return;

          const remoteJson = serializeCatalogStore(remoteCatalog);
          if (pendingCatalogRef.current) return;

          lastSyncedCatalogJsonRef.current = remoteJson;
          if (remoteJson !== serializeCatalogStore(customCatalogRef.current)) {
            setCustomCatalog(remoteCatalog);
          }
        },
        onInitialSyncReady: (hasAnyCloudData) => {
          cloudReadyRef.current = true;

          if (!hasAnyCloudData) {
            // Brand-new cloud account: upload existing local state if any
            if (hasAnyWishOrCatalogData(bannersRef.current, customCatalogRef.current)) {
              for (const id of BANNER_ORDER) pendingBannersRef.current.add(id);
              pendingCatalogRef.current = true;
              void flushCloudChanges().then(() => {
                scheduleWeeklyBackupCheck(u.uid);
              });
              return;
            }
          }

          for (const id of BANNER_ORDER) {
            if (!lastSyncedBannerJsonRef.current[id]) {
              lastSyncedBannerJsonRef.current[id] = serializeBannerState(bannersRef.current[id]);
            }
          }
          if (!lastSyncedCatalogJsonRef.current) {
            lastSyncedCatalogJsonRef.current = serializeCatalogStore(customCatalogRef.current);
          }
          setCloudSyncing(false);
          scheduleWeeklyBackupCheck(u.uid);
        },
        onError: (err) => {
          setCloudError(formatCloudSyncError(err));
          setCloudSyncing(false);
        },
      });
    });

    return () => {
      if (unsubCloud) unsubCloud();
      unsubAuth();
      if (flushTimerRef.current !== null) {
        window.clearTimeout(flushTimerRef.current);
      }
      if (weeklyBackupTimerRef.current !== null) {
        window.clearTimeout(weeklyBackupTimerRef.current);
      }
    };
  }, [flushCloudChanges]);

  useEffect(() => {
    if (!firebaseUser || !cloudReadyRef.current) return;
    let changed = false;
    for (const id of BANNER_ORDER) {
      const nextJson = serializeBannerState(banners[id]);
      if (nextJson !== lastSyncedBannerJsonRef.current[id]) {
        pendingBannersRef.current.add(id);
        changed = true;
      }
    }
    if (changed) {
      scheduleCloudFlush();
    }
  }, [banners, firebaseUser, scheduleCloudFlush]);

  useEffect(() => {
    if (!firebaseUser || !cloudReadyRef.current) return;
    const nextJson = serializeCatalogStore(customCatalog);
    if (nextJson !== lastSyncedCatalogJsonRef.current) {
      pendingCatalogRef.current = true;
      scheduleCloudFlush();
    }
  }, [customCatalog, firebaseUser, scheduleCloudFlush]);

  useEffect(() => {
    const handlePageHide = () => {
      if (pendingBannersRef.current.size > 0 || pendingCatalogRef.current) {
        void flushCloudChanges();
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        handlePageHide();
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [flushCloudChanges]);

  const handleManualCloudSync = async () => {
    if (!firebaseUser) {
      setCloudError(null);
      try {
        await signInWithGoogle();
      } catch (err) {
        setCloudError(formatCloudSyncError(err));
      }
      return;
    }

    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    pendingBannersRef.current.clear();
    pendingCatalogRef.current = false;

    setCloudSyncing(true);
    setCloudError(null);
    try {
      await saveUserDataToFirestore(firebaseUser.uid, banners, customCatalog);
      for (const id of BANNER_ORDER) {
        lastSyncedBannerJsonRef.current[id] = serializeBannerState(banners[id]);
      }
      lastSyncedCatalogJsonRef.current = serializeCatalogStore(customCatalog);
    } catch (err) {
      setCloudError(formatCloudSyncError(err));
    } finally {
      setCloudSyncing(false);
    }
  };

  useEffect(() => {
    if (officialCatalog.length === 0) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEY_OFFICIAL_CATALOG,
        JSON.stringify({ items: officialCatalog, updatedAt: catalogUpdatedAt })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [officialCatalog, catalogUpdatedAt]);

  useEffect(() => {
    // Only fetch from local server disk/seed when browser cache is empty or user clicks retry
    if (officialCatalog.length > 0 && reloadNonce === 0) {
      return;
    }

    const controller = new AbortController();
    setCatalogError(null);

    const loadCatalog = async () => {
      try {
        const data = await fetchOfficialCatalogJson({
          bustCache: reloadNonce > 0,
          signal: controller.signal,
        });
        if (!data) {
          throw new Error('Catalog file not found');
        }

        const ignoredSet = new Set(customCatalog.ignoredSyncIds ?? []);
        const prevMap = new Map(officialCatalog.map((i) => [i.id, i]));
        const nextItems =
          ignoredSet.size > 0 && prevMap.size > 0
            ? data.items.map((item) =>
                ignoredSet.has(item.id) && prevMap.has(item.id) ? prevMap.get(item.id)! : item
              )
            : data.items;
        setOfficialCatalog(nextItems);
        setCatalogUpdatedAt(data.updatedAt);
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return;
        setCatalogError('Не удалось загрузить каталог. Ваши локальные данные сохранены.');
      }
    };

    loadCatalog();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadNonce]);

  const mergedCatalog = useMemo(() => {
    const list: CatalogItem[] = [];
    for (const item of officialCatalog) {
      list.push(applyItemOverrides(item, customCatalog));
    }
    for (const item of customCatalog.customItems) {
      list.push(applyItemOverrides(item, customCatalog));
    }
    return list;
  }, [officialCatalog, customCatalog]);

  const catalogMap = useMemo(
    () => buildCatalogMap(officialCatalog, customCatalog),
    [officialCatalog, customCatalog]
  );

  const accountItemCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const id of BANNER_ORDER) {
      for (const drop of banners[id].drops) {
        counts.set(drop.itemId, (counts.get(drop.itemId) ?? 0) + 1);
      }
    }
    return counts;
  }, [banners]);

  const bannerStats = useMemo<Record<BannerId, ComputedBannerStats>>(() => {
    return {
      character: computeBannerStats('character', banners.character, catalogMap, accountItemCounts),
      weapon: computeBannerStats('weapon', banners.weapon, catalogMap, accountItemCounts),
      standard: computeBannerStats('standard', banners.standard, catalogMap, accountItemCounts),
      chronicled: computeBannerStats('chronicled', banners.chronicled, catalogMap, accountItemCounts),
      beginner: computeBannerStats('beginner', banners.beginner, catalogMap, accountItemCounts),
    };
  }, [banners, catalogMap, accountItemCounts]);

  const frequentItems = useMemo(() => {
    return [...accountItemCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([itemId]) => catalogMap.get(itemId))
      .filter((item): item is CatalogItem => Boolean(item));
  }, [accountItemCounts, catalogMap]);

  const activeStat = bannerStats[selectedBanner];
  const activeMeta = BANNER_META[selectedBanner];

  const adjustEmptyPulls = useCallback(
    (bannerId: BannerId, delta: number) => {
      setBanners((prev) => {
        const current = prev[bannerId];
        const nextEmpty = Math.max(0, current.emptyPulls + delta);
        if (nextEmpty === current.emptyPulls) return prev;
        return {
          ...prev,
          [bannerId]: { ...current, emptyPulls: nextEmpty },
        };
      });
    },
    []
  );

  const handleSaveManualEmptyPulls = () => {
    const raw = emptyPullsDraft.trim().replace(',', '.');
    const delta = Math.round(Number(raw));
    if (raw !== '' && Number.isFinite(delta) && delta !== 0) {
      adjustEmptyPulls(selectedBanner, delta);
    }
    setEditingEmptyPulls(false);
  };

  const handleSaveDrop = (payload: {
    editId?: string;
    bannerId: BannerId;
    items: Array<{ itemId: string; step: number; note?: string }>;
    nextEmptyPulls?: number;
  }) => {
    setBanners((prev) => {
      const target = prev[payload.bannerId];
      if (payload.editId && payload.items[0]) {
        const edited = payload.items[0];
        return {
          ...prev,
          [payload.bannerId]: {
            ...target,
            drops: target.drops.map((d) => {
              if (d.id !== payload.editId) return d;
              const updated: DropEvent = {
                id: d.id,
                itemId: edited.itemId,
                step: edited.step,
                ...(d.gameTime ? { gameTime: d.gameTime } : {}),
                createdAt: d.createdAt,
              };
              if (edited.note !== undefined && edited.note !== '') {
                updated.note = edited.note;
              }
              return updated;
            }),
          },
        };
      }

      const now = Date.now();
      const newDrops: DropEvent[] = payload.items.map((item, idx) => {
        const drop: DropEvent = {
          id: `drop_${now}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
          itemId: item.itemId,
          step: item.step,
          createdAt: now + idx,
        };
        if (item.note !== undefined && item.note !== '') {
          drop.note = item.note;
        }
        return drop;
      });

      return {
        ...prev,
        [payload.bannerId]: {
          drops: [...target.drops, ...newDrops],
          emptyPulls:
            payload.nextEmptyPulls !== undefined
              ? Math.max(0, payload.nextEmptyPulls)
              : target.emptyPulls,
        },
      };
    });

    setSelectedBanner(payload.bannerId);
    setAddModalOpen(false);
    setEditingRow(null);
  };

  const handleDeleteRow = (row: ComputedDropRow) => {
    pushUndoToast(`Удалено: ${row.item.name}`, banners);
    setBanners((prev) => ({
      ...prev,
      [row.bannerId]: {
        ...prev[row.bannerId],
        drops: prev[row.bannerId].drops.filter((d) => d.id !== row.id),
      },
    }));
  };

  const filteredRows = useMemo(() => {
    const q = normalizeNameKey(searchQuery);
    const list = activeStat.rows.filter((row) => {
      if (rankFilter !== 'all' && row.item.rank !== rankFilter) return false;
      if (kindFilter !== 'all' && row.item.kind !== kindFilter) return false;
      if (q) {
        const matchName = normalizeNameKey(row.item.name).includes(q);
        const matchRoute = row.item.route
          ? normalizeNameKey(row.item.route).includes(q)
          : false;
        const matchNote = row.note ? normalizeNameKey(row.note).includes(q) : false;
        const formattedDate = formatDropGameTime(row.gameTime);
        const matchDate = formattedDate
          ? normalizeNameKey(formattedDate.full).includes(q)
          : false;
        if (!matchName && !matchRoute && !matchNote && !matchDate) return false;
      }
      return true;
    });

    list.sort((a, b) =>
      sortMode === 'newest' ? b.index - a.index : a.index - b.index
    );

    return list;
  }, [activeStat.rows, searchQuery, rankFilter, kindFilter, sortMode]);

  // Group rows into 5★ cycles (current open cycle + each completed 5★ cycle)
  const cycleGroups = useMemo(() => {
    const chronological = [...activeStat.rows];
    const groups: Array<{
      id: string;
      title: string;
      fiveStarRow: ComputedDropRow | null;
      rows: ComputedDropRow[];
      pullsCount: number;
    }> = [];

    let currentRows: ComputedDropRow[] = [];
    for (const row of chronological) {
      currentRows.push(row);
      if (row.item.rank === 5) {
        groups.push({
          id: `cycle_${row.id}`,
          title: row.item.name,
          fiveStarRow: row,
          rows: sortMode === 'newest' ? [...currentRows].reverse() : [...currentRows],
          pullsCount: row.pityCount,
        });
        currentRows = [];
      }
    }

    if (currentRows.length > 0 || activeStat.emptyPulls > 0) {
      groups.push({
        id: 'cycle_current',
        title: 'Текущий цикл',
        fiveStarRow: null,
        rows: sortMode === 'newest' ? [...currentRows].reverse() : [...currentRows],
        pullsCount: activeStat.pity5Now,
      });
    }

    const q = normalizeNameKey(searchQuery);
    const orderedGroups = sortMode === 'newest' ? [...groups].reverse() : groups;
    return orderedGroups
      .map((g) => ({
        ...g,
        rows: g.rows.filter((r) => {
          if (rankFilter !== 'all' && r.item.rank !== rankFilter) return false;
          if (kindFilter !== 'all' && r.item.kind !== kindFilter) return false;
          if (!q) return true;
          return (
            normalizeNameKey(r.item.name).includes(q) ||
            Boolean(r.item.route && normalizeNameKey(r.item.route).includes(q))
          );
        }),
      }))
      .filter((g) => g.rows.length > 0 || g.id === 'cycle_current');
  }, [activeStat, searchQuery, rankFilter, kindFilter, sortMode]);

  const toggleCycleCollapse = (cycleId: string) => {
    setCollapsedCycles((prev) => {
      const next = new Set(prev);
      if (next.has(cycleId)) next.delete(cycleId);
      else next.add(cycleId);
      return next;
    });
  };

  const areAllCyclesCollapsed =
    cycleGroups.length > 0 && cycleGroups.every((c) => collapsedCycles.has(c.id));

  const handleToggleAllCycles = () => {
    if (displayMode !== 'cycles' || cycleGroups.length === 0) return;
    setCollapsedCycles((prev) => {
      const next = new Set(prev);
      if (areAllCyclesCollapsed) {
        for (const c of cycleGroups) next.delete(c.id);
      } else {
        for (const c of cycleGroups) next.add(c.id);
      }
      return next;
    });
  };

  const handleSyncAllCatalog = async () => {
    setSyncingAll(true);
    setSyncError(null);
    setSyncMessage(null);
    try {
      const data = await fetchOfficialCatalogJson({ bustCache: true });
      if (!data) {
        throw new Error('Не удалось получить обновленный каталог из репозитория GitHub.');
      }

      const ignoredSet = new Set(customCatalog.ignoredSyncIds ?? []);
      const prevOfficialMap = new Map(officialCatalog.map((i) => [i.id, i]));
      const nextOfficial = data.items.map((fresh) =>
        ignoredSet.has(fresh.id) && prevOfficialMap.has(fresh.id)
          ? prevOfficialMap.get(fresh.id)!
          : fresh
      );
      for (const prevItem of officialCatalog) {
        if (ignoredSet.has(prevItem.id) && !nextOfficial.some((n) => n.id === prevItem.id)) {
          nextOfficial.push(prevItem);
        }
      }

      // Overwrite edits except ignored items and user-created custom items
      const customIds = new Set(customCatalog.customItems.map((c) => c.id));
      const keptIconOverrides: Record<string, string> = {};
      for (const [id, img] of Object.entries(customCatalog.iconOverrides)) {
        if (ignoredSet.has(id) || customIds.has(id)) {
          keptIconOverrides[id] = img;
        }
      }
      const keptItemOverrides: Record<string, ItemOverride> = {};
      for (const [id, ov] of Object.entries(customCatalog.itemOverrides ?? {})) {
        if (ignoredSet.has(id) || customIds.has(id)) {
          keptItemOverrides[id] = ov;
        }
      }
      const prunedCustomCatalog: CustomCatalogStore = {
        ...customCatalog,
        iconOverrides: keptIconOverrides,
        itemOverrides: keptItemOverrides,
      };

      const { cleanedCustomCatalog, updatedBanners, cleanedCount } = cleanupDuplicateCustomItems(
        prunedCustomCatalog,
        nextOfficial,
        banners
      );

      setOfficialCatalog(nextOfficial);
      setCatalogUpdatedAt(data.updatedAt);
      setCatalogError(null);
      setCustomCatalog(cleanedCustomCatalog);
      if (cleanedCount > 0) {
        setBanners(updatedBanners);
      }
      setIconRefreshVersion(Date.now());
      void loadResourceData(true);

      const details: string[] = [];
      if (cleanedCount > 0) details.push(`объединено своих записей: ${cleanedCount}`);
      if (ignoredSet.size > 0) details.push(`пропущено защищённых: ${ignoredSet.size}`);
      const detailsText = details.length > 0 ? ` (${details.join(', ')})` : '';
      setSyncMessage(
        `Каталог синхронизирован с репозиторием GitHub: ${nextOfficial.length} записей${detailsText}.`
      );
    } catch (err: unknown) {
      setSyncError(
        err instanceof Error
          ? err.message
          : 'Не удалось обновить каталог из репозитория.'
      );
    } finally {
      setSyncingAll(false);
    }
  };

  const handleSyncOneItem = async (itemId: string) => {
    if (customCatalog.ignoredSyncIds?.includes(itemId)) return;
    setSyncingItemId(itemId);
    setSyncError(null);
    setSyncMessage(null);
    try {
      const data = await fetchOfficialCatalogJson({ bustCache: true });
      if (!data) {
        throw new Error('Не удалось загрузить данные из репозитория.');
      }

      const customItem = customCatalog.customItems.find((c) => c.id === itemId);
      if (customItem) {
        const matchedOfficial = findOfficialItemByName(customItem, data.items);
        if (!matchedOfficial) {
          throw new Error(`Запись «${customItem.name}» не найдена во внешней базе.`);
        }

        const ignoredSet = new Set(customCatalog.ignoredSyncIds ?? []);
        const nextOfficial = officialCatalog.some((i) => i.id === matchedOfficial.id)
          ? officialCatalog.map((i) =>
              i.id === matchedOfficial.id && !ignoredSet.has(matchedOfficial.id)
                ? matchedOfficial
                : i
            )
          : [...officialCatalog, matchedOfficial];

        const { cleanedCustomCatalog, updatedBanners, cleanedCount } = cleanupDuplicateCustomItems(
          customCatalog,
          nextOfficial,
          banners,
          { targetIds: new Set([itemId]) }
        );

        const nextIcons = { ...cleanedCustomCatalog.iconOverrides };
        const nextItems = { ...(cleanedCustomCatalog.itemOverrides ?? {}) };
        if (!ignoredSet.has(matchedOfficial.id)) {
          delete nextIcons[matchedOfficial.id];
          delete nextItems[matchedOfficial.id];
        }

        setOfficialCatalog(nextOfficial);
        setCatalogUpdatedAt(data.updatedAt);
        setIconRefreshVersion(Date.now());
        setCustomCatalog({
          ...cleanedCustomCatalog,
          iconOverrides: nextIcons,
          itemOverrides: nextItems,
        });
        if (cleanedCount > 0) {
          setBanners(updatedBanners);
        }

        setSyncMessage(
          `Запись «${customItem.name}» объединена с «${matchedOfficial.name}» и обновлена.`
        );
        return;
      }

      const freshItem = data.items.find((i) => i.id === itemId) ?? null;
      if (!freshItem) {
        throw new Error('Запись не найдена в репозитории.');
      }

      setOfficialCatalog((prev) =>
        prev.some((i) => i.id === itemId)
          ? prev.map((i) => (i.id === itemId ? freshItem : i))
          : [...prev, freshItem]
      );
      setCatalogUpdatedAt(data.updatedAt);
      setIconRefreshVersion(Date.now());

      setCustomCatalog((prev) => {
        const nextIcons = { ...prev.iconOverrides };
        delete nextIcons[itemId];
        const nextItems = { ...(prev.itemOverrides ?? {}) };
        delete nextItems[itemId];
        return {
          ...prev,
          iconOverrides: nextIcons,
          itemOverrides: nextItems,
        };
      });

      setSyncMessage(`Запись «${freshItem.name}» обновлена.`);
    } catch (err: unknown) {
      setSyncError(
        err instanceof Error ? err.message : 'Не удалось обновить эту запись.'
      );
    } finally {
      setSyncingItemId(null);
    }
  };

  const handleToggleIgnoreSync = (itemId: string) => {
    setCustomCatalog((prev) => {
      const current = prev.ignoredSyncIds ?? [];
      const exists = current.includes(itemId);
      return {
        ...prev,
        ignoredSyncIds: exists
          ? current.filter((id) => id !== itemId)
          : [...current, itemId],
      };
    });
  };

  const handleSaveItemEdit = (
    itemId: string,
    patch: {
      name: string;
      kind: ItemKind;
      rank: ItemRank;
      isStandard?: boolean;
      customImage?: string;
      resetImage?: boolean;
    }
  ) => {
    setCustomCatalog((prev) => {
      const nextStandard = patch.rank === 5 && Boolean(patch.isStandard);
      const isCustom = prev.customItems.some((c) => c.id === itemId);
      if (isCustom) {
        const nextIcons = { ...prev.iconOverrides };
        delete nextIcons[itemId];
        const nextItemOv = { ...(prev.itemOverrides ?? {}) };
        delete nextItemOv[itemId];
        return {
          ...prev,
          customItems: prev.customItems.map((c) => {
            if (c.id !== itemId) return c;
            const updated: CatalogItem = {
              ...c,
              name: patch.name,
              kind: patch.kind,
              rank: patch.rank,
            };
            if (nextStandard) {
              updated.isStandard = true;
            } else {
              delete updated.isStandard;
            }
            if (patch.resetImage) {
              delete updated.customImage;
            } else if (patch.customImage !== undefined) {
              updated.customImage = patch.customImage;
            }
            return updated;
          }),
          iconOverrides: nextIcons,
          itemOverrides: nextItemOv,
        };
      }

      const base = officialCatalog.find((o) => o.id === itemId);
      const defaultStandard =
        patch.rank === 5 && DEFAULT_STANDARD_5STAR_IDS.has(itemId);
      const nextItemOv = { ...(prev.itemOverrides ?? {}) };
      const ov: ItemOverride = {};
      if (!base || patch.name !== base.name) ov.name = patch.name;
      if (!base || patch.kind !== base.kind) ov.kind = patch.kind;
      if (!base || patch.rank !== base.rank) ov.rank = patch.rank;
      if (nextStandard !== defaultStandard) ov.isStandard = nextStandard;

      if (Object.keys(ov).length > 0) {
        nextItemOv[itemId] = ov;
      } else {
        delete nextItemOv[itemId];
      }

      const nextIcons = { ...prev.iconOverrides };
      if (patch.resetImage) {
        delete nextIcons[itemId];
      } else if (patch.customImage !== undefined) {
        nextIcons[itemId] = patch.customImage;
      }

      return {
        ...prev,
        iconOverrides: nextIcons,
        itemOverrides: nextItemOv,
      };
    });
  };

  const renderTableHeaderRow = (inCycle = false) => {
    const thBase = inCycle
      ? 'py-3 text-xs font-medium text-ink-muted'
      : 'py-3 text-xs font-medium text-ink-muted sticky top-16 z-20 bg-surface-sub shadow-[inset_0_-1px_0_0_var(--color-line)]';

    return (
      <tr
        className={`${
          inCycle ? 'bg-surface-sub/45' : 'bg-surface-sub'
        } text-xs font-medium text-ink-muted`}
      >
        <th className={`${thBase} pl-3 pr-2 w-16 text-right whitespace-nowrap first:rounded-tl-xl`}>
          Гарант
        </th>
        <th className={`${thBase} px-2 w-14 text-right whitespace-nowrap`}>
          Всего
        </th>
        <th className={`${thBase} pl-3 pr-3`}>
          Персонаж / Оружие
        </th>
        <th className={`${thBase} px-3 sm:w-28 whitespace-nowrap hidden sm:table-cell`}>
          Количество
        </th>
        {showDateColumn && (
          <th className={`${thBase} px-3 md:w-36 whitespace-nowrap hidden md:table-cell`}>
            Дата
          </th>
        )}
        <th className={`${thBase} pl-2 pr-4 w-24 text-right whitespace-nowrap last:rounded-tr-xl`}>
          Действия
        </th>
      </tr>
    );
  };

  const renderDropRow = (row: ComputedDropRow) => {
    const formattedDate = formatDropGameTime(row.gameTime);
    const hasCustomNote = Boolean(row.note && !/^\d{4}-\d{2}-\d{2}$/.test(row.note.trim()));

    return (
      <tr
        key={row.id}
        className={`transition-colors ${
          row.item.rank === 5
            ? 'bg-amber-500/[0.05] hover:bg-amber-500/[0.09]'
            : 'hover:bg-surface-hover'
        }`}
      >
        <td className="py-2.5 pl-3 pr-2 w-16 text-right whitespace-nowrap font-mono-nums">
          <span
            className={`text-sm font-semibold ${
              row.item.rank === 5 ? 'text-accent-hover' : 'text-rarity-4'
            }`}
          >
            {row.pityCount}
          </span>
        </td>
        <td className="py-2.5 px-2 w-14 text-right whitespace-nowrap font-mono-nums text-xs text-ink-muted">
          {row.totalPull}
        </td>
        <td className="py-2.5 pl-3 pr-3">
          <div className="flex items-center justify-between gap-3 md:grid md:grid-cols-[minmax(0,1fr)_7.5rem_minmax(0,0.45fr)] md:items-center min-w-0">
            <div className="flex items-center gap-3 min-w-0">
              <CatalogIcon item={row.item} size="sm" />
              <div className="min-w-0">
                <div
                  className={`font-medium truncate ${
                    row.item.rank === 5 ? 'text-accent-text' : 'text-ink'
                  }`}
                >
                  {row.item.name}
                </div>
                <ItemMetaLine
                  item={row.item}
                  extra={
                    hasCustomNote || (showDateColumn && formattedDate) ? (
                      <>
                        {hasCustomNote && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate text-ink-body">{row.note}</span>
                          </>
                        )}
                        {showDateColumn && formattedDate && (
                          <span className="md:hidden inline-flex items-center gap-1.5 font-mono-nums">
                            <span aria-hidden="true">·</span>
                            <span>{formattedDate.display}</span>
                          </span>
                        )}
                      </>
                    ) : undefined
                  }
                />
              </div>
            </div>

            {row.bannerResult && (
              <div className="flex items-center md:justify-center shrink-0">
                <OutcomeBadge result={row.bannerResult} />
              </div>
            )}
          </div>
        </td>
        <td className="py-2.5 px-3 sm:w-28 whitespace-nowrap font-mono-nums text-xs text-ink-muted hidden sm:table-cell">
          {formatConstellationOrRefinement(row.item.kind, row.occurrenceNumber)}
        </td>
        {showDateColumn && (
          <td className="py-2.5 px-3 md:w-36 whitespace-nowrap font-mono-nums text-xs text-ink-muted hidden md:table-cell">
            {formattedDate ? (
              formattedDate.full !== formattedDate.display ? (
                <Tooltip content={formattedDate.full} className="inline-flex">
                  <span>{formattedDate.display}</span>
                </Tooltip>
              ) : (
                formattedDate.display
              )
            ) : (
              <span className="text-ink-subtle">—</span>
            )}
          </td>
        )}
        <td className="py-2.5 pl-2 pr-4 w-24 text-right whitespace-nowrap">
          <div className="inline-flex items-center gap-1">
            <Tooltip content="Редактировать">
              <button
                type="button"
                onClick={() => {
                  setEditingRow(row);
                  setAddModalOpen(true);
                }}
                aria-label="Редактировать"
                className="p-1.5 rounded-md text-ink-subtle hover:text-ink hover:bg-control cursor-pointer"
              >
                <Pencil className="w-4 h-4" />
              </button>
            </Tooltip>
            <Tooltip content="Удалить">
              <button
                type="button"
                onClick={() => handleDeleteRow(row)}
                aria-label="Удалить"
                className="p-1.5 rounded-md text-ink-subtle hover:text-rose-300 hover:bg-control cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </Tooltip>
          </div>
        </td>
      </tr>
    );
  };

  return (
    <IconRefreshContext.Provider value={iconRefreshVersion}>
    <div className="min-h-screen bg-canvas text-ink flex flex-col">
      {/* Top Bar: fixed 3-zone grid so center nav and neighbors never jump */}
      <header className="border-b border-line bg-canvas/95 sticky top-0 z-30 backdrop-blur-sm">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between md:grid md:grid-cols-[1fr_auto_1fr] gap-4">
          <div className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 justify-self-start">
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('banners');
              }}
              className="inline-flex items-center gap-2.5 text-lg font-semibold tracking-tight text-ink group cursor-pointer"
            >
              <BrandStarIcon className="w-7 h-7 drop-shadow-sm group-hover:scale-105 transition-transform" />
              <span>Архив молитв</span>
            </a>
            <Tooltip content="История версий и изменений" placement="bottom">
              <button
                type="button"
                onClick={() => setChangelogOpen(true)}
                aria-label={`Версия ${__APP_VERSION__}, открыть историю изменений`}
                className="text-[11px] font-mono-nums font-normal text-ink-subtle hover:text-accent-hover transition-colors cursor-pointer px-1.5 py-0.5 rounded hover:bg-surface"
              >
                v{__APP_VERSION__}
              </button>
            </Tooltip>
          </div>

          <nav aria-label="Разделы приложения" className="hidden md:block justify-self-center">
            <NavTabs
              size="header"
              value={activeTab}
              onChange={setActiveTab}
              items={[
                { key: 'banners', label: 'Баннеры' },
                { key: 'statistics', label: 'Статистика' },
                { key: 'catalog', label: 'Каталог и иконки' },
              ]}
            />
          </nav>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0 justify-self-end">
            {firebaseUser && (
              <Tooltip
                content={
                  cloudError
                    ? `${cloudError} Нажмите, чтобы повторить.`
                    : cloudSyncing
                      ? 'Сохранение изменений в облако...'
                      : 'Изменения сохраняются в облако автоматически. Нажмите для полной синхронизации.'
                }
                placement="bottom"
                className="hidden sm:inline-flex"
              >
                <button
                  type="button"
                  onClick={handleManualCloudSync}
                  disabled={cloudSyncing}
                  className={`inline-flex items-center justify-center gap-1.5 min-w-[122px] px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer disabled:opacity-60 transition-colors ${
                    cloudError
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-200 hover:bg-rose-500/25'
                      : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200 hover:bg-emerald-500/25'
                  }`}
                >
                  {cloudSyncing ? (
                    <Cloud className="w-3.5 h-3.5 animate-pulse shrink-0" />
                  ) : (
                    <CloudCheck className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {cloudError ? 'Повторить' : cloudSyncing ? 'Сохранение...' : 'В облаке'}
                  </span>
                </button>
              </Tooltip>
            )}

            <Tooltip content="Настройки" placement="bottom">
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                aria-label="Настройки"
                className="p-2 rounded-lg bg-surface border border-line text-ink-muted hover:text-ink hover:bg-control transition-colors cursor-pointer"
              >
                <Settings className="w-4 h-4" />
              </button>
            </Tooltip>

            {firebaseUser ? (
              <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-surface border border-line text-xs text-ink-body">
                {firebaseUser.photoURL ? (
                  <img
                    src={firebaseUser.photoURL}
                    alt=""
                    className="w-5 h-5 rounded-full object-cover"
                  />
                ) : (
                  <UserIcon className="w-4 h-4 text-accent-hover" />
                )}
                <span className="max-w-[120px] truncate hidden md:inline">
                  {firebaseUser.displayName || firebaseUser.email}
                </span>
                <Tooltip content="Выйти" placement="bottom">
                  <button
                    type="button"
                    onClick={() => logoutUser()}
                    aria-label="Выйти"
                    className="p-1 rounded hover:text-rose-300 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </Tooltip>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleManualCloudSync}
                disabled={cloudSyncing}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-accent text-canvas hover:bg-accent-hover transition-colors cursor-pointer"
              >
                <UserIcon className="w-4 h-4" />
                <span>Войти через Google</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="hidden md:inline-flex items-center px-3.5 py-2 rounded-lg text-xs font-medium bg-surface border border-line text-ink-body hover:text-ink hover:bg-control transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Импорт и копия
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6 flex-1">
        {/* Mobile navigation */}
        <div className="flex md:hidden items-center gap-1 p-1 rounded-lg bg-surface border border-line overflow-x-auto">
          {(
            [
              { key: 'banners', label: 'Баннеры' },
              { key: 'statistics', label: 'Статистика' },
              { key: 'catalog', label: 'Каталог' },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`flex-1 py-2 px-3 rounded-md text-xs font-medium whitespace-nowrap ${
                activeTab === t.key
                  ? 'bg-control text-ink'
                  : 'text-ink-muted'
              }`}
            >
              {t.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="py-2 px-3 rounded-md text-xs font-medium text-ink-muted whitespace-nowrap"
          >
            Импорт
          </button>
        </div>

        {cloudError && (
          <NoticeBanner
            tone="error"
            message={cloudError}
            action={
              firebaseUser
                ? {
                    label: 'Повторить',
                    onClick: handleManualCloudSync,
                    disabled: cloudSyncing,
                    icon: <RotateCcw className="w-3.5 h-3.5" />,
                  }
                : undefined
            }
            onClose={() => setCloudError(null)}
          />
        )}

        {catalogError && (
          <NoticeBanner
            tone="warning"
            message={catalogError}
            action={{
              label: 'Обновить',
              onClick: () => setReloadNonce((n) => n + 1),
              icon: <RotateCcw className="w-3.5 h-3.5" />,
            }}
            onClose={() => setCatalogError(null)}
          />
        )}

        {activeTab === 'banners' && (
          <>
            {/* Visible Banners Strip */}
            <section aria-label="Счётчики по баннерам">
              <div
                className={`grid gap-2.5 ${
                  visibleBanners.length === 1
                    ? 'grid-cols-1'
                    : visibleBanners.length === 2
                      ? 'grid-cols-1 sm:grid-cols-2'
                      : visibleBanners.length === 3
                        ? 'grid-cols-1 sm:grid-cols-3'
                        : visibleBanners.length === 4
                          ? 'grid-cols-2 lg:grid-cols-4'
                          : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
                }`}
              >
                {visibleBanners.map((id) => {
                  const meta = BANNER_META[id];
                  const stat = bannerStats[id];
                  const active = selectedBanner === id;

                  const has5 = meta.has5Star;
                  const softPct = has5 ? (meta.softPity5 / meta.hardPity5) * 100 : 100;
                  const fillPct = has5
                    ? Math.min(100, (stat.pity5Now / meta.hardPity5) * 100)
                    : Math.min(100, (stat.pity4Now / meta.hardPity4) * 100);
                  const baseFillPct = has5 ? Math.min(fillPct, softPct) : fillPct;
                  const softZonePct = has5 ? Math.max(0, fillPct - softPct) : 0;

                  const bannerTitleSizeClass =
                    visibleBanners.length === 1
                      ? 'text-base sm:text-lg lg:text-xl'
                      : visibleBanners.length === 2
                        ? 'text-sm sm:text-base lg:text-lg'
                        : visibleBanners.length === 3
                          ? 'text-sm lg:text-base'
                          : visibleBanners.length === 4
                            ? 'text-xs sm:text-sm'
                            : 'text-xs';

                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setSelectedBanner(id);
                        setEditingEmptyPulls(false);
                        setVisibleLimit(80);
                        setVisibleCyclesLimit(12);
                      }}
                      className={`relative rounded-xl border ${
                        visibleBanners.length === 5 ? 'p-3.5 xl:p-4' : 'p-4'
                      } text-left transition-all cursor-pointer flex flex-col justify-between ${
                        active
                          ? 'bg-surface-active border-accent ring-1 ring-amber-400/50 shadow-[0_8px_24px_-12px_rgba(251,191,36,0.5)]'
                          : 'bg-surface/85 border-line opacity-75 hover:opacity-100 hover:bg-surface-hover hover:border-line-strong'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 min-h-[2.25rem]">
                        <span
                          className={`${bannerTitleSizeClass} font-semibold leading-snug line-clamp-2 ${
                            active ? 'text-accent-hover' : 'text-ink-body'
                          }`}
                        >
                          {meta.title}
                        </span>
                        {active && (
                          <span
                            aria-hidden="true"
                            className="w-2 h-2 rounded-full bg-accent shrink-0 mt-1.5 shadow-[0_0_8px_rgba(251,191,36,0.9)]"
                          />
                        )}
                      </div>

                      <div>
                        <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 font-mono-nums">
                          <div className="whitespace-nowrap shrink-0">
                            <span className="text-[11px] text-ink-muted mr-1">4★</span>
                            <span className="text-base font-semibold text-rarity-4">
                              {stat.pity4Now}
                            </span>
                            <span className="text-[11px] text-ink-subtle">/{meta.hardPity4}</span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {supportsRateUpTracking(id) && stat.nextIsGuaranteed && (
                              <OutcomeBadge
                                result="guaranteed"
                                tooltip="Следующий 5★ — гарантированный ивентовый"
                              />
                            )}
                            <div className="whitespace-nowrap shrink-0">
                              <span className="text-[11px] text-ink-muted mr-1">5★</span>
                              <span
                                className={`text-base font-semibold ${
                                  has5 && stat.pity5Now >= meta.softPity5
                                    ? 'text-orange-400'
                                    : 'text-accent-hover'
                                }`}
                              >
                                {stat.pity5Now}
                              </span>
                              <span className="text-[11px] text-ink-subtle">/{meta.hardPity5}</span>
                            </div>
                          </div>
                        </div>

                        <div className="relative mt-2.5 h-1.5 rounded-full bg-canvas">
                          <div className="relative h-full w-full rounded-full overflow-hidden">
                            <div
                              className={`h-full transition-all duration-200 ${
                                has5 ? 'bg-accent/90' : 'bg-purple-400/80'
                              }`}
                              style={{ width: `${baseFillPct}%` }}
                            />
                            {has5 && softZonePct > 0 && (
                              <div
                                className="absolute top-0 bottom-0 bg-gradient-to-r from-orange-500 to-rose-500 transition-all duration-200"
                                style={{
                                  left: `${softPct}%`,
                                  width: `${softZonePct}%`,
                                }}
                              />
                            )}
                          </div>
                          {has5 && (
                            <div
                              aria-hidden="true"
                              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 px-1 py-1.5"
                              style={{ left: `${softPct}%` }}
                            >
                              <Tooltip content={`Софт-гарант: ${meta.softPity5}`}>
                                <div className="w-[2px] h-3 rounded-full bg-ink-soft/80" />
                              </Tooltip>
                            </div>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Minimalist Pity Counters & Paired +/- Control on Left, Add Drop on Right */}
            <section className="rounded-xl bg-surface border border-line px-5 py-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="h-11 inline-flex items-center gap-2.5 px-4 rounded-lg bg-purple-500/[0.08] border border-purple-400/35 whitespace-nowrap">
                  <span className="text-xs font-medium text-rarity-4/80">4★</span>
                  <span className="font-mono-nums text-base font-semibold text-purple-200">
                    {activeStat.pity4Now} / {activeMeta.hardPity4}
                  </span>
                </div>

                <div className="h-11 inline-flex items-center gap-2.5 px-4 rounded-lg bg-amber-500/[0.08] border border-accent/40 whitespace-nowrap">
                  <span className="text-xs font-medium text-accent-hover/80">5★</span>
                  <span className="font-mono-nums text-base font-semibold text-accent-text">
                    {activeStat.pity5Now} / {activeMeta.hardPity5}
                  </span>
                </div>

                {!editingEmptyPulls ? (
                  <div className="flex items-center gap-2">
                    <SplitActionButton
                      left={{
                        icon: <Minus className="w-4 h-4" />,
                        onClick: () => adjustEmptyPulls(selectedBanner, -1),
                        disabled: activeStat.emptyPulls <= 0,
                        title: 'Убрать 1 крутку',
                        tone: 'rose',
                      }}
                      right={{
                        icon: <Plus className="w-4 h-4" />,
                        onClick: () => adjustEmptyPulls(selectedBanner, 1),
                        title: 'Добавить 1 пустую крутку',
                        tone: 'emerald',
                      }}
                    />

                    <Tooltip
                      content="Прибавить или убавить пустые крутки (например 5 или -5)"
                      className="inline-flex shrink-0"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setEmptyPullsDraft('');
                          setEditingEmptyPulls(true);
                        }}
                        aria-label="Прибавить или убавить пустые крутки"
                        className="h-11 w-11 inline-flex items-center justify-center rounded-lg border border-line bg-canvas text-ink-muted hover:text-ink hover:bg-control shrink-0 cursor-pointer transition-colors"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                    </Tooltip>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <NumberInput
                      mode="signed"
                      widthClassName="w-24"
                      className="border-accent/60"
                      autoFocus
                      value={emptyPullsDraft}
                      onValueChange={setEmptyPullsDraft}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveManualEmptyPulls();
                        if (e.key === 'Escape') setEditingEmptyPulls(false);
                      }}
                      placeholder="+5 / -5"
                      aria-label="На сколько изменить счётчик (например 5 или -5)"
                    />
                    <button
                      type="button"
                      onClick={handleSaveManualEmptyPulls}
                      className="h-11 px-4 rounded-lg bg-accent text-canvas text-sm font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Ок
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingEmptyPulls(false)}
                      className="h-11 px-3.5 rounded-lg bg-control text-sm text-ink-soft whitespace-nowrap cursor-pointer"
                    >
                      Отмена
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setResourceCalcOpen(true)}
                  className="h-11 inline-flex items-center gap-1.5 px-4 rounded-lg text-sm font-semibold bg-control text-ink hover:bg-control-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Package className="w-4 h-4" />
                  Калькулятор ресурсов
                </button>

                <button
                  type="button"
                  onClick={() => setForecastOpen(true)}
                  className="h-11 inline-flex items-center gap-1.5 px-4 rounded-lg text-sm font-semibold bg-control text-ink hover:bg-control-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Calculator className="w-4 h-4" />
                  Прогноз круток
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEditingRow(null);
                    setAddModalOpen(true);
                  }}
                  className="h-11 inline-flex items-center gap-1.5 px-4 rounded-lg text-sm font-semibold bg-accent text-canvas hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Добавить дроп
                </button>
              </div>
            </section>

            {/* History Toolbar + Table / Cycles */}
            <div className="space-y-3">
              {/* Toolbar for Banner History */}
              <section className="flex flex-col lg:flex-row gap-2.5 items-stretch lg:items-center justify-between">
              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Поиск по баннеру..."
              />

              <div className="flex flex-wrap items-center gap-2">
                <RankFilterToggle value={rankFilter} onChange={setRankFilter} />

                <KindFilterToggle value={kindFilter} onChange={setKindFilter} />

                <SegmentedToggle
                  size="md"
                  surface="page"
                  ariaLabel="Сортировка истории"
                  value={sortMode}
                  onChange={setSortMode}
                  options={[
                    {
                      key: 'newest',
                      label: (
                        <>
                          <ArrowDown className="w-3.5 h-3.5" />
                          Новые сверху
                        </>
                      ),
                    },
                    {
                      key: 'oldest',
                      label: (
                        <>
                          <ArrowUp className="w-3.5 h-3.5" />
                          Новые снизу
                        </>
                      ),
                    },
                  ]}
                />

                <div className="flex items-center gap-1 p-1 h-10 rounded-lg bg-surface border border-line shrink-0">
                  <button
                    type="button"
                    onClick={() => setDisplayMode('flat')}
                    className={`h-full inline-flex items-center gap-1.5 px-3 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      displayMode === 'flat'
                        ? 'bg-control text-ink'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                    Список
                  </button>
                  {displayMode !== 'cycles' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setVisibleCyclesLimit(12);
                        setDisplayMode('cycles');
                      }}
                      className="h-full inline-flex items-center rounded-md text-xs font-medium whitespace-nowrap text-ink-muted hover:text-ink transition-colors cursor-pointer"
                    >
                      <span className="h-full inline-flex items-center gap-1.5 pl-3 pr-2">
                        <Layers className="w-3.5 h-3.5" />
                        По циклам
                      </span>
                      <span aria-hidden="true" className="w-px h-4 shrink-0 bg-line/70" />
                      <span className="h-full inline-flex items-center justify-center px-2">
                        {areAllCyclesCollapsed ? (
                          <ChevronsUpDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronsDownUp className="w-3.5 h-3.5" />
                        )}
                      </span>
                    </button>
                  ) : (
                    <div className="h-full inline-flex items-center rounded-md bg-control">
                      <button
                        type="button"
                        onClick={() => setDisplayMode('cycles')}
                        className="h-full inline-flex items-center gap-1.5 pl-3 pr-2 rounded-l-md text-xs font-medium whitespace-nowrap text-ink cursor-pointer"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        По циклам
                      </button>
                      <span aria-hidden="true" className="w-px h-4 shrink-0 bg-line-strong" />
                      <Tooltip
                        content={
                          areAllCyclesCollapsed
                            ? 'Развернуть все циклы'
                            : 'Свернуть все циклы'
                        }
                        className="self-stretch inline-flex"
                      >
                        <button
                          type="button"
                          disabled={cycleGroups.length === 0}
                          onClick={handleToggleAllCycles}
                          aria-label={
                            areAllCyclesCollapsed
                              ? 'Развернуть все циклы'
                              : 'Свернуть все циклы'
                          }
                          className={`h-full inline-flex items-center justify-center px-2 rounded-r-md transition-colors ${
                            cycleGroups.length > 0
                              ? 'text-ink-soft hover:text-ink hover:bg-control-hover cursor-pointer'
                              : 'text-ink-subtle/50 cursor-default'
                          }`}
                        >
                          {areAllCyclesCollapsed ? (
                            <ChevronsUpDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronsDownUp className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </Tooltip>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* History Table / Cycles */}
            {activeStat.rows.length === 0 ? (
              <section className="rounded-xl bg-surface border border-line p-8 text-center space-y-3">
                <p className="text-sm text-ink-body">
                  В баннере «{activeMeta.title}» пока нет записей выпадений.
                </p>
                <div className="flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRow(null);
                      setAddModalOpen(true);
                    }}
                    className="px-4 py-2 rounded-lg bg-accent text-canvas text-xs font-semibold hover:bg-accent-hover cursor-pointer"
                  >
                    Добавить выпадение
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportModalOpen(true)}
                    className="px-4 py-2 rounded-lg bg-control text-ink text-xs font-medium hover:bg-control-hover cursor-pointer"
                  >
                    Вставить из таблицы
                  </button>
                </div>
              </section>
            ) : displayMode === 'flat' ? (
              <section className="rounded-xl bg-surface border border-line">
                <table className="w-full table-fixed text-left border-collapse">
                  <thead className="sticky top-16 z-20">{renderTableHeaderRow(false)}</thead>
                  <tbody className="divide-y divide-line/70 text-sm">
                    {filteredRows.slice(0, visibleLimit).map(renderDropRow)}
                  </tbody>
                </table>

                <ShowMoreButton
                  remainingCount={filteredRows.length - visibleLimit}
                  onShowMore={() => setVisibleLimit((v) => v + 100)}
                  variant="table-footer"
                />
              </section>
            ) : (
              <div className="space-y-3">
                {cycleGroups.slice(0, visibleCyclesLimit).map((cycle) => {
                  const collapsed = collapsedCycles.has(cycle.id);
                  return (
                    <section
                      key={cycle.id}
                      className="rounded-xl bg-surface border border-line overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => toggleCycleCollapse(cycle.id)}
                        className="w-full px-4 py-3 bg-surface-sub flex items-center justify-between gap-3 text-left hover:bg-surface-hover transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {collapsed ? (
                            <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-ink-muted shrink-0" />
                          )}
                          {cycle.fiveStarRow && (
                            <CatalogIcon item={cycle.fiveStarRow.item} size="xs" />
                          )}
                          <span className="min-w-0 inline-flex items-center gap-2 text-sm leading-5">
                            <span
                              className={`truncate font-semibold ${
                                cycle.fiveStarRow ? 'text-accent-text' : 'text-ink'
                              }`}
                            >
                              {cycle.title}
                            </span>
                            {collapsed && cycle.fiveStarRow?.bannerResult && (
                              <OutcomeBadge
                                result={cycle.fiveStarRow.bannerResult}
                                className="shrink-0"
                              />
                            )}
                          </span>
                        </div>
                        <span className="text-xs leading-5 font-medium shrink-0 flex items-center gap-1.5 whitespace-nowrap">
                          <span className="text-ink-body">
                            <span className="font-mono-nums font-semibold text-ink">
                              {cycle.rows.length}
                            </span>{' '}
                            {pluralizeRu(cycle.rows.length, 'дроп', 'дропа', 'дропов')}
                          </span>
                          <span className="text-ink-subtle" aria-hidden="true">
                            ·
                          </span>
                          <span
                            className={
                              cycle.fiveStarRow ? 'text-accent-text/90' : 'text-ink-soft'
                            }
                          >
                            <span
                              className={`font-mono-nums font-semibold ${
                                cycle.fiveStarRow ? 'text-accent-hover' : 'text-ink'
                              }`}
                            >
                              {cycle.pullsCount}
                            </span>{' '}
                            {pluralizeRu(cycle.pullsCount, 'крутка', 'крутки', 'круток')}
                          </span>
                        </span>
                      </button>

                      {!collapsed && cycle.rows.length > 0 && (
                        <div className="overflow-x-auto border-t border-line">
                          <table className="w-full table-fixed text-left border-collapse">
                            <thead className="border-b border-line">
                              {renderTableHeaderRow(true)}
                            </thead>
                            <tbody className="divide-y divide-line/70 text-sm">
                              {cycle.rows.map(renderDropRow)}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </section>
                  );
                })}

                <ShowMoreButton
                  remainingCount={cycleGroups.length - visibleCyclesLimit}
                  onShowMore={() => setVisibleCyclesLimit((v) => v + 15)}
                  variant="standalone"
                />
              </div>
            )}
            </div>
          </>
        )}

        {activeTab === 'statistics' && (
          <StatisticsView bannerStats={bannerStats} />
        )}

        {activeTab === 'catalog' && (
          <CatalogManagerView
            catalog={mergedCatalog}
            catalogUpdatedAt={catalogUpdatedAt}
            iconOverrides={customCatalog.iconOverrides}
            itemOverrides={customCatalog.itemOverrides ?? {}}
            ignoredSyncIds={customCatalog.ignoredSyncIds ?? []}
            syncingAll={syncingAll}
            syncingItemId={syncingItemId}
            syncError={syncError}
            syncMessage={syncMessage}
            onClearSyncError={() => setSyncError(null)}
            onClearSyncMessage={() => setSyncMessage(null)}
            onSyncAllCatalog={handleSyncAllCatalog}
            onSyncOneItem={handleSyncOneItem}
            onToggleIgnoreSync={handleToggleIgnoreSync}
            onSaveItemEdit={handleSaveItemEdit}
            onCreateCustomItem={(item) => {
              const newItem: CatalogItem = {
                name: item.name,
                kind: item.kind,
                rank: item.rank,
                id: `custom:${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                isCustom: true,
              };
              if (item.rank === 5 && item.isStandard) {
                newItem.isStandard = true;
              }
              if (item.customImage) {
                newItem.customImage = item.customImage;
              }
              setCustomCatalog((prev) => ({
                ...prev,
                customItems: [newItem, ...prev.customItems],
              }));
            }}
            onDeleteCustomItem={(itemId) =>
              setCustomCatalog((prev) => {
                const nextIcons = { ...prev.iconOverrides };
                delete nextIcons[itemId];
                const nextItems = { ...(prev.itemOverrides ?? {}) };
                delete nextItems[itemId];
                return {
                  ...prev,
                  customItems: prev.customItems.filter((i) => i.id !== itemId),
                  iconOverrides: nextIcons,
                  itemOverrides: nextItems,
                  ignoredSyncIds: (prev.ignoredSyncIds ?? []).filter((id) => id !== itemId),
                };
              })
            }
            initialCreateName={createCustomInitialName}
            createModalOpen={createCustomOpen}
            onSetCreateModalOpen={setCreateCustomOpen}
          />
        )}
      </main>

      {/* Stacked Undo toasts */}
      {undoToasts.length > 0 && (
        <div className="fixed bottom-5 right-5 z-40 flex flex-col-reverse gap-2.5 items-end pointer-events-none">
          {undoToasts.map((toast) => (
            <div key={toast.id} className="pointer-events-auto">
              <UndoToast
                label={toast.label}
                durationMs={5000}
                onUndo={() => {
                  setBanners(toast.banners);
                  if (toast.customCatalog) {
                    setCustomCatalog(toast.customCatalog);
                  }
                  setUndoToasts((prev) => prev.filter((t) => t.id !== toast.id));
                }}
                onDismiss={() => {
                  setUndoToasts((prev) => prev.filter((t) => t.id !== toast.id));
                }}
              />
            </div>
          ))}
        </div>
      )}

      <AddDropModal
        open={addModalOpen}
        initialBannerId={selectedBanner}
        editingRow={editingRow}
        bannerStats={bannerStats}
        catalog={mergedCatalog}
        frequentItems={frequentItems}
        showRecentDrops={showRecentInAddModal}
        onSave={handleSaveDrop}
        onOpenCreateCustom={(name) => {
          setAddModalOpen(false);
          setCreateCustomInitialName(name);
          setActiveTab('catalog');
          setCreateCustomOpen(true);
        }}
        onClose={() => {
          setAddModalOpen(false);
          setEditingRow(null);
        }}
      />

      <ImportBackupModal
        open={importModalOpen}
        activeBannerId={selectedBanner}
        catalog={mergedCatalog}
        banners={banners}
        bannerStats={bannerStats}
        customCatalog={customCatalog}
        firebaseUser={firebaseUser}
        onImportBannerDrops={({ bannerId, mode, drops, emptyPulls, newCustomItems }) => {
          appendUniqueCustomItems(newCustomItems);
          setBanners((prev) => ({
            ...prev,
            [bannerId]: {
              drops: mode === 'replace' ? drops : [...prev[bannerId].drops, ...drops],
              emptyPulls,
            },
          }));
          setSelectedBanner(bannerId);
          setActiveTab('banners');
        }}
        onBatchImportBanners={({ banners: nextBanners, newCustomItems, summaryText }) => {
          pushUndoToast(summaryText, banners);
          appendUniqueCustomItems(newCustomItems);
          setBanners(nextBanners);
          setActiveTab('banners');
          setImportModalOpen(false);
        }}
        onRestoreBackup={(backup) => {
          pushUndoToast('Восстановлена резервная копия', banners, customCatalog);
          setBanners(normalizeBannersStore(backup.banners));
          setCustomCatalog(normalizeCustomCatalog(backup.customCatalog));
        }}
        onClearAll={() => {
          pushUndoToast('Все данные очищены', banners, customCatalog);
          setBanners(createEmptyBannersStore());
          setCustomCatalog(createEmptyCustomCatalog());
        }}
        onClose={() => setImportModalOpen(false)}
      />

      <SettingsModal
        open={settingsOpen}
        hiddenBanners={hiddenBanners}
        onToggleBannerVisibility={(bannerId, nextVisible) => {
          setHiddenBanners((prev) => {
            const set = new Set(prev);
            if (nextVisible) {
              set.delete(bannerId);
            } else {
              if (BANNER_ORDER.length - set.size <= 1) return prev;
              set.add(bannerId);
            }
            return [...set];
          });
        }}
        showRecentInAddModal={showRecentInAddModal}
        onToggleShowRecentInAddModal={setShowRecentInAddModal}
        showDateColumn={showDateColumn}
        onToggleShowDateColumn={setShowDateColumn}
        onOpenChangelog={() => setChangelogOpen(true)}
        onClose={() => setSettingsOpen(false)}
      />

      <ResourceCalculatorModal
        open={resourceCalcOpen}
        catalog={mergedCatalog}
        onClose={() => setResourceCalcOpen(false)}
      />

      <ForecastModal
        open={forecastOpen}
        activeBannerId={selectedBanner}
        bannerStats={bannerStats}
        onClose={() => setForecastOpen(false)}
      />

      <ChangelogModal
        open={changelogOpen}
        onClose={() => setChangelogOpen(false)}
      />
    </div>
    </IconRefreshContext.Provider>
  );
}
