import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const ICONS_DIR = path.join(DATA_DIR, 'icons');
const ICON_SUBDIRS = {
  character: 'characters',
  weapon: 'weapons',
  material: 'materials',
};
const CATALOG_FILE = path.join(DATA_DIR, 'wish-catalog.json');

const YATTA_API_BASE = 'https://gi.yatta.moe/api/v2/ru';
const YATTA_ASSET_BASE = 'https://gi.yatta.moe/assets/UI';

const CHARACTER_RU_ALIASES = {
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

const WEAPON_TYPE_RU = {
  WEAPON_SWORD_ONE_HAND: 'Одноручное',
  WEAPON_CLAYMORE: 'Двуручное',
  WEAPON_POLE: 'Древковое',
  WEAPON_BOW: 'Лук',
  WEAPON_CATALYST: 'Катализатор',
};

async function fetchUpstreamCatalog() {
  console.log('Fetching avatars and weapons from Yatta API...');
  const [avatarRes, weaponRes] = await Promise.all([
    fetch(`${YATTA_API_BASE}/avatar`, { headers: { Accept: 'application/json' } }),
    fetch(`${YATTA_API_BASE}/weapon`, { headers: { Accept: 'application/json' } }),
  ]);

  if (!avatarRes.ok || !weaponRes.ok) {
    throw new Error(`Upstream API failed: avatar=${avatarRes.status}, weapon=${weaponRes.status}`);
  }

  const avatarPayload = await avatarRes.json();
  const weaponPayload = await weaponRes.json();

  const items = [];
  const seenNames = new Set();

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
      rank: rankNum,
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

  return items;
}

async function downloadIcon(iconName, category) {
  if (!iconName || !/^[A-Za-z0-9_]{3,80}$/.test(iconName)) return false;
  const subDir = ICON_SUBDIRS[category] || 'materials';
  const targetDir = path.join(ICONS_DIR, subDir);
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }
  const filePath = path.join(targetDir, `${iconName}.png`);
  if (fs.existsSync(filePath)) {
    return false; // Already downloaded
  }

  try {
    const res = await fetch(`${YATTA_ASSET_BASE}/${iconName}.png`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return false;
    const arrayBuffer = await res.arrayBuffer();
    fs.writeFileSync(filePath, Buffer.from(arrayBuffer));
    return true;
  } catch (err) {
    console.warn(`Failed to download icon ${iconName}:`, err.message);
    return false;
  }
}

async function main() {
  for (const subDir of Object.values(ICON_SUBDIRS)) {
    const dirPath = path.join(ICONS_DIR, subDir);
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
  }

  const items = await fetchUpstreamCatalog();
  console.log(`Found ${items.length} items in catalog.`);

  let newIconsCount = 0;
  const iconEntriesMap = new Map();
  for (const item of items) {
    if (item.icon && !iconEntriesMap.has(item.icon)) {
      iconEntriesMap.set(item.icon, item.kind);
    }
  }
  const iconEntries = Array.from(iconEntriesMap.entries());
  console.log(`Checking ${iconEntries.length} icons...`);

  const BATCH_SIZE = 10;
  for (let i = 0; i < iconEntries.length; i += BATCH_SIZE) {
    const batch = iconEntries.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(batch.map(([name, kind]) => downloadIcon(name, kind)));
    newIconsCount += results.filter(Boolean).length;
    if (newIconsCount > 0 && i % 50 === 0) {
      console.log(`Downloaded ${newIconsCount} new icons so far...`);
    }
  }

  const updatedAt = Date.now();
  fs.writeFileSync(
    CATALOG_FILE,
    JSON.stringify({ updatedAt, items }, null, 2),
    'utf8'
  );

  console.log(`Catalog updated! Total items: ${items.length}, newly downloaded icons: ${newIconsCount}`);
}

main().catch((err) => {
  console.error('Sync failed:', err);
  process.exit(1);
});

main().catch((err) => {
  console.error('Sync failed:', err);
  process.exit(1);
});
