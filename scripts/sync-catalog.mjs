import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const ICONS_DIR = path.join(DATA_DIR, 'icons');
const ICONS_CHARACTER_DIR = path.join(ICONS_DIR, 'Character');
const ICONS_WEAPONS_DIR = path.join(ICONS_DIR, 'Weapons');
const ICONS_RESOURCES_DIR = path.join(ICONS_DIR, 'Resources');
const ICONS_ELEMENTS_DIR = path.join(ICONS_DIR, 'Elements');
const CATALOG_FILE = path.join(DATA_DIR, 'wish-catalog.json');
const RESOURCE_DATA_FILE = path.join(DATA_DIR, 'resource-data.json');

const YATTA_API_BASE = 'https://gi.yatta.moe/api/v2/ru';
const YATTA_ASSET_BASE = 'https://gi.yatta.moe/assets/UI';
const ANIME_GAME_DATA_BASE =
  'https://gitlab.com/Dimbreath/AnimeGameData/-/raw/master/ExcelBinOutput';

// Essential currency & progression item IDs kept in data/icons/Resources
const CORE_RESOURCE_IDS = [
  '201', // Primogem
  '202', // Mora
  '223', // Intertwined Fate
  '224', // Acquaint Fate
  '104001', // Wanderer's Advice
  '104002', // Adventurer's Experience
  '104003', // Hero's Wit
  '104011', // Enhancement Ore
  '104012', // Fine Enhancement Ore
  '104013', // Mystic Enhancement Ore
  '104319', // Crown of Insight
];

const FALLBACK_CURRENCY_ICONS = ['UI_ItemIcon_201', 'UI_ItemIcon_223', 'UI_ItemIcon_224'];

const ELEMENT_ICONS = [
  'UI_Buff_Element_Wind',
  'UI_Buff_Element_Fire',
  'UI_Buff_Element_Ice',
  'UI_Buff_Element_Water',
  'UI_Buff_Element_Electric',
  'UI_Buff_Element_Rock',
  'UI_Buff_Element_Grass',
];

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

const RUN_CACHE_BUST = Date.now();

function withCacheBust(url) {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}t=${RUN_CACHE_BUST}`;
}

async function fetchJson(url, { bustCache = false } = {}) {
  const targetUrl = bustCache ? withCacheBust(url) : url;
  const res = await fetch(targetUrl, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${targetUrl}`);
  }
  return res.json();
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const runners = Array.from(
    { length: Math.min(concurrency, Math.max(1, items.length)) },
    () => next()
  );
  await Promise.all(runners);
  return results;
}

function migrateLegacyFlatIcons() {
  if (!fs.existsSync(ICONS_DIR)) return;
  const entries = fs.readdirSync(ICONS_DIR, { withFileTypes: true });
  let moved = 0;

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.png')) continue;
    const oldPath = path.join(ICONS_DIR, entry.name);
    let targetDir = ICONS_RESOURCES_DIR;
    if (entry.name.startsWith('UI_AvatarIcon_')) {
      targetDir = ICONS_CHARACTER_DIR;
    } else if (entry.name.startsWith('UI_EquipIcon_')) {
      targetDir = ICONS_WEAPONS_DIR;
    }
    const newPath = path.join(targetDir, entry.name);
    if (!fs.existsSync(newPath)) {
      fs.renameSync(oldPath, newPath);
      moved++;
    } else {
      fs.unlinkSync(oldPath);
    }
  }

  if (moved > 0) {
    console.log(`Migrated ${moved} existing icons into Character/Weapons/Resources subfolders.`);
  }
}

async function downloadIcon(iconName, targetDir) {
  if (!iconName || !/^[A-Za-z0-9_]{3,80}$/.test(iconName)) return false;
  const filePath = path.join(targetDir, `${iconName}.png`);
  if (fs.existsSync(filePath)) {
    return false;
  }

  try {
    const res = await fetch(withCacheBust(`${YATTA_ASSET_BASE}/${iconName}.png`), {
      signal: AbortSignal.timeout(12000),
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

async function fetchUpstreamCatalogAndMaterials() {
  console.log('Fetching avatars, weapons, and materials from Yatta API...');
  const [avatarPayload, weaponPayload, materialPayload] = await Promise.all([
    fetchJson(`${YATTA_API_BASE}/avatar`, { bustCache: true }),
    fetchJson(`${YATTA_API_BASE}/weapon`, { bustCache: true }),
    fetchJson(`${YATTA_API_BASE}/material`, { bustCache: true }),
  ]);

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

  const rawMaterials = materialPayload.data?.items ?? {};
  return { items, rawMaterials };
}

function normalizeCostMap(rawCostItems) {
  const out = {};
  if (!rawCostItems || typeof rawCostItems !== 'object') return out;
  for (const [id, count] of Object.entries(rawCostItems)) {
    const n = Number(count);
    if (Number.isFinite(n) && n > 0) {
      out[String(id)] = n;
    }
  }
  return out;
}

function extractPromoteSteps(promoteList) {
  if (!Array.isArray(promoteList)) return [];
  const steps = [];
  for (let asc = 1; asc <= 6; asc++) {
    const entry = promoteList.find((p) => Number(p?.promoteLevel) === asc);
    steps.push({
      coinCost: Number(entry?.coinCost) || 0,
      costItems: normalizeCostMap(entry?.costItems),
    });
  }
  return steps;
}

function extractCharacterTalentSteps(talentMap) {
  if (!talentMap || typeof talentMap !== 'object') return [];
  const upgradeableTalents = Object.values(talentMap).filter(
    (t) => t && t.promote && t.promote['2'] && t.promote['2'].costItems
  );
  // Keep Normal Attack, Elemental Skill, Elemental Burst (first 3 combat talents)
  return upgradeableTalents.slice(0, 3).map((talent) => {
    const steps = [];
    for (let lv = 2; lv <= 10; lv++) {
      const entry = talent.promote[String(lv)];
      steps.push({
        coinCost: Number(entry?.coinCost) || 0,
        costItems: normalizeCostMap(entry?.costItems),
      });
    }
    return steps;
  });
}

async function fetchExpTables() {
  let existing = null;
  if (fs.existsSync(RESOURCE_DATA_FILE)) {
    try {
      existing = JSON.parse(fs.readFileSync(RESOURCE_DATA_FILE, 'utf8'));
    } catch {
      existing = null;
    }
  }

  try {
    console.log('Fetching level EXP tables...');
    const [avatarExpRows, weaponExpRows] = await Promise.all([
      fetchJson(`${ANIME_GAME_DATA_BASE}/AvatarLevelExcelConfigData.json`),
      fetchJson(`${ANIME_GAME_DATA_BASE}/WeaponLevelExcelConfigData.json`),
    ]);

    const characterExpPerLevel = [];
    for (let lv = 1; lv < 90; lv++) {
      const row = avatarExpRows.find((r) => Number(r.level) === lv);
      characterExpPerLevel.push(Number(row?.exp) || 0);
    }

    const weapon4Exp = [];
    const weapon5Exp = [];
    for (let lv = 1; lv < 90; lv++) {
      const row = weaponExpRows.find((r) => Number(r.level) === lv);
      const exps = Array.isArray(row?.requiredExps) ? row.requiredExps : [];
      weapon4Exp.push(Number(exps[3]) || 0);
      weapon5Exp.push(Number(exps[4]) || 0);
    }

    if (
      characterExpPerLevel.length === 89 &&
      characterExpPerLevel.every((n) => n > 0) &&
      weapon4Exp.length === 89 &&
      weapon5Exp.length === 89
    ) {
      return {
        characterExpPerLevel,
        weaponExpPerLevel: { 4: weapon4Exp, 5: weapon5Exp },
      };
    }
  } catch (err) {
    console.warn('Could not fetch EXP tables from GitLab, checking existing file:', err.message);
  }

  if (existing?.characterExpPerLevel?.length === 89 && existing?.weaponExpPerLevel) {
    return {
      characterExpPerLevel: existing.characterExpPerLevel,
      weaponExpPerLevel: existing.weaponExpPerLevel,
    };
  }

  throw new Error('Failed to load EXP progression tables.');
}

async function fetchResourceDatabase(catalogItems, rawMaterials) {
  const { characterExpPerLevel, weaponExpPerLevel } = await fetchExpTables();

  console.log(`Fetching upgrade recipes for ${catalogItems.length} characters and weapons...`);
  const recipes = {};
  const usedMaterialIds = new Set(CORE_RESOURCE_IDS);

  const collectIdsFromSteps = (steps) => {
    for (const step of steps) {
      for (const matId of Object.keys(step.costItems)) {
        usedMaterialIds.add(matId);
      }
    }
  };

  await runPool(catalogItems, 16, async (item) => {
    const numericId = item.id.split(':')[1];
    if (!numericId) return;
    const endpoint = item.kind === 'character' ? 'avatar' : 'weapon';
    try {
      const payload = await fetchJson(`${YATTA_API_BASE}/${endpoint}/${numericId}`, {
        bustCache: true,
      });
      const data = payload?.data;
      if (!data) return;

      const ascension = extractPromoteSteps(data.upgrade?.promote);
      collectIdsFromSteps(ascension);

      if (item.kind === 'character') {
        const talents = extractCharacterTalentSteps(data.talent);
        for (const tSteps of talents) {
          collectIdsFromSteps(tSteps);
        }
        recipes[item.id] = { ascension, talents };
      } else {
        recipes[item.id] = { ascension };
      }
    } catch (err) {
      console.warn(`Failed to fetch ${item.id} (${item.name}):`, err.message);
    }
  });

  const materials = {};
  for (const matId of [...usedMaterialIds].sort()) {
    const raw = rawMaterials[matId];
    if (!raw) continue;
    materials[matId] = {
      id: String(matId),
      name: raw.name || `#${matId}`,
      icon: raw.icon || `UI_ItemIcon_${matId}`,
      rank: Number(raw.rank) || 1,
      type: raw.type || '',
    };
  }

  return {
    characterExpPerLevel,
    weaponExpPerLevel,
    materials,
    items: recipes,
  };
}

async function main() {
  fs.mkdirSync(ICONS_CHARACTER_DIR, { recursive: true });
  fs.mkdirSync(ICONS_WEAPONS_DIR, { recursive: true });
  fs.mkdirSync(ICONS_RESOURCES_DIR, { recursive: true });
  fs.mkdirSync(ICONS_ELEMENTS_DIR, { recursive: true });

  migrateLegacyFlatIcons();

  const { items, rawMaterials } = await fetchUpstreamCatalogAndMaterials();
  console.log(`Found ${items.length} items in catalog.`);

  const resourceData = await fetchResourceDatabase(items, rawMaterials);
  console.log(
    `Collected ${Object.keys(resourceData.items).length} upgrade recipes and ${
      Object.keys(resourceData.materials).length
    } materials.`
  );

  // Prepare download tasks split by subfolder
  const iconTasks = [];
  const seenTaskKeys = new Set();

  const enqueueIcon = (iconName, dir) => {
    if (!iconName) return;
    const key = `${dir}:${iconName}`;
    if (seenTaskKeys.has(key)) return;
    seenTaskKeys.add(key);
    iconTasks.push({ iconName, dir });
  };

  for (const item of items) {
    enqueueIcon(
      item.icon,
      item.kind === 'character' ? ICONS_CHARACTER_DIR : ICONS_WEAPONS_DIR
    );
  }

  for (const mat of Object.values(resourceData.materials)) {
    enqueueIcon(mat.icon, ICONS_RESOURCES_DIR);
  }

  for (const currencyIcon of FALLBACK_CURRENCY_ICONS) {
    enqueueIcon(currencyIcon, ICONS_RESOURCES_DIR);
  }

  for (const elementIcon of ELEMENT_ICONS) {
    enqueueIcon(elementIcon, ICONS_ELEMENTS_DIR);
  }

  console.log(`Checking ${iconTasks.length} icons across Character/Weapons/Resources/Elements...`);
  const downloadResults = await runPool(iconTasks, 14, (task) =>
    downloadIcon(task.iconName, task.dir)
  );
  const newIconsCount = downloadResults.filter(Boolean).length;

  let existingCatalog = null;
  if (fs.existsSync(CATALOG_FILE)) {
    try {
      existingCatalog = JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8'));
    } catch {
      existingCatalog = null;
    }
  }

  const prevCatalogIds = new Set(
    Array.isArray(existingCatalog?.items) ? existingCatalog.items.map((i) => i.id) : []
  );
  const addedItems = items.filter((i) => !prevCatalogIds.has(i.id));
  const catalogChanged =
    !existingCatalog || JSON.stringify(existingCatalog.items) !== JSON.stringify(items);

  if (catalogChanged) {
    fs.writeFileSync(
      CATALOG_FILE,
      JSON.stringify({ updatedAt: Date.now(), items }, null, 2),
      'utf8'
    );
  }

  let existingResource = null;
  if (fs.existsSync(RESOURCE_DATA_FILE)) {
    try {
      existingResource = JSON.parse(fs.readFileSync(RESOURCE_DATA_FILE, 'utf8'));
    } catch {
      existingResource = null;
    }
  }

  const prevResourceCore = existingResource
    ? {
        characterExpPerLevel: existingResource.characterExpPerLevel,
        weaponExpPerLevel: existingResource.weaponExpPerLevel,
        materials: existingResource.materials,
        items: existingResource.items,
      }
    : null;
  const resourcesChanged =
    !prevResourceCore || JSON.stringify(prevResourceCore) !== JSON.stringify(resourceData);

  if (resourcesChanged) {
    fs.writeFileSync(
      RESOURCE_DATA_FILE,
      JSON.stringify({ updatedAt: Date.now(), ...resourceData }),
      'utf8'
    );
  }

  const hasAnyChanges = catalogChanged || resourcesChanged || newIconsCount > 0;
  console.log(
    `Sync complete! Catalog items: ${items.length} (${
      catalogChanged ? `updated, +${addedItems.length} new` : 'unchanged'
    }), recipes: ${Object.keys(resourceData.items).length} (${
      resourcesChanged ? 'updated' : 'unchanged'
    }), newly downloaded icons: ${newIconsCount}`
  );

  if (addedItems.length > 0) {
    console.log(
      `New items: ${addedItems.map((i) => `${i.name} (${i.rank}★ ${i.kind})`).join(', ')}`
    );
  }

  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    const addedNamesText =
      addedItems.length > 0
        ? addedItems
            .slice(0, 20)
            .map((i) => `${i.name} (${i.rank}★)`)
            .join(', ') + (addedItems.length > 20 ? ` и ещё ${addedItems.length - 20}` : '')
        : '—';

    const lines = [
      '## Результат обновления каталога',
      '',
      hasAnyChanges
        ? '✅ **Найдены обновления** — база обновлена.'
        : '⏭️ **Изменений нет** — все данные уже актуальны, пересборка сайта не требуется.',
      '',
      '| Параметр | Значение |',
      '| --- | --- |',
      `| Всего записей в каталоге | ${items.length} |`,
      `| Новых персонажей/оружия | ${addedItems.length} (${addedNamesText}) |`,
      `| Скачано новых иконок | ${newIconsCount} |`,
      `| Файл каталога (wish-catalog.json) | ${catalogChanged ? 'Обновлён' : 'Без изменений'} |`,
      `| Рецепты прокачки (resource-data.json) | ${resourcesChanged ? 'Обновлён' : 'Без изменений'} |`,
      '',
    ];
    fs.appendFileSync(summaryPath, lines.join('\n'), 'utf8');
  }
}

main().catch((err) => {
  console.error('Sync failed:', err);
  process.exit(1);
});
