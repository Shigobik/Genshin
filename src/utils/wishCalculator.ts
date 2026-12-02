import type {
  AggregatedItemStat,
  BannerDropResult,
  BannerId,
  BannersStore,
  BannerState,
  CatalogItem,
  ComputedBannerStats,
  ComputedDropRow,
  CustomCatalogStore,
  DropEvent,
  ItemOverride,
} from '../types/wish';

export const DEFAULT_STANDARD_5STAR_IDS = new Set<string>([
  // Standard 5★ characters
  'avatar:10000003', // Джинн
  'avatar:10000016', // Дилюк
  'avatar:10000035', // Ци Ци
  'avatar:10000041', // Мона
  'avatar:10000042', // Кэ Цин
  'avatar:10000069', // Тигнари
  'avatar:10000079', // Дэхья
  'avatar:10000109', // Мидзуки
  // Standard 5★ weapons
  'weapon:11501', // Меч Сокола
  'weapon:11502', // Небесный меч
  'weapon:12501', // Небесное величие
  'weapon:12502', // Волчья погибель
  'weapon:13502', // Небесная ось
  'weapon:13505', // Нефритовый коршун
  'weapon:14501', // Небесный атлас
  'weapon:14502', // Молитва святым ветрам
  'weapon:15501', // Небесное крыло
  'weapon:15502', // Лук Амос
]);

export function supportsRateUpTracking(bannerId: BannerId): boolean {
  return bannerId === 'character' || bannerId === 'weapon';
}

export interface BannerMeta {
  id: BannerId;
  title: string;
  shortTitle: string;
  hardPity5: number;
  softPity5: number;
  hardPity4: number;
  has5Star: boolean;
}

export const BANNER_ORDER: BannerId[] = [
  'character',
  'weapon',
  'standard',
  'chronicled',
  'beginner',
];

export const BANNER_META: Record<BannerId, BannerMeta> = {
  character: {
    id: 'character',
    title: 'Молитва события персонажа',
    shortTitle: 'Персонаж',
    hardPity5: 90,
    softPity5: 75,
    hardPity4: 10,
    has5Star: true,
  },
  weapon: {
    id: 'weapon',
    title: 'Молитва события оружия',
    shortTitle: 'Оружие',
    hardPity5: 80,
    softPity5: 65,
    hardPity4: 10,
    has5Star: true,
  },
  standard: {
    id: 'standard',
    title: 'Стандартная молитва',
    shortTitle: 'Стандарт',
    hardPity5: 90,
    softPity5: 75,
    hardPity4: 10,
    has5Star: true,
  },
  chronicled: {
    id: 'chronicled',
    title: 'Молитва хроник',
    shortTitle: 'Хроники',
    hardPity5: 90,
    softPity5: 75,
    hardPity4: 10,
    has5Star: true,
  },
  beginner: {
    id: 'beginner',
    title: 'Молитва новичка',
    shortTitle: 'Новичок',
    hardPity5: 90,
    softPity5: 75,
    hardPity4: 10,
    has5Star: false,
  },
};

export function createEmptyBannersStore(): BannersStore {
  return {
    character: { drops: [], emptyPulls: 0 },
    weapon: { drops: [], emptyPulls: 0 },
    standard: { drops: [], emptyPulls: 0 },
    chronicled: { drops: [], emptyPulls: 0 },
    beginner: { drops: [], emptyPulls: 0 },
  };
}

export function createEmptyCustomCatalog(): CustomCatalogStore {
  return {
    customItems: [],
    iconOverrides: {},
    itemOverrides: {},
    ignoredSyncIds: [],
  };
}

export function normalizeBannerState(raw: unknown): BannerState {
  if (!raw || typeof raw !== 'object') {
    return { drops: [], emptyPulls: 0 };
  }
  const obj = raw as Partial<BannerState>;
  const drops: DropEvent[] = Array.isArray(obj.drops)
    ? obj.drops
        .filter(
          (d): d is DropEvent =>
            Boolean(d) &&
            typeof d === 'object' &&
            typeof d.id === 'string' &&
            typeof d.itemId === 'string'
        )
        .slice(0, 5000)
        .map((d) => ({
          id: d.id,
          itemId: d.itemId,
          step: Math.max(1, Math.round(Number(d.step) || 1)),
          ...(typeof d.note === 'string' && d.note.length > 0 ? { note: d.note } : {}),
          createdAt: typeof d.createdAt === 'number' && Number.isFinite(d.createdAt) ? d.createdAt : 0,
        }))
    : [];
  const emptyPulls = Math.max(0, Math.min(1000, Math.round(Number(obj.emptyPulls) || 0)));
  return { drops, emptyPulls };
}

export function normalizeBannersStore(raw: unknown): BannersStore {
  const result = createEmptyBannersStore();
  if (!raw || typeof raw !== 'object') return result;
  const obj = raw as Partial<Record<BannerId, unknown>>;
  for (const id of BANNER_ORDER) {
    if (obj[id]) {
      result[id] = normalizeBannerState(obj[id]);
    }
  }
  return result;
}

export function normalizeCustomCatalog(raw: unknown): CustomCatalogStore {
  if (!raw || typeof raw !== 'object') return createEmptyCustomCatalog();
  const obj = raw as Partial<CustomCatalogStore>;
  const customItems = Array.isArray(obj.customItems)
    ? obj.customItems
        .filter(
          (item): item is CatalogItem =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof item.id === 'string' &&
            typeof item.name === 'string'
        )
        .slice(0, 500)
    : [];
  const iconOverrides =
    obj.iconOverrides && typeof obj.iconOverrides === 'object' && !Array.isArray(obj.iconOverrides)
      ? obj.iconOverrides
      : {};
  const itemOverrides =
    obj.itemOverrides && typeof obj.itemOverrides === 'object' && !Array.isArray(obj.itemOverrides)
      ? obj.itemOverrides
      : {};
  const ignoredSyncIds = Array.isArray(obj.ignoredSyncIds)
    ? obj.ignoredSyncIds.filter((id): id is string => typeof id === 'string').slice(0, 1000)
    : [];

  return {
    customItems,
    iconOverrides,
    itemOverrides,
    ignoredSyncIds,
  };
}

export function hasAnyWishOrCatalogData(
  banners: BannersStore,
  customCatalog: CustomCatalogStore
): boolean {
  return (
    BANNER_ORDER.some(
      (id) => banners[id].drops.length > 0 || banners[id].emptyPulls > 0
    ) ||
    customCatalog.customItems.length > 0 ||
    Object.keys(customCatalog.iconOverrides).length > 0 ||
    Object.keys(customCatalog.itemOverrides ?? {}).length > 0 ||
    (customCatalog.ignoredSyncIds?.length ?? 0) > 0
  );
}

export function formatRuDateTime(
  value: string | number | Date,
  options?: { withYear?: boolean }
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    ...(options?.withYear === false ? {} : { year: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function normalizeNameKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function applyItemOverrides(
  item: CatalogItem,
  customCatalog: CustomCatalogStore
): CatalogItem {
  const iconOv = customCatalog.iconOverrides[item.id];
  const itemOv = customCatalog.itemOverrides?.[item.id];
  const effectiveRank = itemOv?.rank ?? item.rank;
  const effectiveStandard =
    effectiveRank === 5
      ? typeof itemOv?.isStandard === 'boolean'
        ? itemOv.isStandard
        : typeof item.isStandard === 'boolean'
          ? item.isStandard
          : DEFAULT_STANDARD_5STAR_IDS.has(item.id)
      : false;

  if (!iconOv && !itemOv && !effectiveStandard && !item.isStandard) return item;

  const next: CatalogItem = {
    ...item,
    ...(itemOv?.name ? { name: itemOv.name } : {}),
    ...(itemOv?.kind ? { kind: itemOv.kind } : {}),
    ...(itemOv?.rank ? { rank: itemOv.rank } : {}),
    ...(iconOv ? { customImage: iconOv } : {}),
  };
  if (effectiveStandard) {
    next.isStandard = true;
  } else {
    delete next.isStandard;
  }
  return next;
}

export function buildCatalogMap(
  officialItems: CatalogItem[],
  customCatalog: CustomCatalogStore
): Map<string, CatalogItem> {
  const map = new Map<string, CatalogItem>();
  for (const item of officialItems) {
    map.set(item.id, applyItemOverrides(item, customCatalog));
  }
  for (const custom of customCatalog.customItems) {
    map.set(custom.id, applyItemOverrides(custom, customCatalog));
  }
  return map;
}

export function resolveFallbackItem(itemId: string): CatalogItem {
  const customPrefix = itemId.startsWith('custom:');
  return {
    id: itemId,
    kind: itemId.startsWith('weapon:') ? 'weapon' : 'character',
    name: customPrefix ? itemId.slice(7) : `Предмет #${itemId}`,
    rank: 4,
    isCustom: true,
  };
}

export function computeBannerStats(
  bannerId: BannerId,
  state: BannerState,
  catalogMap: Map<string, CatalogItem>,
  globalItemCounts?: Map<string, number>
): ComputedBannerStats {
  let runningTotal = 0;
  let last4Total = 0;
  let last5Total = 0;
  let count4 = 0;
  let count5 = 0;
  let sumPity4 = 0;
  let sumPity5 = 0;
  let win5050Wins = 0;
  let win5050Losses = 0;
  let hasGuaranteed = false;
  const trackRateUp = supportsRateUpTracking(bannerId);

  const occurrenceCounters = new Map<string, number>();

  const rows: ComputedDropRow[] = state.drops.map((drop, index) => {
    const item = catalogMap.get(drop.itemId) ?? resolveFallbackItem(drop.itemId);
    const step = Math.max(1, Math.round(Number(drop.step) || 1));
    runningTotal += step;

    let pityCount: number;
    let bannerResult: BannerDropResult | undefined;
    if (item.rank === 5) {
      pityCount = runningTotal - last5Total;
      last5Total = runningTotal;
      count5 += 1;
      sumPity5 += pityCount;

      if (trackRateUp) {
        if (item.isStandard) {
          bannerResult = 'loss';
          win5050Losses += 1;
          hasGuaranteed = true;
        } else if (hasGuaranteed) {
          bannerResult = 'guaranteed';
          hasGuaranteed = false;
        } else {
          bannerResult = 'win';
          win5050Wins += 1;
          hasGuaranteed = false;
        }
      }
    } else {
      pityCount = runningTotal - last4Total;
      last4Total = runningTotal;
      count4 += 1;
      sumPity4 += pityCount;
    }

    const prevOcc = occurrenceCounters.get(item.id) ?? 0;
    const occurrenceNumber = globalItemCounts?.get(item.id) ?? (prevOcc + 1);
    occurrenceCounters.set(item.id, prevOcc + 1);

    return {
      id: drop.id,
      index,
      bannerId,
      itemId: drop.itemId,
      item,
      step,
      totalPull: runningTotal,
      pityCount,
      occurrenceNumber,
      ...(bannerResult ? { bannerResult } : {}),
      note: drop.note,
      createdAt: drop.createdAt,
    };
  });

  const emptyPulls = Math.max(0, Math.round(Number(state.emptyPulls) || 0));
  const totalPulls = runningTotal + emptyPulls;
  const pity4Now = totalPulls - last4Total;
  const pity5Now = totalPulls - last5Total;
  const totalChecks = win5050Wins + win5050Losses;

  return {
    bannerId,
    totalPulls,
    emptyPulls,
    pity4Now,
    pity5Now,
    count4,
    count5,
    avgPity5: count5 > 0 ? Math.round((sumPity5 / count5) * 10) / 10 : null,
    avgPity4: count4 > 0 ? Math.round((sumPity4 / count4) * 10) / 10 : null,
    win5050Wins,
    win5050Losses,
    win5050Rate:
      trackRateUp && totalChecks > 0
        ? Math.round((win5050Wins / totalChecks) * 1000) / 10
        : null,
    nextIsGuaranteed: trackRateUp ? hasGuaranteed : false,
    rows,
  };
}

export function computeAllStatistics(
  bannerStats: Record<BannerId, ComputedBannerStats>
): {
  items: AggregatedItemStat[];
  total4: number;
  total5: number;
  totalPulls: number;
  avgPity5: number | null;
} {
  const byItem = new Map<string, AggregatedItemStat>();
  let total4 = 0;
  let total5 = 0;
  let totalPulls = 0;
  let sum5 = 0;

  for (const bannerId of BANNER_ORDER) {
    const stat = bannerStats[bannerId];
    totalPulls += stat.totalPulls;
    total4 += stat.count4;
    total5 += stat.count5;

    for (const row of stat.rows) {
      if (row.item.rank === 5) {
        sum5 += row.pityCount;
      }
      let entry = byItem.get(row.item.id);
      if (!entry) {
        entry = {
          item: row.item,
          count: 0,
          byBanner: {
            character: 0,
            weapon: 0,
            standard: 0,
            chronicled: 0,
            beginner: 0,
          },
          drops: [],
        };
        byItem.set(row.item.id, entry);
      }
      entry.count += 1;
      entry.byBanner[bannerId] += 1;
      entry.drops.push({
        dropId: row.id,
        bannerId,
        totalPull: row.totalPull,
        pityCount: row.pityCount,
      });
    }
  }

  return {
    items: [...byItem.values()],
    total4,
    total5,
    totalPulls,
    avgPity5: total5 > 0 ? Math.round((sum5 / total5) * 10) / 10 : null,
  };
}

export function formatConstellationOrRefinement(kind: 'character' | 'weapon', count: number): string {
  const safeCount = Math.max(1, count);
  if (kind === 'character') {
    const c = Math.min(6, safeCount - 1);
    return `C${c} / ${safeCount} шт`;
  }
  const r = Math.min(5, safeCount);
  return `R${r} / ${safeCount} шт`;
}

export function formatPityStatus(
  bannerId: BannerId,
  rank: 4 | 5,
  pityCount: number
): { label: string; toneClass: string } {
  if (rank === 4) {
    if (pityCount <= 4) return { label: 'ранняя', toneClass: 'text-emerald-300' };
    return { label: 'в гаранте', toneClass: 'text-rarity-4' };
  }
  const soft = BANNER_META[bannerId].softPity5;
  if (pityCount <= 35) return { label: 'очень ранняя', toneClass: 'text-emerald-300' };
  if (pityCount < soft) return { label: 'до софта', toneClass: 'text-sky-300' };
  if (pityCount <= soft + 7) return { label: 'софт-гарант', toneClass: 'text-accent-hover' };
  return { label: 'поздняя', toneClass: 'text-rose-300' };
}

export function findItemMatchByName(
  queryName: string,
  catalog: CatalogItem[]
): { exact: CatalogItem | null; suggestions: CatalogItem[] } {
  const norm = normalizeNameKey(queryName);
  if (!norm) return { exact: null, suggestions: [] };

  // 1. Check official items first (not isCustom)
  for (const item of catalog) {
    if (!item.isCustom && normalizeNameKey(item.name) === norm) {
      return { exact: item, suggestions: [item] };
    }
    if (!item.isCustom && item.route && normalizeNameKey(item.route) === norm) {
      return { exact: item, suggestions: [item] };
    }
    if (!item.isCustom && item.aliases?.some((a) => normalizeNameKey(a) === norm)) {
      return { exact: item, suggestions: [item] };
    }
  }

  // 2. Check custom items with uploaded images
  for (const item of catalog) {
    if (item.customImage && normalizeNameKey(item.name) === norm) {
      return { exact: item, suggestions: [item] };
    }
  }

  // 3. Fallback to any custom item
  for (const item of catalog) {
    if (normalizeNameKey(item.name) === norm) {
      return { exact: item, suggestions: [item] };
    }
  }

  // Fuzzy similarity via Levenshtein distance for typo correction (prefer official items)
  const scored = catalog
    .map((item) => {
      const candidates = [item.name, ...(item.aliases ?? [])];
      let best = Infinity;
      for (const c of candidates) {
        const cn = normalizeNameKey(c);
        if (cn.includes(norm) || norm.includes(cn)) {
          best = Math.min(best, Math.abs(cn.length - norm.length) * 0.4);
        } else {
          best = Math.min(best, levenshtein(norm, cn));
        }
      }
      if (item.isCustom) best += 0.5;
      return { item, score: best };
    })
    .filter((x) => x.score <= Math.max(3, Math.floor(norm.length * 0.4)))
    .sort((a, b) => a.score - b.score)
    .slice(0, 5)
    .map((x) => x.item);

  return { exact: null, suggestions: scored };
}

export function cleanupDuplicateCustomItems(
  customCatalog: CustomCatalogStore,
  officialCatalog: CatalogItem[],
  banners: BannersStore
): {
  cleanedCustomCatalog: CustomCatalogStore;
  updatedBanners: BannersStore;
  cleanedCount: number;
} {
  if (customCatalog.customItems.length === 0 || officialCatalog.length === 0) {
    return {
      cleanedCustomCatalog: customCatalog,
      updatedBanners: banners,
      cleanedCount: 0,
    };
  }

  const officialByName = new Map<string, CatalogItem>();
  for (const off of officialCatalog) {
    const k = normalizeNameKey(off.name);
    if (k && !officialByName.has(k)) {
      officialByName.set(k, off);
    }
  }

  const remappedIds = new Map<string, string>();
  const keptCustomItems: CatalogItem[] = [];

  for (const item of customCatalog.customItems) {
    const k = normalizeNameKey(item.name);
    const matchedOfficial = officialByName.get(k);
    if (matchedOfficial && !item.customImage) {
      remappedIds.set(item.id, matchedOfficial.id);
    } else {
      keptCustomItems.push(item);
    }
  }

  if (remappedIds.size === 0) {
    return {
      cleanedCustomCatalog: customCatalog,
      updatedBanners: banners,
      cleanedCount: 0,
    };
  }

  const keptIconOverrides: Record<string, string> = { ...customCatalog.iconOverrides };
  const keptItemOverrides: Record<string, ItemOverride> = { ...customCatalog.itemOverrides };
  for (const dummyId of remappedIds.keys()) {
    delete keptIconOverrides[dummyId];
    delete keptItemOverrides[dummyId];
  }

  const cleanedCustomCatalog: CustomCatalogStore = {
    ...customCatalog,
    customItems: keptCustomItems,
    iconOverrides: keptIconOverrides,
    itemOverrides: keptItemOverrides,
  };

  const updatedBanners: BannersStore = { ...banners };
  for (const bannerId of BANNER_ORDER) {
    const state = updatedBanners[bannerId];
    let changed = false;
    const nextDrops = state.drops.map((drop) => {
      const targetId = remappedIds.get(drop.itemId);
      if (targetId) {
        changed = true;
        return { ...drop, itemId: targetId };
      }
      return drop;
    });
    if (changed) {
      updatedBanners[bannerId] = {
        ...state,
        drops: nextDrops,
      };
    }
  }

  return {
    cleanedCustomCatalog,
    updatedBanners,
    cleanedCount: remappedIds.size,
  };
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

export interface ParsedImportRow {
  lineNumber: number;
  rawLine: string;
  totalCol: number | null;
  totalPull: number;
  rawName: string;
  step: number;
  matchedItem: CatalogItem | null;
  suggestions: CatalogItem[];
}

export function parseSheetText(
  rawText: string,
  catalog: CatalogItem[],
  options?: { baseTotal?: number }
): ParsedImportRow[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed: ParsedImportRow[] = [];
  const baseTotal = Math.max(0, Math.round(Number(options?.baseTotal) || 0));
  let prevTotal = 0;

  lines.forEach((line, idx) => {
    // Expect 2 columns: cumulative pull number + character/weapon name
    let parts = line.split('\t').map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) {
      parts = line.split(';').map((p) => p.trim()).filter(Boolean);
    }
    if (parts.length < 2) {
      const m2 = line.match(/^(\d+)\s+(.+)$/);
      if (m2) {
        parts = [m2[1], m2[2].trim()];
      }
    }

    let totalCol: number | null = null;
    let rawName = line;

    if (parts.length >= 2 && /^\d+$/.test(parts[0])) {
      totalCol = Number(parts[0]);
      rawName = parts.slice(1).join(' ').trim();
    } else if (parts.length >= 2) {
      rawName = parts[parts.length - 1].trim();
    }

    const { exact, suggestions } = findItemMatchByName(rawName, catalog);

    // Skip obvious header rows (only when not matching a real catalog item)
    const headerCheck = normalizeNameKey(rawName);
    if (
      !exact &&
      (headerCheck === 'имя' ||
        headerCheck === 'название' ||
        headerCheck === 'персонаж' ||
        headerCheck === 'оружие' ||
        headerCheck === 'круток после гаранта' ||
        headerCheck === 'всего' ||
        headerCheck === 'шаг' ||
        headerCheck.startsWith('молитва события') ||
        headerCheck === 'молитва хроник' ||
        headerCheck === 'молитва новичка' ||
        headerCheck === 'стандартная молитва')
    ) {
      return;
    }

    if (parsed.length === 0 && baseTotal > 0 && totalCol !== null && totalCol > baseTotal) {
      prevTotal = baseTotal;
    }

    let step: number;
    if (totalCol !== null && totalCol > prevTotal) {
      step = totalCol - prevTotal;
      prevTotal = totalCol;
    } else {
      step = 1;
      prevTotal += 1;
    }

    parsed.push({
      lineNumber: idx + 1,
      rawLine: line,
      totalCol,
      totalPull: prevTotal,
      rawName,
      step,
      matchedItem: exact,
      suggestions,
    });
  });

  return parsed;
}

export async function compressImageFileToDataUrl(file: File, maxSize = 160): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не удалось прочитать изображение'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = maxSize;
    canvas.height = maxSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');

    const scale = Math.max(maxSize / img.width, maxSize / img.height);
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    const dx = (maxSize - drawW) / 2;
    const dy = (maxSize - drawH) / 2;

    ctx.clearRect(0, 0, maxSize, maxSize);
    ctx.drawImage(img, dx, dy, drawW, drawH);

    return canvas.toDataURL('image/webp', 0.86);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function buildDemoBanners(catalog: CatalogItem[]): BannersStore {
  const pick = (name: string, fallbackId: string): string => {
    const found = findItemMatchByName(name, catalog).exact;
    return found ? found.id : fallbackId;
  };

  const now = Date.now();
  const makeDrops = (rows: Array<[number, string]>): DropEvent[] =>
    rows.map(([step, name], i) => ({
      id: `demo_${i}_${Math.random().toString(36).slice(2, 7)}`,
      itemId: pick(name, `custom:${name}`),
      step,
      createdAt: now - (rows.length - i) * 60000,
    }));

  // Mirrors realistic pull sequences like the user's screenshots for immediate preview
  return {
    character: {
      emptyPulls: 0,
      drops: makeDrops([
        [10, 'Сахароза'],
        [9, 'Фишль'],
        [10, 'Гроза драконов'],
        [3, 'Сян Лин'],
        [6, 'Венти'],
        [1, 'Сян Лин'],
        [9, 'Церемониальный лук'],
        [9, 'Син Цю'],
        [10, 'Син Цю'],
        [10, 'Сахароза'],
        [10, 'Меч-колокол'],
        [9, 'Сахароза'],
        [10, 'Церемониальный двуручный меч'],
        [6, 'Нин Гуан'],
        [1, 'Тарталья'],
        [3, 'Чун Юнь'],
        [9, 'Диона'],
        [9, 'Рэйзор'],
        [4, 'Копьё Фавония'],
        [6, 'Чун Юнь'],
        [3, 'Дилюк'],
        [6, 'Меч-колокол'],
        [10, 'Чун Юнь'],
        [10, 'Ржавый лук'],
        [8, 'Рэйзор'],
        [9, 'Церемониальный двуручный меч'],
        [9, 'Сахароза'],
        [10, 'Беннет'],
        [10, 'Беннет'],
        [3, 'Гань Юй'],
        [6, 'Сян Лин'],
        [7, 'Син Цю'],
        [9, 'Сян Лин'],
        [10, 'Двуручный меч Фавония'],
        [7, 'Сян Лин'],
        [9, 'Беннет'],
        [1, 'Синь Янь'],
        [4, 'Синь Янь'],
        [10, 'Песнь странника'],
        [6, 'Сян Лин'],
        [6, 'Ху Тао'],
        [3, 'Церемониальный двуручный меч'],
        [9, 'Барбара'],
        [5, 'Фишль'],
        [10, 'Розария'],
        [9, 'Меч-колокол'],
        [9, 'Сахароза'],
        [10, 'Сян Лин'],
        [10, 'Копьё Фавония'],
        [9, 'Диона'],
        [8, 'Розария'],
        [10, 'Беннет'],
      ]),
    },
    weapon: {
      emptyPulls: 7,
      drops: makeDrops([
        [2, 'Драконий рык'],
        [8, 'Каменное копьё'],
        [9, 'Каменное копьё'],
        [6, 'Драконий рык'],
        [9, 'Беннет'],
        [9, 'Каменный меч'],
        [8, 'Каменное копьё'],
        [1, 'Каменный меч'],
        [8, 'Драконий рык'],
        [5, 'Волчья погибель'],
        [1, 'Син Цю'],
        [8, 'Церемониальный лук'],
        [5, 'Диона'],
        [8, 'Песнь странника'],
        [9, 'Каменное копьё'],
        [4, 'Боевой лук Фавония'],
        [5, 'Гроза драконов'],
        [4, 'Вспышка во тьме'],
        [9, 'Гроза драконов'],
        [3, 'Небесный меч'],
        [5, 'Охотник во тьме'],
        [8, 'Молитва святым ветрам'],
        [1, 'Кодекс Фавония'],
        [9, 'Копьё Фавония'],
        [9, 'Охотник во тьме'],
        [4, 'Небесное крыло'],
      ]),
    },
    standard: {
      emptyPulls: 1,
      drops: makeDrops([
        [6, 'Меч Фавония'],
        [9, 'Чун Юнь'],
        [9, 'Двуручный меч Фавония'],
        [9, 'Сян Лин'],
        [9, 'Кодекс Фавония'],
        [1, 'Чун Юнь'],
        [9, 'Меч-колокол'],
        [4, 'Гроза драконов'],
        [8, 'Бэй Доу'],
        [10, 'Гроза драконов'],
        [2, 'Небесное величие'],
        [8, 'Сян Лин'],
        [10, 'Око сознания'],
        [10, 'Беннет'],
        [2, 'Двуручный меч Фавония'],
        [4, 'Церемониальный меч'],
        [9, 'Ноэлль'],
        [9, 'Меч Фавония'],
        [9, 'Сян Лин'],
        [9, 'Церемониальный меч'],
        [6, 'Джинн'],
        [4, 'Сян Лин'],
        [9, 'Церемониальный двуручный меч'],
      ]),
    },
    chronicled: {
      emptyPulls: 10,
      drops: makeDrops([[10, 'Меч Фавония']]),
    },
    beginner: {
      emptyPulls: 5,
      drops: makeDrops([
        [8, 'Ноэлль'],
        [7, 'Фишль'],
      ]),
    },
  };
}
