import type { CatalogItem } from '../types/wish';

export interface MaterialMeta {
  id: string;
  name: string;
  icon: string;
  rank: number;
  type: string;
}

export interface UpgradeStepCost {
  coinCost: number;
  costItems: Record<string, number>;
}

export interface ResourceRecipe {
  ascension: UpgradeStepCost[];
  talents?: UpgradeStepCost[][];
}

export interface ResourceDataPayload {
  updatedAt: number;
  characterExpPerLevel: number[];
  weaponExpPerLevel: {
    4: number[];
    5: number[];
  };
  materials: Record<string, MaterialMeta>;
  items: Record<string, ResourceRecipe>;
}

export interface CalculatedResourceEntry {
  id: string;
  material: MaterialMeta;
  count: number;
}

const MORA_ID = '202';
const HERO_WIT_ID = '104003';
const MYSTIC_ORE_ID = '104013';
const CROWN_ID = '104319';

let cachedResourceData: ResourceDataPayload | null = null;
let inflightPromise: Promise<ResourceDataPayload | null> | null = null;

async function fetchResourceDataFromUrl(
  url: string
): Promise<ResourceDataPayload | null> {
  try {
    const res = await fetch(url);
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || contentType.includes('text/html')) return null;
    const parsed = (await res.json()) as ResourceDataPayload;
    if (parsed && parsed.items && parsed.materials) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function loadResourceData(
  forceRefresh = false
): Promise<ResourceDataPayload | null> {
  if (!forceRefresh && cachedResourceData) return cachedResourceData;
  if (!forceRefresh && inflightPromise) return inflightPromise;

  const task = (async () => {
    if (forceRefresh) {
      const qs = `?t=${Date.now()}`;
      const [githubRes, localRes] = await Promise.allSettled([
        fetchResourceDataFromUrl(
          `https://raw.githubusercontent.com/Shigobik/Genshin/main/data/resource-data.json${qs}`
        ),
        fetchResourceDataFromUrl(`./data/resource-data.json${qs}`),
      ]);

      const githubData = githubRes.status === 'fulfilled' ? githubRes.value : null;
      const localData = localRes.status === 'fulfilled' ? localRes.value : null;

      if (githubData && localData) {
        const chosen =
          (Number(localData.updatedAt) || 0) > (Number(githubData.updatedAt) || 0)
            ? localData
            : githubData;
        cachedResourceData = chosen;
        return chosen;
      }

      const fallback = githubData ?? localData;
      if (fallback) {
        cachedResourceData = fallback;
        return fallback;
      }
      return cachedResourceData;
    }

    const urls = [
      './data/resource-data.json',
      'https://raw.githubusercontent.com/Shigobik/Genshin/main/data/resource-data.json',
    ];

    for (const url of urls) {
      const parsed = await fetchResourceDataFromUrl(url);
      if (parsed) {
        cachedResourceData = parsed;
        return parsed;
      }
    }

    return null;
  })();

  inflightPromise = task;
  const result = await task;
  if (!result || forceRefresh) {
    inflightPromise = null;
  }
  return result;
}

function getMaterialSortPriority(id: string, meta: MaterialMeta): [number, number, number] {
  const numId = Number(id) || 0;

  if (id === MORA_ID) return [0, 0, numId];
  if (id === HERO_WIT_ID || id === MYSTIC_ORE_ID) return [1, -meta.rank, numId];
  if (id === CROWN_ID) return [9, meta.rank, numId];

  // Elemental gems (104101..104199)
  if (numId >= 104100 && numId < 104200) return [2, meta.rank, numId];
  // Normal Boss drops (113xxx rank 4)
  if (numId >= 113000 && numId < 114000 && meta.rank < 5) return [3, meta.rank, numId];
  // Local Specialties (100xxx / 1012xx)
  if (numId >= 100000 && numId < 104000) return [4, meta.rank, numId];
  // Talent Books (1043xx) and Weapon Domain Materials (1140xx)
  if ((numId >= 104300 && numId < 104400) || (numId >= 114000 && numId < 115000)) {
    return [5, meta.rank, numId];
  }
  // Common / Elite Enemy drops (112xxx)
  if (numId >= 112000 && numId < 113000) return [6, meta.rank, numId];
  // Weekly Boss drops (113xxx rank 5)
  if (numId >= 113000 && numId < 114000) return [7, meta.rank, numId];

  return [8, meta.rank, numId];
}

function compareResources(a: CalculatedResourceEntry, b: CalculatedResourceEntry): number {
  const pa = getMaterialSortPriority(a.id, a.material);
  const pb = getMaterialSortPriority(b.id, b.material);
  if (pa[0] !== pb[0]) return pa[0] - pb[0];
  if (pa[1] !== pb[1]) return pa[1] - pb[1];
  return pa[2] - pb[2];
}

export function formatResourceCount(count: number): string {
  if (count >= 999_500) {
    return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')} млн`;
  }
  if (count >= 100_000) {
    return `${Math.round(count / 1000)} тыс`;
  }
  if (count >= 10_000) {
    return `${(count / 1000).toFixed(1).replace(/\.0$/, '')} тыс`;
  }
  return String(count);
}

export function calculateUpgradeResources({
  item,
  resourceData,
  level,
  ascension,
  normalAttack,
  elementalSkill,
  elementalBurst,
}: {
  item: CatalogItem | null;
  resourceData: ResourceDataPayload | null;
  level: number;
  ascension: number;
  normalAttack: number;
  elementalSkill: number;
  elementalBurst: number;
}): CalculatedResourceEntry[] {
  if (!item || !resourceData) return [];

  const recipe = resourceData.items[item.id];
  if (!recipe) return [];

  const counts = new Map<string, number>();
  const addCount = (id: string, amount: number) => {
    if (amount <= 0) return;
    counts.set(id, (counts.get(id) ?? 0) + amount);
  };

  let totalMora = 0;

  // 1. Level EXP + Leveling Mora
  const clampedLevel = Math.max(1, Math.min(90, Math.round(level)));
  const expTable =
    item.kind === 'character'
      ? resourceData.characterExpPerLevel
      : resourceData.weaponExpPerLevel[item.rank === 5 ? 5 : 4] ?? [];

  let totalExp = 0;
  for (let idx = 0; idx < clampedLevel - 1 && idx < expTable.length; idx++) {
    totalExp += expTable[idx] ?? 0;
  }

  if (totalExp > 0) {
    if (item.kind === 'character') {
      totalMora += Math.round(totalExp / 5);
      addCount(HERO_WIT_ID, Math.ceil(totalExp / 20_000));
    } else {
      totalMora += Math.round(totalExp / 10);
      addCount(MYSTIC_ORE_ID, Math.ceil(totalExp / 10_000));
    }
  }

  // 2. Ascension Costs (0 -> ascension)
  const clampedAsc = Math.max(0, Math.min(6, Math.round(ascension)));
  for (let i = 0; i < clampedAsc && i < recipe.ascension.length; i++) {
    const step = recipe.ascension[i];
    if (!step) continue;
    totalMora += step.coinCost || 0;
    for (const [matId, matCount] of Object.entries(step.costItems ?? {})) {
      addCount(matId, matCount);
    }
  }

  // 3. Character Talent Costs (Normal, Skill, Burst)
  if (item.kind === 'character' && Array.isArray(recipe.talents)) {
    const targetTalents = [normalAttack, elementalSkill, elementalBurst];
    targetTalents.forEach((targetLv, talentIdx) => {
      const steps = recipe.talents?.[talentIdx];
      if (!Array.isArray(steps)) return;
      const clampedTalent = Math.max(1, Math.min(10, Math.round(targetLv)));
      // steps[0] corresponds to level 1 -> 2, steps[8] to 9 -> 10
      for (let i = 0; i < clampedTalent - 1 && i < steps.length; i++) {
        const step = steps[i];
        if (!step) continue;
        totalMora += step.coinCost || 0;
        for (const [matId, matCount] of Object.entries(step.costItems ?? {})) {
          addCount(matId, matCount);
        }
      }
    });
  }

  if (totalMora > 0) {
    addCount(MORA_ID, totalMora);
  }

  const results: CalculatedResourceEntry[] = [];
  for (const [id, count] of counts.entries()) {
    const material = resourceData.materials[id] ?? {
      id,
      name: `#${id}`,
      icon: `UI_ItemIcon_${id}`,
      rank: 1,
      type: '',
    };
    results.push({ id, material, count });
  }

  results.sort(compareResources);
  return results;
}
