import type { BannerId, CatalogItem, DropEvent } from '../types/wish';
import { normalizeNameKey } from './wishCalculator';

// Список публичных CORS-прокси (можно переключать в настройках)
const CORS_PROXIES = [
  'https://corsproxy.io/?',
  'https://allorigins.win/raw?url=',
] as const;

// Какой прокси использовать сейчас — можно вынести в настройки пользователя
let currentProxyIndex = 0;

function getCorsProxyUrl(targetUrl: string): string {
  const proxy = CORS_PROXIES[currentProxyIndex];
  return proxy.startsWith('https://corsproxy.io')
    ? `${proxy}${encodeURIComponent(targetUrl)}`
    : `${proxy}${encodeURIComponent(targetUrl)}`;
}

export interface RawGamePull {
  uid: string;
  gacha_type: string;
  item_id: string;
  count: string;
  time: string;
  name: string;
  lang: string;
  item_type: string;
  rank_type: string;
  id: string;
}

export const GACHA_BANNER_CONFIG: Record<
  BannerId,
  { gachaType: string; label: string }
> = {
  character: { gachaType: '301', label: 'Молитва события персонажа' },
  weapon: { gachaType: '302', label: 'label: Молитва события оружия' },
  standard: { gachaType: '200', label: 'Стандартная молитва' },
  chronicled: { gachaType: '500', label: 'Молитва хроник' },
  beginner: { gachaType: '100', label: 'Молитва новичка' },
};

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Загрузка отменена'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Загрузка отменена'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function comparePullIds(a: string, b: string): number {
  if (a.length !== b.length) return a.length - b.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

export interface FetchBannerPullsResult {
  pulls: RawGamePull[];
  stoppedEarly: boolean;
}

/**
 * Загружает историю молитв напрямую из HoYoverse через CORS-прокси.
 * Работает в браузере на GitHub Pages без вашего сервера.
 */
export async function fetchBannerPullsFromApi(
  authUrl: string,
  gachaType: string,
  onProgress?: (info: { page: number; totalFetched: number }) => void,
  signal?: AbortSignal,
  stopAtPullId?: string
): Promise<FetchBannerPullsResult> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(authUrl.trim());
  } catch {
    throw new Error('Некорректная ссылка на историю молитв');
  }

  const host = parsedUrl.hostname.toLowerCase();
  const isHoyoverseHost =
    host === 'hoyoverse.com' ||
    host.endsWith('.hoyoverse.com') ||
    host === 'mihoyo.com' ||
    host.endsWith('.mihoyo.com');

  if (parsedUrl.protocol !== 'https:' || !isHoyoverseHost) {
    throw new Error(
      'Ссылка должна вести по HTTPS на официальные серверы игры (hoyoverse.com или mihoyo.com)'
    );
  }

  // Допустимые пути эндпоинта истории молитв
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
  const safePage = Math.max(1, Math.min(500, Math.floor(Number(gachaType ? 1 : 1))));
  const safeSize = 20;
  let endId = '0';

  const allPulls: RawGamePull[] = [];
  let page = 1;
  let hasMore = true;
  let stoppedEarly = false;

  while (hasMore) {
    if (signal?.aborted) throw new Error('Загрузка отменена');

    onProgress?.({ page, totalFetched: allPulls.length });

    const queryParams = new URLSearchParams(parsedUrl.search);
    if (gachaType && allowedGachaTypes.has(String(gachaType))) {
      queryParams.set('gacha_type', String(gachaType));
    }
    queryParams.set('page', String(page));
    queryParams.set('size', String(safeSize));
    queryParams.set('end_id', endId);
    if (!queryParams.has('lang')) queryParams.set('lang', 'ru-ru');

    const fullUrl = `${targetEndpoint}?${queryParams.toString()}`;
    const proxiedUrl = getCorsProxyUrl(fullUrl);

    let json: any = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(proxiedUrl, {
        method: 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
        signal,
      });

      if (!res.ok) {
        // Если прокси вернул ошибку, попробуем следующий прокси
        if (attempt === 2) {
          throw new Error(
            `Не удалось получить данные через прокси (HTTP ${res.status}). Попробуйте позже или смените прокси в настройках.`
          );
        }
        currentProxyIndex = (currentProxyIndex + 1) % CORS_PROXIES.length;
        continue;
      }

      json = await res.json();
      break;
    }

    if (!json) throw new Error('Пустой ответ от сервера игры');

    if (json.retcode !== 0 && json.retcode !== undefined) {
      if (json.retcode === -100) {
        throw new Error(
          'Ссылка недействительна или устарела. Откройте Историю молитв в игре и скопируйте ссылку заново.'
        );
      }
      if (json.retcode === -101) {
        throw new Error(
          'Срок действия ссылки истек (24 часа). Откройте Историю молитв в игре и скопируйте ссылку заново.'
        );
      }
      if (json.retcode === -110) {
        await sleep(1200 * (attempt + 1), signal);
        continue;
      }
      throw new Error(json.message || `Ошибка сервера игры (код ${json.retcode})`);
    }

    const list = json.data?.list || [];
    if (list.length === 0) {
      hasMore = false;
      break;
    }

    if (stopAtPullId) {
      let reachedKnown = false;
      for (const item of list) {
        const cmp = comparePullIds(item.id, stopAtPullId);
        if (cmp > 0) {
          allPulls.push(item);
        } else {
          reachedKnown = true;
          break;
        }
      }
      if (reachedKnown) {
        stoppedEarly = true;
        hasMore = false;
        break;
      }
    } else {
      allPulls.push(...list);
    }

    endId = list[list.length - 1].id;
    page += 1;

    if (list.length < safeSize) {
      hasMore = false;
      break;
    }

    await sleep(220, signal);
  }

  return { pulls: allPulls, stoppedEarly };
}

export function processGameBannerDrops(
  bannerId: BannerId,
  rawPulls: RawGamePull[],
  catalogMap: Map<string, CatalogItem>,
  existingDrops: DropEvent[],
  existingEmptyPulls: number,
  mode: 'append' | 'replace',
  stoppedEarly = false
): ProcessedBannerImportResult {
  // Sort pulls chronologically: oldest first using 19-digit snowflake id
  const sortedPulls = [...rawPulls].sort((a, b) => comparePullIds(a.id, b.id));

  const parsedDrops: Array<{
    drop: DropEvent;
    gamePull: RawGamePull;
  }> = [];

  const newCustomItems: CatalogItem[] = [];
  const knownCustomIds = new Set<string>();

  let stepCounter = 0;
  for (const pull of sortedPulls) {
    stepCounter += 1;
    const rank = Number(pull.rank_type) || 3;
    if (rank >= 4) {
      const q = normalizeNameKey(pull.name);
      let catalogItem: CatalogItem | undefined;
      for (const item of catalogMap.values()) {
        if (
          normalizeNameKey(item.name) === q ||
          (item.aliases && item.aliases.some((a) => normalizeNameKey(a) === q))
        ) {
          catalogItem = item;
          break;
        }
      }

      let itemId: string;
      if (catalogItem) {
        itemId = catalogItem.id;
      } else {
        itemId = `custom:${pull.name}`;
        if (!knownCustomIds.has(itemId) && !catalogMap.has(itemId)) {
          knownCustomIds.add(itemId);
          newCustomItems.push({
            id: itemId,
            name: pull.name,
            kind:
              pull.item_type === 'Оружие' || pull.item_type === 'weapon'
                ? 'weapon'
                : 'character',
            rank: rank === 5 ? 5 : 4,
            isCustom: true,
          });
        }
      }

      const parsedTime = pull.time ? Date.parse(pull.time.replace(' ', 'T')) : NaN;
      parsedDrops.push({
        drop: {
          id: `game_${pull.id}`,
          itemId,
          step: stepCounter,
          note: pull.time ? pull.time.slice(0, 10) : undefined,
          createdAt: Number.isFinite(parsedTime) ? parsedTime : Date.now(),
        },
        gamePull: pull,
      });

      stepCounter = 0;
    }
  }

  const trailingEmptyPulls = stepCounter;

  if (mode === 'replace' || existingDrops.length === 0) {
    const finalDrops = parsedDrops.map((p) => p.drop);
    return {
      bannerId,
      totalPullsCount: sortedPulls.length,
      parsedDropsCount: parsedDrops.length,
      newDrops: finalDrops,
      finalDrops,
      finalEmptyPulls: trailingEmptyPulls,
      newCustomItems,
      matchedExisting: false,
      stoppedEarly: false,
    };
  }

  if (stoppedEarly) {
    const newDrops = parsedDrops.map((p) => p.drop);
    return {
      bannerId,
      totalPullsCount: sortedPulls.length,
      parsedDropsCount: parsedDrops.length,
      newDrops,
      finalDrops: [...existingDrops, ...newDrops],
      finalEmptyPulls: trailingEmptyPulls,
      newCustomItems,
      matchedExisting: true,
      stoppedEarly: true,
    };
  }

  // Append mode: find best alignment between the tail of existingDrops and parsedDrops
  let bestMatchIdx = -1;
  let bestScore = -1;

  const tailCheckCount = Math.min(8, existingDrops.length);
  const startExistingIdx = existingDrops.length - 1;

  for (let pIdx = parsedDrops.length - 1; pIdx >= 0; pIdx--) {
    let matchedCount = 0;
    let dateConfirmed = false;
    let stepMatches = 0;

    for (let offset = 0; offset < tailCheckCount; offset++) {
      const eIdx = startExistingIdx - offset;
      const cIdx = pIdx - offset;
      if (eIdx < 0 || cIdx < 0) break;

      const existing = existingDrops[eIdx];
      const candidate = parsedDrops[cIdx];

      if (existing.itemId !== candidate.drop.itemId) break;

      const existingDate = (existing.note || '').trim();
      const candidateDate = (candidate.drop.note || '').trim();
      if (existingDate && candidateDate) {
        if (existingDate !== candidateDate) break;
        dateConfirmed = true;
      }

      if (existing.step === candidate.drop.step) {
        stepMatches += 1;
      }
      matchedCount += 1;
    }

    const isStrongMatch =
      (dateConfirmed && matchedCount >= 1) ||
      (matchedCount >= 2 && (stepMatches >= 1 || existingDrops.length >= 2)) ||
      (matchedCount === 1 &&
        (existingDrops.length === 1 || pIdx === 0) &&
        existingDrops[existingDrops.length - 1].step === parsedDrops[pIdx].drop.step);

    if (isStrongMatch) {
      const score = matchedCount * 100 + stepMatches * 10 + (dateConfirmed ? 25 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestMatchIdx = pIdx;
      }
    }
  }

  if (bestMatchIdx !== -1) {
    const newParsedDrops = parsedDrops.slice(bestMatchIdx + 1);
    const newDrops = newParsedDrops.map((p) => p.drop);
    const upgradedExistingDrops = [...existingDrops];
    const lastExistingIdx = upgradedExistingDrops.length - 1;
    const lastExisting = upgradedExistingDrops[lastExistingIdx];
    const matchedTailDrop = parsedDrops[bestMatchIdx].drop;
    if (lastExisting && !lastExisting.id.startsWith('game_')) {
      upgradedExistingDrops[lastExistingIdx] = {
        ...lastExisting,
        id: matchedTailDrop.id,
        note: lastExisting.note || matchedTailDrop.note,
      };
    }
    const finalDrops = [...upgradedExistingDrops, ...newDrops];

    return {
      bannerId,
      totalPullsCount: sortedPulls.length,
      parsedDropsCount: parsedDrops.length,
      newDrops,
      finalDrops,
      finalEmptyPulls: trailingEmptyPulls,
      newCustomItems,
      matchedExisting: true,
    };
  }

  // No overlapping drop found (e.g. user's last recorded drop is older than 6 months)
  if (parsedDrops.length > 0) {
    const newDrops = parsedDrops.map((p, idx) =>
      idx === 0
        ? { ...p.drop, step: p.drop.step + Math.max(0, existingEmptyPulls) }
        : p.drop
    );
    return {
      bannerId,
      totalPullsCount: sortedPulls.length,
      parsedDropsCount: parsedDrops.length,
      newDrops,
      finalDrops: [...existingDrops, ...newDrops],
      finalEmptyPulls: trailingEmptyPulls,
      newCustomItems,
      matchedExisting: false,
    };
  }

  return {
    bannerId,
    totalPullsCount: sortedPulls.length,
    parsedDropsCount: 0,
    newDrops: [],
    finalDrops: existingDrops,
    finalEmptyPulls: Math.max(Math.max(0, existingEmptyPulls), sortedPulls.length),
    newCustomItems: [],
    matchedExisting: false,
  };
}
