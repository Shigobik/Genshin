import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudCheck,
  Layers,
  List,
  LogOut,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  signInWithGoogle,
  logoutUser,
  saveUserDataToFirestore,
  loadUserDataFromFirestore,
  testFirestoreConnection,
} from './utils/firebase';
import { AddDropModal } from './components/AddDropModal';
import {
  KindFilterToggle,
  RankFilterToggle,
  SearchInput,
} from './components/CatalogFilterControls';
import { CatalogIcon } from './components/CatalogIcon';
import { CatalogManagerView } from './components/CatalogManagerView';
import { ImportBackupModal } from './components/ImportBackupModal';
import { StatisticsView } from './components/StatisticsView';
import { SplitActionButton } from './components/SplitActionButton';
import type {
  BannerId,
  BannersStore,
  CatalogItem,
  ComputedBannerStats,
  ComputedDropRow,
  CustomCatalogStore,
  DropEvent,
  ItemKind,
  ItemOverride,
  ItemRank,
  WishTrackerBackup,
} from './types/wish';
import {
  applyItemOverrides,
  BANNER_META,
  BANNER_ORDER,
  buildCatalogMap,
  buildDemoBanners,
  cleanupDuplicateCustomItems,
  computeBannerStats,
  createEmptyBannersStore,
  createEmptyCustomCatalog,
  formatConstellationOrRefinement,
  normalizeNameKey,
} from './utils/wishCalculator';

const STORAGE_KEY_BANNERS = 'genshin_wishes_banners_v1';
const STORAGE_KEY_CUSTOM = 'genshin_wishes_custom_catalog_v1';
const STORAGE_KEY_OFFICIAL_CATALOG = 'genshin_wishes_official_catalog_v1';

type AppTab = 'banners' | 'statistics' | 'catalog';
type SortMode = 'newest' | 'oldest';
type DisplayMode = 'flat' | 'cycles';

function loadBannersStore(): BannersStore {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_BANNERS);
    if (!raw) return createEmptyBannersStore();
    const parsed = JSON.parse(raw) as Partial<BannersStore>;
    const empty = createEmptyBannersStore();
    for (const id of BANNER_ORDER) {
      if (parsed[id]) {
        empty[id] = {
          drops: Array.isArray(parsed[id]?.drops) ? parsed[id]!.drops : [],
          emptyPulls: Number(parsed[id]?.emptyPulls) || 0,
        };
      }
    }
    return empty;
  } catch {
    return createEmptyBannersStore();
  }
}

function loadCustomCatalog(): CustomCatalogStore {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_CUSTOM);
    if (!raw) return createEmptyCustomCatalog();
    const parsed = JSON.parse(raw) as Partial<CustomCatalogStore>;
    return {
      customItems: Array.isArray(parsed.customItems) ? parsed.customItems : [],
      iconOverrides: parsed.iconOverrides ?? {},
      itemOverrides: parsed.itemOverrides ?? {},
      ignoredSyncIds: Array.isArray(parsed.ignoredSyncIds) ? parsed.ignoredSyncIds : [],
    };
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
  const [catalogLoading, setCatalogLoading] = useState(
    () => initialCachedCatalog.items.length === 0
  );
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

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
  const [cloudMessage, setCloudMessage] = useState<string | null>(null);

  // Banner table controls
  const [searchQuery, setSearchQuery] = useState('');
  const [rankFilter, setRankFilter] = useState<'all' | 5 | 4>('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'character' | 'weapon'>('all');
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('flat');
  const [visibleLimit, setVisibleLimit] = useState(80);
  const [collapsedCycles, setCollapsedCycles] = useState<Set<string>>(() => new Set());
  const [editingEmptyPulls, setEditingEmptyPulls] = useState(false);
  const [emptyPullsDraft, setEmptyPullsDraft] = useState('0');

  // Modals & Undo
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<ComputedDropRow | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [createCustomOpen, setCreateCustomOpen] = useState(false);
  const [createCustomInitialName, setCreateCustomInitialName] = useState('');

  const [undoSnapshot, setUndoSnapshot] = useState<{
    label: string;
    banners: BannersStore;
  } | null>(null);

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

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      setFirebaseUser(u);
      if (u) {
        setCloudSyncing(true);
        try {
          const cloudData = await loadUserDataFromFirestore(u.uid);
          if (cloudData.banners) {
            setBanners(cloudData.banners);
          }
          if (cloudData.customCatalog) {
            setCustomCatalog(cloudData.customCatalog);
          }
          setCloudMessage('Данные синхронизированы с облаком');
          window.setTimeout(() => setCloudMessage(null), 4000);
        } catch {
          setCloudMessage('Не удалось загрузить данные из облака');
        } finally {
          setCloudSyncing(false);
        }
      }
    });
    return () => unsubscribe();
  }, []);

  const handleManualCloudSync = async () => {
    if (!firebaseUser) {
      try {
        await signInWithGoogle();
      } catch (err) {
        setCloudMessage(err instanceof Error ? err.message : 'Ошибка входа');
      }
      return;
    }

    setCloudSyncing(true);
    try {
      await saveUserDataToFirestore(firebaseUser.uid, banners, customCatalog);
      setCloudMessage('Успешно сохранено в облако');
      window.setTimeout(() => setCloudMessage(null), 3000);
    } catch (err) {
      setCloudMessage(err instanceof Error ? err.message : 'Ошибка сохранения');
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
    if (!undoSnapshot) return;
    const timer = window.setTimeout(() => setUndoSnapshot(null), 5000);
    return () => window.clearTimeout(timer);
  }, [undoSnapshot]);

  useEffect(() => {
    // Only fetch from local server disk/seed when browser cache is empty or user clicks retry
    if (officialCatalog.length > 0 && reloadNonce === 0) {
      setCatalogLoading(false);
      return;
    }

    const controller = new AbortController();
    setCatalogLoading(officialCatalog.length === 0);
    setCatalogError(null);

    const loadCatalog = async () => {
      try {
        let data: { items?: CatalogItem[]; updatedAt?: number } | null = null;
        try {
          const res = await fetch('./data/wish-catalog.json', { signal: controller.signal });
          const cType = res.headers.get('content-type') || '';
          if (res.ok && cType.includes('application/json')) {
            data = await res.json();
          }
        } catch {
          // Fallback to GitHub raw
        }

        if (!data || !Array.isArray(data.items)) {
          const resGithub = await fetch(
            'https://raw.githubusercontent.com/Shigobik/Genshin/main/data/wish-catalog.json',
            { signal: controller.signal }
          );
          if (resGithub.ok) {
            data = await resGithub.json();
          }
        }

        if (!data || !Array.isArray(data.items)) {
          throw new Error('Catalog file not found');
        }

        const items = data.items;
        const ignoredSet = new Set(customCatalog.ignoredSyncIds ?? []);
        const prevMap = new Map(officialCatalog.map((i) => [i.id, i]));
        const nextItems =
          ignoredSet.size > 0 && prevMap.size > 0
            ? items.map((item) =>
                ignoredSet.has(item.id) && prevMap.has(item.id) ? prevMap.get(item.id)! : item
              )
            : items;
        setOfficialCatalog(nextItems);
        setCatalogUpdatedAt(typeof data.updatedAt === 'number' ? data.updatedAt : Date.now());
        setCatalogLoading(false);
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return;
        setCatalogError('Не удалось загрузить каталог. Ваши локальные данные сохранены.');
        setCatalogLoading(false);
      }
    };

    loadCatalog();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadNonce]);

  useEffect(() => {
    if (officialCatalog.length === 0 || customCatalog.customItems.length === 0) return;
    const { cleanedCustomCatalog, updatedBanners, cleanedCount } = cleanupDuplicateCustomItems(
      customCatalog,
      officialCatalog,
      banners
    );
    if (cleanedCount > 0) {
      setCustomCatalog(cleanedCustomCatalog);
      setBanners(updatedBanners);
    }
  }, [officialCatalog, customCatalog, banners]);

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

  const bannerStats = useMemo<Record<BannerId, ComputedBannerStats>>(() => {
    return {
      character: computeBannerStats('character', banners.character, catalogMap),
      weapon: computeBannerStats('weapon', banners.weapon, catalogMap),
      standard: computeBannerStats('standard', banners.standard, catalogMap),
      chronicled: computeBannerStats('chronicled', banners.chronicled, catalogMap),
      beginner: computeBannerStats('beginner', banners.beginner, catalogMap),
    };
  }, [banners, catalogMap]);

  const frequentItems = useMemo(() => {
    const counts = new Map<string, number>();
    for (const id of BANNER_ORDER) {
      for (const drop of banners[id].drops) {
        counts.set(drop.itemId, (counts.get(drop.itemId) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([itemId]) => catalogMap.get(itemId))
      .filter((item): item is CatalogItem => Boolean(item));
  }, [banners, catalogMap]);

  const activeStat = bannerStats[selectedBanner];
  const activeMeta = BANNER_META[selectedBanner];

  const hasAnyData = useMemo(
    () =>
      BANNER_ORDER.some(
        (id) => banners[id].drops.length > 0 || banners[id].emptyPulls > 0
      ),
    [banners]
  );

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
            drops: target.drops.map((d) =>
              d.id === payload.editId
                ? { ...d, itemId: edited.itemId, step: edited.step, note: edited.note }
                : d
            ),
          },
        };
      }

      const now = Date.now();
      const newDrops: DropEvent[] = payload.items.map((item, idx) => ({
        id: `drop_${now}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
        itemId: item.itemId,
        step: item.step,
        note: item.note,
        createdAt: now + idx,
      }));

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
    setUndoSnapshot({
      label: `Удалено: ${row.item.name}`,
      banners,
    });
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
        if (!matchName && !matchRoute && !matchNote) return false;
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
          title: `${row.item.name} (гарант ${row.pityCount})`,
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
        title: `Текущий цикл (без 5★: ${activeStat.pity5Now})`,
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

  const handleLoadDemo = () => {
    setUndoSnapshot({ label: 'Загружены тестовые данные', banners });
    setBanners(buildDemoBanners(mergedCatalog));
  };

  const handleSyncAllCatalog = async () => {
    setSyncingAll(true);
    setSyncError(null);
    setSyncMessage(null);
    try {
      let data: { items?: CatalogItem[]; updatedAt?: number; downloadedIcons?: number } | null = null;
      try {
        const res = await fetch('/api/wish-catalog/sync', { method: 'POST' });
        const cType = res.headers.get('content-type') || '';
        if (res.ok && cType.includes('application/json')) {
          data = await res.json();
        }
      } catch {
        // Static hosting fallback
      }

      if (!data || !Array.isArray(data.items)) {
        try {
          const res2 = await fetch('./data/wish-catalog.json');
          const cType2 = res2.headers.get('content-type') || '';
          if (res2.ok && cType2.includes('application/json')) {
            data = await res2.json();
          }
        } catch {
          // ignore
        }
      }

      if (!data || !Array.isArray(data.items)) {
        const res3 = await fetch(
          `https://raw.githubusercontent.com/Shigobik/Genshin/main/data/wish-catalog.json?t=${Date.now()}`
        );
        if (res3.ok) {
          data = await res3.json();
        } else {
          throw new Error('Не удалось получить обновленный каталог из репозитория GitHub.');
        }
      }

      const items = Array.isArray(data?.items) ? data.items : [];
      const updatedAt = typeof data?.updatedAt === 'number' ? data.updatedAt : Date.now();

      const ignoredSet = new Set(customCatalog.ignoredSyncIds ?? []);
      const prevOfficialMap = new Map(officialCatalog.map((i) => [i.id, i]));
      const nextOfficial = items.map((fresh) =>
        ignoredSet.has(fresh.id) && prevOfficialMap.has(fresh.id)
          ? prevOfficialMap.get(fresh.id)!
          : fresh
      );
      for (const prevItem of officialCatalog) {
        if (ignoredSet.has(prevItem.id) && !nextOfficial.some((n) => n.id === prevItem.id)) {
          nextOfficial.push(prevItem);
        }
      }

      setOfficialCatalog(nextOfficial);
      setCatalogUpdatedAt(updatedAt);
      setCatalogError(null);

      // Overwrite edits except ignored items and user-created custom items
      setCustomCatalog((prev) => {
        const customIds = new Set(prev.customItems.map((c) => c.id));
        const keptIconOverrides: Record<string, string> = {};
        for (const [id, img] of Object.entries(prev.iconOverrides)) {
          if (ignoredSet.has(id) || customIds.has(id)) {
            keptIconOverrides[id] = img;
          }
        }
        const keptItemOverrides: Record<string, ItemOverride> = {};
        for (const [id, ov] of Object.entries(prev.itemOverrides ?? {})) {
          if (ignoredSet.has(id) || customIds.has(id)) {
            keptItemOverrides[id] = ov;
          }
        }
        return {
          ...prev,
          iconOverrides: keptIconOverrides,
          itemOverrides: keptItemOverrides,
        };
      });

      const iconsCount = typeof data?.downloadedIcons === 'number' ? data.downloadedIcons : 0;
      const skippedText =
        ignoredSet.size > 0 ? ` (пропущено защищённых: ${ignoredSet.size})` : '';
      setSyncMessage(
        `Каталог синхронизирован с репозиторием GitHub: ${nextOfficial.length} записей${skippedText}.`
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
      let freshItem: CatalogItem | null = null;
      let updatedAt = Date.now();

      try {
        const res = await fetch(`/api/wish-catalog/sync/${encodeURIComponent(itemId)}`, {
          method: 'POST',
        });
        const cType = res.headers.get('content-type') || '';
        if (res.ok && cType.includes('application/json')) {
          const data = await res.json();
          if (data.item) {
            freshItem = data.item;
            if (typeof data.updatedAt === 'number') updatedAt = data.updatedAt;
          }
        }
      } catch {
        // Fallback
      }

      if (!freshItem) {
        const resGithub = await fetch(
          `https://raw.githubusercontent.com/Shigobik/Genshin/main/data/wish-catalog.json?t=${Date.now()}`
        );
        if (resGithub.ok) {
          const gData = await resGithub.json();
          freshItem = gData.items?.find((i: CatalogItem) => i.id === itemId) || null;
          if (typeof gData.updatedAt === 'number') updatedAt = gData.updatedAt;
        }
      }

      if (!freshItem) {
        throw new Error('Запись не найдена в репозитории.');
      }

      setOfficialCatalog((prev) =>
        prev.some((i) => i.id === itemId)
          ? prev.map((i) => (i.id === itemId ? freshItem! : i))
          : [...prev, freshItem!]
      );
      setCatalogUpdatedAt(updatedAt);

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
      customImage?: string;
      resetImage?: boolean;
    }
  ) => {
    setCustomCatalog((prev) => {
      const isCustom = prev.customItems.some((c) => c.id === itemId);
      if (isCustom) {
        const nextIcons = { ...prev.iconOverrides };
        delete nextIcons[itemId];
        const nextItemOv = { ...(prev.itemOverrides ?? {}) };
        delete nextItemOv[itemId];
        return {
          ...prev,
          customItems: prev.customItems.map((c) =>
            c.id === itemId
              ? {
                  ...c,
                  name: patch.name,
                  kind: patch.kind,
                  rank: patch.rank,
                  customImage: patch.resetImage ? undefined : patch.customImage,
                }
              : c
          ),
          iconOverrides: nextIcons,
          itemOverrides: nextItemOv,
        };
      }

      const base = officialCatalog.find((o) => o.id === itemId);
      const nextItemOv = { ...(prev.itemOverrides ?? {}) };
      const ov: ItemOverride = {};
      if (!base || patch.name !== base.name) ov.name = patch.name;
      if (!base || patch.kind !== base.kind) ov.kind = patch.kind;
      if (!base || patch.rank !== base.rank) ov.rank = patch.rank;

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

  return (
    <div className="min-h-screen bg-[#0B101B] text-[#F1F5F9] flex flex-col">
      {/* Top Bar: strict 3-zone single-row contract */}
      <header className="border-b border-[#1E293B] bg-[#0B101B]/95 sticky top-0 z-30 backdrop-blur-sm">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('banners');
            }}
            className="text-lg font-semibold tracking-tight text-[#F1F5F9] whitespace-nowrap shrink-0"
          >
            Архив молитв
          </a>

          <nav
            aria-label="Разделы приложения"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => setActiveTab('banners')}
              className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'banners'
                  ? 'border-amber-400 text-[#F1F5F9]'
                  : 'border-transparent text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              Баннеры
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('statistics')}
              className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'statistics'
                  ? 'border-amber-400 text-[#F1F5F9]'
                  : 'border-transparent text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              Статистика
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('catalog')}
              className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'catalog'
                  ? 'border-amber-400 text-[#F1F5F9]'
                  : 'border-transparent text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              Каталог и иконки
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {firebaseUser ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleManualCloudSync}
                  disabled={cloudSyncing}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 hover:bg-emerald-500/25 cursor-pointer disabled:opacity-50"
                  title="Сохранить в облако Firebase"
                >
                  <Cloud className={`w-3.5 h-3.5 ${cloudSyncing ? 'animate-pulse' : ''}`} />
                  <span>{cloudSyncing ? 'Сохранение...' : 'Облако'}</span>
                </button>

                <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#121927] border border-[#1E293B] text-xs text-[#CBD5E1]">
                  {firebaseUser.photoURL ? (
                    <img
                      src={firebaseUser.photoURL}
                      alt=""
                      className="w-5 h-5 rounded-full object-cover"
                    />
                  ) : (
                    <UserIcon className="w-4 h-4 text-amber-300" />
                  )}
                  <span className="max-w-[120px] truncate hidden md:inline">
                    {firebaseUser.displayName || firebaseUser.email}
                  </span>
                  <button
                    type="button"
                    onClick={() => logoutUser()}
                    title="Выйти"
                    className="p-1 rounded hover:text-rose-300 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleManualCloudSync}
                disabled={cloudSyncing}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-amber-400 text-[#0B101B] hover:bg-amber-300 transition-colors cursor-pointer"
              >
                <UserIcon className="w-4 h-4" />
                <span>Войти через Google</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="hidden md:inline-flex items-center px-3.5 py-2 rounded-lg text-xs font-medium bg-[#121927] border border-[#1E293B] text-[#CBD5E1] hover:text-[#F1F5F9] hover:bg-[#1E293B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Импорт и копия
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6 flex-1">
        {/* Mobile navigation */}
        <div className="flex md:hidden items-center gap-1 p-1 rounded-lg bg-[#121927] border border-[#1E293B] overflow-x-auto">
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
                  ? 'bg-[#1E293B] text-[#F1F5F9]'
                  : 'text-[#94A3B8]'
              }`}
            >
              {t.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="py-2 px-3 rounded-md text-xs font-medium text-[#94A3B8] whitespace-nowrap"
          >
            Импорт
          </button>
        </div>

        {catalogError && (
          <div className="rounded-lg bg-[#121927] border border-amber-500/30 px-4 py-2.5 text-xs text-amber-200 flex items-center justify-between gap-3">
            <span>{catalogError}</span>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Обновить
            </button>
          </div>
        )}

        {activeTab === 'banners' && (
          <>
            {/* 5-Banner Strip */}
            <section
              aria-label="Счётчики по 5 баннерам"
              className="rounded-xl bg-[#121927] border border-[#1E293B] overflow-hidden"
            >
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#1E293B]">
                {BANNER_ORDER.map((id) => {
                  const meta = BANNER_META[id];
                  const stat = bannerStats[id];
                  const active = selectedBanner === id;
                  const pct5 = Math.min(100, Math.round((stat.pity5Now / meta.hardPity5) * 100));

                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setSelectedBanner(id);
                        setEditingEmptyPulls(false);
                        setVisibleLimit(80);
                      }}
                      className={`p-4 text-left transition-colors cursor-pointer ${
                        active ? 'bg-[#1A2438]' : 'hover:bg-[#172031]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs font-semibold truncate ${
                            active ? 'text-[#F1F5F9]' : 'text-[#CBD5E1]'
                          }`}
                        >
                          {meta.shortTitle}
                        </span>
                        <span className="font-mono-nums text-[11px] text-[#64748B] shrink-0">
                          Всего {stat.totalPulls}
                        </span>
                      </div>

                      <div className="mt-2.5 flex items-baseline justify-between gap-2 font-mono-nums">
                        <div>
                          <span className="text-[11px] text-[#94A3B8] mr-1">4★</span>
                          <span className="text-base font-semibold text-purple-300">
                            {stat.pity4Now}
                          </span>
                          <span className="text-[11px] text-[#64748B]">/{meta.hardPity4}</span>
                        </div>
                        <div>
                          <span className="text-[11px] text-[#94A3B8] mr-1">5★</span>
                          <span className="text-base font-semibold text-amber-300">
                            {stat.pity5Now}
                          </span>
                          <span className="text-[11px] text-[#64748B]">/{meta.hardPity5}</span>
                        </div>
                      </div>

                      <div className="mt-2 h-1 rounded-full bg-[#0B101B] overflow-hidden">
                        <div
                          className="h-full bg-amber-400/80 transition-all duration-200"
                          style={{ width: `${pct5}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Empty Start Banner if completely fresh */}
            {!hasAnyData && (
              <section className="rounded-xl bg-[#121927] border border-[#1E293B] p-8 text-center space-y-4">
                <h1 className="text-xl font-semibold text-[#F1F5F9] text-balance">
                  Учёт круток и гаранта готов к работе
                </h1>
                <p className="text-sm text-[#94A3B8] max-w-xl mx-auto">
                  Вы можете сразу загрузить демонстрационный пример (похожий на вашу таблицу), вставить столбцы из Google Таблицы или добавить первую запись вручную.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={catalogLoading}
                    onClick={handleLoadDemo}
                    className="px-4 py-2.5 rounded-lg bg-amber-400 text-[#0B101B] text-xs font-semibold hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
                  >
                    {catalogLoading ? 'Загрузка каталога…' : 'Загрузить демо-пример'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportModalOpen(true)}
                    className="px-4 py-2.5 rounded-lg bg-[#1E293B] text-[#F1F5F9] text-xs font-medium hover:bg-[#2A3950] cursor-pointer"
                  >
                    Вставить из Google Таблицы
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRow(null);
                      setAddModalOpen(true);
                    }}
                    className="px-4 py-2.5 rounded-lg border border-[#334155] text-[#E2E8F0] text-xs font-medium hover:bg-[#172031] cursor-pointer"
                  >
                    Добавить первую запись
                  </button>
                </div>
              </section>
            )}

            {/* Centered Selected Banner Title */}
            <h1 className="text-center text-lg sm:text-xl font-semibold text-[#F1F5F9]">
              {activeMeta.title}
            </h1>

            {/* Minimalist Pity Counters & Paired +/- Control on Left, Add Drop on Right */}
            <section className="rounded-xl bg-[#121927] border border-[#1E293B] px-5 py-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="h-11 inline-flex items-center gap-2.5 px-4 rounded-lg bg-purple-500/[0.08] border border-purple-400/35 whitespace-nowrap">
                  <span className="text-xs font-medium text-purple-300/80">4★</span>
                  <span className="font-mono-nums text-base font-semibold text-purple-200">
                    {activeStat.pity4Now} / {activeMeta.hardPity4}
                  </span>
                </div>

                <div className="h-11 inline-flex items-center gap-2.5 px-4 rounded-lg bg-amber-500/[0.08] border border-amber-400/40 whitespace-nowrap">
                  <span className="text-xs font-medium text-amber-300/80">5★</span>
                  <span className="font-mono-nums text-base font-semibold text-amber-200">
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

                    <button
                      type="button"
                      onClick={() => {
                        setEmptyPullsDraft('');
                        setEditingEmptyPulls(true);
                      }}
                      title="Прибавить или убавить пустые крутки (например 5 или -5)"
                      aria-label="Прибавить или убавить пустые крутки"
                      className="h-11 w-11 inline-flex items-center justify-center rounded-lg border border-[#1E293B] bg-[#0B101B] text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1E293B] shrink-0 cursor-pointer transition-colors"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      autoFocus
                      value={emptyPullsDraft}
                      onChange={(e) => setEmptyPullsDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveManualEmptyPulls();
                        if (e.key === 'Escape') setEditingEmptyPulls(false);
                      }}
                      placeholder="+5 / -5"
                      aria-label="На сколько изменить счётчик (например 5 или -5)"
                      className="w-24 h-11 px-3 rounded-lg bg-[#0B101B] border border-amber-400/60 text-sm font-mono-nums text-center text-[#F1F5F9] placeholder:text-[#64748B]"
                    />
                    <button
                      type="button"
                      onClick={handleSaveManualEmptyPulls}
                      className="h-11 px-4 rounded-lg bg-amber-400 text-[#0B101B] text-sm font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Ок
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingEmptyPulls(false)}
                      className="h-11 px-3.5 rounded-lg bg-[#1E293B] text-sm text-[#E2E8F0] whitespace-nowrap cursor-pointer"
                    >
                      Отмена
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setEditingRow(null);
                  setAddModalOpen(true);
                }}
                className="h-11 inline-flex items-center gap-1.5 px-4 rounded-lg text-sm font-semibold bg-amber-400 text-[#0B101B] hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Добавить дроп
              </button>
            </section>

            {/* Toolbar for Banner History */}
            <section className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Поиск в истории этого баннера..."
              />

              <div className="flex flex-wrap items-center gap-2.5">
                <RankFilterToggle value={rankFilter} onChange={setRankFilter} />

                <KindFilterToggle value={kindFilter} onChange={setKindFilter} />

                <div className="flex items-center gap-1 p-1 rounded-lg bg-[#121927] border border-[#1E293B]">
                  <button
                    type="button"
                    onClick={() => setSortMode('newest')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      sortMode === 'newest'
                        ? 'bg-[#1E293B] text-[#F1F5F9]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                    Новые сверху
                  </button>
                  <button
                    type="button"
                    onClick={() => setSortMode('oldest')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      sortMode === 'oldest'
                        ? 'bg-[#1E293B] text-[#F1F5F9]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                    По порядку
                  </button>
                </div>

                <div className="flex items-center gap-1 p-1 rounded-lg bg-[#121927] border border-[#1E293B]">
                  <button
                    type="button"
                    onClick={() => setDisplayMode('flat')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                      displayMode === 'flat'
                        ? 'bg-[#1E293B] text-[#F1F5F9]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                    Список
                  </button>
                  <button
                    type="button"
                    onClick={() => setDisplayMode('cycles')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                      displayMode === 'cycles'
                        ? 'bg-[#1E293B] text-[#F1F5F9]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    По циклам 5★
                  </button>
                </div>
              </div>
            </section>

            {/* History Table / Cycles */}
            {activeStat.rows.length === 0 ? (
              <section className="rounded-xl bg-[#121927] border border-[#1E293B] p-8 text-center space-y-3">
                <p className="text-sm text-[#CBD5E1]">
                  В баннере «{activeMeta.title}» пока нет записей выпадений.
                </p>
                <div className="flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRow(null);
                      setAddModalOpen(true);
                    }}
                    className="px-4 py-2 rounded-lg bg-amber-400 text-[#0B101B] text-xs font-semibold hover:bg-amber-300 cursor-pointer"
                  >
                    Добавить выпадение
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportModalOpen(true)}
                    className="px-4 py-2 rounded-lg bg-[#1E293B] text-[#F1F5F9] text-xs font-medium hover:bg-[#2A3950] cursor-pointer"
                  >
                    Вставить из таблицы
                  </button>
                </div>
              </section>
            ) : displayMode === 'flat' ? (
              <section className="rounded-xl bg-[#121927] border border-[#1E293B] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#1E293B] bg-[#0E1522] text-xs font-medium text-[#94A3B8]">
                        <th className="py-3 pl-3 pr-2 w-12 text-right whitespace-nowrap">
                          Гарант
                        </th>
                        <th className="py-3 px-2 w-14 text-right whitespace-nowrap">
                          Всего
                        </th>
                        <th className="py-3 pl-3 pr-3">Персонаж / Оружие</th>
                        <th className="py-3 px-3 whitespace-nowrap hidden sm:table-cell">
                          Копия
                        </th>
                        <th className="py-3 pl-2 pr-4 text-right whitespace-nowrap">Действия</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E293B]/70 text-sm">
                      {filteredRows.slice(0, visibleLimit).map((row) => (
                        <tr
                          key={row.id}
                          className={`transition-colors ${
                            row.item.rank === 5
                              ? 'bg-amber-500/[0.05] hover:bg-amber-500/[0.09]'
                              : 'hover:bg-[#172031]'
                          }`}
                        >
                          <td className="py-2.5 pl-3 pr-2 w-12 text-right whitespace-nowrap font-mono-nums">
                            <span
                              className={`text-sm font-semibold ${
                                row.item.rank === 5 ? 'text-amber-300' : 'text-purple-300'
                              }`}
                            >
                              {row.pityCount}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 w-14 text-right whitespace-nowrap font-mono-nums text-xs text-[#94A3B8]">
                            {row.totalPull}
                          </td>
                          <td className="py-2.5 pl-3 pr-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <CatalogIcon item={row.item} size="sm" />
                              <div className="min-w-0">
                                <div
                                  className={`font-medium truncate ${
                                    row.item.rank === 5 ? 'text-amber-200' : 'text-[#F1F5F9]'
                                  }`}
                                >
                                  {row.item.name}
                                </div>
                                <div className="text-xs text-[#94A3B8] flex items-center gap-1.5">
                                  <span>
                                    {row.item.kind === 'character' ? 'Персонаж' : 'Оружие'} ·{' '}
                                    {row.item.rank}★
                                  </span>
                                  {row.note && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="truncate text-[#CBD5E1]">{row.note}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-mono-nums text-xs text-[#94A3B8] hidden sm:table-cell">
                            {formatConstellationOrRefinement(
                              row.item.kind,
                              row.occurrenceNumber
                            )}
                          </td>
                          <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingRow(row);
                                  setAddModalOpen(true);
                                }}
                                title="Редактировать"
                                className="p-1.5 rounded-md text-[#64748B] hover:text-[#F1F5F9] hover:bg-[#1E293B] cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteRow(row)}
                                title="Удалить"
                                className="p-1.5 rounded-md text-[#64748B] hover:text-rose-300 hover:bg-[#1E293B] cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {filteredRows.length > visibleLimit && (
                  <div className="p-3 border-t border-[#1E293B] bg-[#0E1522] text-center">
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((v) => v + 100)}
                      className="px-4 py-2 rounded-lg bg-[#1E293B] text-xs font-medium text-[#E2E8F0] hover:bg-[#2A3950] cursor-pointer"
                    >
                      Показать ещё ({filteredRows.length - visibleLimit} осталось)
                    </button>
                  </div>
                )}
              </section>
            ) : (
              <div className="space-y-3">
                {cycleGroups.map((cycle) => {
                  const collapsed = collapsedCycles.has(cycle.id);
                  return (
                    <section
                      key={cycle.id}
                      className="rounded-xl bg-[#121927] border border-[#1E293B] overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => toggleCycleCollapse(cycle.id)}
                        className="w-full px-4 py-3 bg-[#0E1522] flex items-center justify-between gap-3 text-left hover:bg-[#141D2E] cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {collapsed ? (
                            <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-[#94A3B8] shrink-0" />
                          )}
                          {cycle.fiveStarRow && (
                            <CatalogIcon item={cycle.fiveStarRow.item} size="xs" />
                          )}
                          <span
                            className={`text-sm font-semibold truncate ${
                              cycle.fiveStarRow ? 'text-amber-200' : 'text-[#F1F5F9]'
                            }`}
                          >
                            {cycle.title}
                          </span>
                        </div>
                        <span className="font-mono-nums text-xs text-[#94A3B8] shrink-0">
                          {cycle.rows.length} · {cycle.pullsCount}
                        </span>
                      </button>

                      {!collapsed && cycle.rows.length > 0 && (
                        <div className="divide-y divide-[#1E293B]/70">
                          {cycle.rows.map((row) => (
                            <div
                              key={row.id}
                              className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[#172031]"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className={`font-mono-nums text-sm font-semibold w-6 text-right shrink-0 ${
                                    row.item.rank === 5 ? 'text-amber-300' : 'text-purple-300'
                                  }`}
                                >
                                  {row.pityCount}
                                </span>
                                <span className="font-mono-nums text-xs text-[#64748B] w-10 text-right shrink-0">
                                  {row.totalPull}
                                </span>
                                <CatalogIcon item={row.item} size="xs" />
                                <span
                                  className={`text-sm truncate ${
                                    row.item.rank === 5
                                      ? 'font-semibold text-amber-200'
                                      : 'text-[#F1F5F9]'
                                  }`}
                                >
                                  {row.item.name}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-mono-nums text-xs text-[#94A3B8] hidden sm:inline">
                                  {formatConstellationOrRefinement(
                                    row.item.kind,
                                    row.occurrenceNumber
                                  )}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRow(row);
                                    setAddModalOpen(true);
                                  }}
                                  className="p-1.5 rounded text-[#64748B] hover:text-[#F1F5F9] cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            )}
          </>
        )}

        {activeTab === 'statistics' && (
          <StatisticsView
            bannerStats={bannerStats}
            onSelectBanner={(id) => {
              setSelectedBanner(id);
              setActiveTab('banners');
            }}
          />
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
            onSyncAllCatalog={handleSyncAllCatalog}
            onSyncOneItem={handleSyncOneItem}
            onToggleIgnoreSync={handleToggleIgnoreSync}
            onSaveItemEdit={handleSaveItemEdit}
            onCreateCustomItem={(item) => {
              const newItem: CatalogItem = {
                ...item,
                id: `custom:${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                isCustom: true,
              };
              setCustomCatalog((prev) => ({
                ...prev,
                customItems: [newItem, ...prev.customItems],
              }));
            }}
            onDeleteCustomItem={(itemId) =>
              setCustomCatalog((prev) => ({
                ...prev,
                customItems: prev.customItems.filter((i) => i.id !== itemId),
              }))
            }
            initialCreateName={createCustomInitialName}
            createModalOpen={createCustomOpen}
            onSetCreateModalOpen={setCreateCustomOpen}
          />
        )}
      </main>

      {/* Undo toast */}
      {undoSnapshot && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-40 rounded-lg bg-[#182234] border border-[#2C3B54] px-4 py-3 shadow-lg flex items-center gap-4 text-sm"
        >
          <span className="text-[#E2E8F0]">{undoSnapshot.label}</span>
          <button
            type="button"
            onClick={() => {
              setBanners(undoSnapshot.banners);
              setUndoSnapshot(null);
            }}
            className="text-amber-300 hover:text-amber-200 font-medium whitespace-nowrap cursor-pointer"
          >
            Отменить
          </button>
        </div>
      )}

      <AddDropModal
        open={addModalOpen}
        initialBannerId={selectedBanner}
        editingRow={editingRow}
        bannerStats={bannerStats}
        catalog={mergedCatalog}
        frequentItems={frequentItems}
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
        onImportBannerDrops={({ bannerId, mode, drops, emptyPulls, newCustomItems }) => {
          if (newCustomItems.length > 0) {
            setCustomCatalog((prev) => ({
              ...prev,
              customItems: [...newCustomItems, ...prev.customItems],
            }));
          }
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
        onRestoreBackup={(backup) => {
          setBanners(backup.banners);
          setCustomCatalog(backup.customCatalog);
        }}
        onLoadDemo={handleLoadDemo}
        onClearAll={() => {
          setUndoSnapshot({ label: 'Все данные очищены', banners });
          setBanners(createEmptyBannersStore());
          setCustomCatalog(createEmptyCustomCatalog());
        }}
        onClose={() => setImportModalOpen(false)}
      />
    </div>
  );
}
