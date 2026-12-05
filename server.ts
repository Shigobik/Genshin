import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const YATTA_API_BASE = 'https://gi.yatta.moe/api/v2/ru';
const YATTA_ASSET_BASE = 'https://gi.yatta.moe/assets/UI';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const ICON_CACHE_MAX = 900;
const DATA_DIR = path.resolve(__dirname, 'data');
const WISH_CATALOG_FILE = path.join(DATA_DIR, 'wish-catalog.json');
const ICONS_DIR = path.join(DATA_DIR, 'icons');
const ICON_SUBDIRS = {
  character: 'characters',
  weapon: 'weapons',
  material: 'materials',
} as const;

type IconCategory = keyof typeof ICON_SUBDIRS;

function resolveIconSubDir(iconName: string, category?: IconCategory): string {
  if (category && ICON_SUBDIRS[category]) return ICON_SUBDIRS[category];
  if (iconName.startsWith('UI_AvatarIcon_')) return ICON_SUBDIRS.character;
  if (iconName.startsWith('UI_EquipIcon_')) return ICON_SUBDIRS.weapon;
  return ICON_SUBDIRS.material;
}

function ensureDataDirs() {
  for (const subDir of Object.values(ICON_SUBDIRS)) {
    const dirPath = path.join(ICONS_DIR, subDir);
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
  }
}

function readDiskWishCatalog(): { items: WishCatalogItem[]; updatedAt: number } | null {
  try {
    if (!fs.existsSync(WISH_CATALOG_FILE)) return null;
    const raw = fs.readFileSync(WISH_CATALOG_FILE, 'utf8');
    const parsed = JSON.parse(raw) as { items?: WishCatalogItem[]; updatedAt?: number };
    if (!Array.isArray(parsed.items) || parsed.items.length === 0) return null;
    return {
      items: parsed.items,
      updatedAt: Number(parsed.updatedAt) || Date.now(),
    };
  } catch {
    return null;
  }
}

function writeDiskWishCatalog(items: WishCatalogItem[], updatedAt: number) {
  try {
    ensureDataDirs();
    fs.writeFileSync(
      WISH_CATALOG_FILE,
      JSON.stringify({ updatedAt, items }, null, 2),
      'utf8'
    );
  } catch (err) {
    console.error('Failed to write disk wish catalog:', err);
  }
}

async function fetchAndStoreIcon(
  iconName: string,
  forceRefresh = false,
  category?: IconCategory
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!/^[A-Za-z0-9_]{3,80}$/.test(iconName)) return null;

  const subDir = resolveIconSubDir(iconName, category);
  const diskPath = path.join(ICONS_DIR, subDir, `${iconName}.png`);

  if (!forceRefresh) {
    const cached = iconCache.get(iconName);
    if (cached) return cached;

    if (fs.existsSync(diskPath)) {
      try {
        const buffer = fs.readFileSync(diskPath);
        const entry = { buffer, contentType: 'image/png' };
        iconCache.set(iconName, entry);
        return entry;
      } catch {
        // Fallback to upstream
      }
    }
  }

  try {
    const imgRes = await fetch(`${YATTA_ASSET_BASE}/${iconName}.png`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!imgRes.ok) return null;
    const arrayBuf = await imgRes.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    const contentType = imgRes.headers.get('content-type') || 'image/png';

    ensureDataDirs();
    try {
      fs.writeFileSync(diskPath, buffer);
    } catch {
      // Ignore disk write failure
    }

    if (iconCache.size >= ICON_CACHE_MAX) {
      const firstKey = iconCache.keys().next().value;
      if (firstKey) iconCache.delete(firstKey);
    }
    const entry = { buffer, contentType };
    iconCache.set(iconName, entry);
    return entry;
  } catch {
    return null;
  }
}

interface RawAvatarListItem {
  id: number | string;
  name: string;
  rank: number;
  icon: string;
  route?: string;
  element?: string;
  weaponType?: string;
}

interface RawWeaponListItem {
  id: number;
  name: string;
  rank: number;
  icon: string;
  route?: string;
  type?: string;
}

export interface WishCatalogItem {
  id: string;
  kind: 'character' | 'weapon';
  name: string;
  rank: 4 | 5;
  icon: string;
  route: string;
  aliases: string[];
  element?: string;
  weaponType?: string;
}

let wishCatalogCache: { items: WishCatalogItem[]; updatedAt: number } | null = null;
const iconCache = new Map<string, { buffer: Buffer; contentType: string }>();

const CHARACTER_RU_ALIASES: Record<string, string[]> = {
  'Аяка': ['Камисато Аяка'],
  'Аято': ['Камисато Аято'],
  'Райдэн': ['Сёгун Райдэн', 'Баал', 'Эи'],
  'Кадзуха': ['Каэдэхара Кадзуха'],
  'Итто': ['Аратаки Итто'],
  'Кокоми': ['Сангономия Кокоми'],
  'Сара': ['Кудзё Сара'],
  'Хэйдзо': ['Сиканоин Хэйдзо'],
  'Синобу': ['Куки Синобу'],
  'Мидзуки': ['Юмэмидзуки Мидзуки'],
  'Тарталья': ['Чайльд', 'Аякс'],
  'Странник': ['Скарамучча'],
  'Тиори': ['Чиори'],
};

const WEAPON_TYPE_RU: Record<string, string> = {
  WEAPON_SWORD_ONE_HAND: 'Одноручное',
  WEAPON_CLAYMORE: 'Двуручное',
  WEAPON_POLE: 'Древковое',
  WEAPON_BOW: 'Лук',
  WEAPON_CATALYST: 'Катализатор',
};

async function fetchUpstreamWishCatalog(): Promise<WishCatalogItem[]> {

  const [avatarRes, weaponRes] = await Promise.all([
    fetch(`${YATTA_API_BASE}/avatar`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    }),
    fetch(`${YATTA_API_BASE}/weapon`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    }),
  ]);

  if (!avatarRes.ok || !weaponRes.ok) {
    if (wishCatalogCache) return wishCatalogCache.items;
    throw new Error('Upstream wish catalog API error');
  }

  const avatarPayload = (await avatarRes.json()) as {
    data?: { items?: Record<string, RawAvatarListItem> };
  };
  const weaponPayload = (await weaponRes.json()) as {
    data?: { items?: Record<string, RawWeaponListItem> };
  };

  const items: WishCatalogItem[] = [];
  const seenNames = new Set<string>();

  for (const raw of Object.values(avatarPayload.data?.items ?? {})) {
    const idStr = String(raw.id);
    if (idStr.startsWith('10000005') || idStr.startsWith('10000007')) continue;
    const rank = Number(raw.rank) === 5 ? 5 : 4;
    if (!raw.name || seenNames.has(`character:${raw.name}`)) continue;
    seenNames.add(`character:${raw.name}`);

    const aliases = [...(CHARACTER_RU_ALIASES[raw.name] ?? [])];
    if (raw.route) aliases.push(raw.route);

    items.push({
      id: `avatar:${idStr}`,
      kind: 'character',
      name: raw.name,
      rank,
      icon: raw.icon || '',
      route: raw.route || '',
      aliases,
      element: raw.element,
      weaponType: raw.weaponType ? WEAPON_TYPE_RU[raw.weaponType] : undefined,
    });
  }

  for (const raw of Object.values(weaponPayload.data?.items ?? {})) {
    const rankNum = Number(raw.rank);
    if (rankNum !== 4 && rankNum !== 5) continue;
    if (!raw.name || seenNames.has(`weapon:${raw.name}`)) continue;
    seenNames.add(`weapon:${raw.name}`);

    items.push({
      id: `weapon:${raw.id}`,
      kind: 'weapon',
      name: raw.name,
      rank: rankNum as 4 | 5,
      icon: raw.icon || '',
      route: raw.route || '',
      aliases: raw.route ? [raw.route] : [],
      weaponType: raw.type ? WEAPON_TYPE_RU[raw.type] : undefined,
    });
  }

  items.sort(
    (a, b) =>
      b.rank - a.rank ||
      a.kind.localeCompare(b.kind) ||
      a.name.localeCompare(b.name, 'ru')
  );

  wishCatalogCache = { items, updatedAt: Date.now() };
  return items;
}

async function getOfflineFirstWishCatalog(): Promise<{
  items: WishCatalogItem[];
  updatedAt: number;
}> {
  if (wishCatalogCache && wishCatalogCache.items.length > 0) {
    return wishCatalogCache;
  }
  const disk = readDiskWishCatalog();
  if (disk) {
    wishCatalogCache = disk;
    return disk;
  }
  const items = await fetchUpstreamWishCatalog();
  const updatedAt = Date.now();
  wishCatalogCache = { items, updatedAt };
  writeDiskWishCatalog(items, updatedAt);
  return { items, updatedAt };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/gacha-log/page', async (req: Request, res: Response) => {
    const { authUrl, gachaType, page = 1, size = 20, endId = '0' } = req.body || {};
    if (!authUrl || typeof authUrl !== 'string') {
      res.status(400).json({ error: 'Не указана ссылка' });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(authUrl.trim());
    } catch {
      res.status(400).json({ error: 'Некорректная ссылка на историю' });
      return;
    }

    const host = parsedUrl.hostname.toLowerCase();
    const isHoyoverseHost =
      host === 'hoyoverse.com' ||
      host.endsWith('.hoyoverse.com') ||
      host === 'mihoyo.com' ||
      host.endsWith('.mihoyo.com');

    if (parsedUrl.protocol !== 'https:' || !isHoyoverseHost) {
      res.status(400).json({
        error: 'Ссылка должна вести по HTTPS на официальные серверы игры (hoyoverse.com или mihoyo.com)',
      });
      return;
    }

    const allowedPaths = ['/event/gacha_info/api/getGachaLog', '/gacha_info/api/getGachaLog'];
    let targetEndpoint: string;
    if (allowedPaths.includes(parsedUrl.pathname)) {
      targetEndpoint = `${parsedUrl.origin}${parsedUrl.pathname}`;
    } else {
      const isMihoyo = host === 'mihoyo.com' || host.endsWith('.mihoyo.com');
      targetEndpoint = isMihoyo
        ? 'https://public-operation-hk4e.mihoyo.com/gacha_info/api/getGachaLog'
        : 'https://public-operation-hk4e.hoyoverse.com/gacha_info/api/getGachaLog';
    }

    const allowedGachaTypes = new Set(['100', '200', '301', '302', '400', '500']);
    const safePage = Math.max(1, Math.min(500, Math.floor(Number(page) || 1)));
    const safeSize = Math.max(1, Math.min(20, Math.floor(Number(size) || 20)));
    const safeEndId = /^\d{1,30}$/.test(String(endId)) ? String(endId) : '0';

    const queryParams = new URLSearchParams(parsedUrl.search);
    if (gachaType && allowedGachaTypes.has(String(gachaType))) {
      queryParams.set('gacha_type', String(gachaType));
    }
    queryParams.set('page', String(safePage));
    queryParams.set('size', String(safeSize));
    queryParams.set('end_id', safeEndId);
    if (!queryParams.has('lang')) queryParams.set('lang', 'ru-ru');

    const fullUrl = `${targetEndpoint}?${queryParams.toString()}`;

    try {
      const upstreamRes = await fetch(fullUrl, {
        method: 'GET',
        redirect: 'error',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(12000),
      });

      if (!upstreamRes.ok) {
        res.status(upstreamRes.status).json({
          error: `Сервер игры вернул статус HTTP ${upstreamRes.status}`,
        });
        return;
      }

      const data = await upstreamRes.json();
      res.json(data);
    } catch (err) {
      console.error('Error proxying gacha log request:', err);
      res.status(502).json({
        error: 'Не удалось связаться с сервером игры. Проверьте интернет или повторите позже.',
      });
    }
  });

  app.get('/api/wish-catalog', async (_req: Request, res: Response) => {
    try {
      const { items, updatedAt } = await getOfflineFirstWishCatalog();
      res.json({
        total: items.length,
        updatedAt,
        items,
      });
    } catch (error) {
      console.error('Failed to load wish catalog:', error);
      res.status(502).json({
        error: 'Не удалось загрузить каталог персонажей и оружия.',
      });
    }
  });

  app.post('/api/wish-catalog/sync', async (_req: Request, res: Response) => {
    try {
      const items = await fetchUpstreamWishCatalog();
      const updatedAt = Date.now();
      wishCatalogCache = { items, updatedAt };
      writeDiskWishCatalog(items, updatedAt);

      // Download and save all icons locally in controlled batches



      const iconEntriesMap = new Map<string, IconCategory>();
      for (const item of items) {
        if (item.icon && !iconEntriesMap.has(item.icon)) {
          iconEntriesMap.set(item.icon, item.kind);
        }
      }
      const iconEntries = Array.from(iconEntriesMap.entries());
      let downloadedIcons = 0;
      const BATCH_SIZE = 12;


      for (let i = 0; i < iconEntries.length; i += BATCH_SIZE) {
        const chunk = iconEntries.slice(i, i + BATCH_SIZE);
        const results = await Promise.all(

          chunk.map(([name, kind]) => fetchAndStoreIcon(name, true, kind))
        );
        downloadedIcons += results.filter(Boolean).length;
      }

      res.json({
        total: items.length,
        updatedAt,
        downloadedIcons,
        items,
      });
    } catch (error) {
      console.error('Failed to sync wish catalog:', error);
      res.status(502).json({
        error: 'Не удалось скачать обновления из внешней базы.',
      });
    }
  });

  app.post('/api/wish-catalog/sync/:id', async (req: Request, res: Response) => {
    const targetId = decodeURIComponent(String(req.params.id || ''));
    if (!targetId) {
      res.status(400).json({ error: 'Не указан идентификатор записи' });
      return;
    }
    try {
      const freshItems = await fetchUpstreamWishCatalog();
      const freshItem = freshItems.find((item) => item.id === targetId);
      if (!freshItem) {
        res.status(404).json({ error: 'Запись не найдена во внешней базе' });
        return;
      }

      if (freshItem.icon) {
        await fetchAndStoreIcon(freshItem.icon, true);
      }

      const current = await getOfflineFirstWishCatalog();
      const updatedItems = current.items.some((i) => i.id === targetId)
        ? current.items.map((i) => (i.id === targetId ? freshItem : i))
        : [...current.items, freshItem];
      const updatedAt = Date.now();
      wishCatalogCache = { items: updatedItems, updatedAt };
      writeDiskWishCatalog(updatedItems, updatedAt);

      res.json({ item: freshItem, updatedAt });
    } catch (error) {
      console.error(`Failed to sync catalog item ${targetId}:`, error);
      res.status(502).json({
        error: 'Не удалось обновить эту запись из внешней базы.',
      });
    }
  });

  app.get('/api/icon/:name', async (req: Request, res: Response) => {
    const iconName = String(req.params.name || '').replace(/\.png$/i, '');
    if (!/^[A-Za-z0-9_]{3,80}$/.test(iconName)) {
      res.status(400).send('Invalid icon name');
      return;
    }

    const entry = await fetchAndStoreIcon(iconName, false);
    if (!entry) {
      res.status(404).send('Icon not found');
      return;
    }

    res.setHeader('Content-Type', entry.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(entry.buffer);
  });

  app.use('/data', express.static(DATA_DIR));
  app.use('/Genshin/data', express.static(DATA_DIR));

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
