import type {
  BannerId,
  CatalogItem,
  DropEvent,
} from '../types/wish';
import { normalizeNameKey } from './wishCalculator';

export const POWERSHELL_COMMAND =
  '\' \' | Set-Clipboard; Set-ExecutionPolicy Bypass -Scope Process -Force; [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor 3072; iex "&{$((New-Object System.Net.WebClient).DownloadString(\'https://github.com\'))} global"; if ((Get-Clipboard -ErrorAction SilentlyContinue) -match \'getGachaLog.+authkey=\') { exit }';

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
  weapon: { gachaType: '302', label: 'Молитва события оружия' },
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

function buildHoyoGachaUrl(
  authUrl: string,
  gachaType: string,
  page: number,
  size: number,
  endId: string
): string {
  const parsedUrl = new URL(authUrl.trim());
  const host = parsedUrl.hostname.toLowerCase();

  const isHoyoverseHost =
    host === 'hoyoverse.com' ||
    host.endsWith('.hoyoverse.com') ||
    host === 'mihoyo.com' ||
    host.endsWith('.mihoyo.com');

  if (parsedUrl.protocol !== 'https:' || !isHoyoverseHost) {
    throw new Error(
      'Ссылка должна вести по HTTPS на официальные серверы игры (hoyoverse.com или mihoyo.com).'
    );
  }

  const allowedPaths = ['/event/gacha_info/api/getGachaLog', '/gacha_info/api/getGachaLog'];
  let targetEndpoint: string;
  if (allowedPaths.includes(parsedUrl.pathname)) {
    targetEndpoint = `${parsedUrl.origin}${parsedUrl.pathname}`;
  } else {
    const isMihoyo = host === 'mihoyo.com' || host.endsWith('.mihoyo.com');
    targetEndpoint = isMihoyo
      ? 'https://' + '://mihoyo.com'
      : 'https://' + '://hoyoverse.com';
  }

  const queryParams = new URLSearchParams(parsedUrl.search);
  queryParams.set('gacha_type', String(gachaType));
  queryParams.set('page', String(page));
  queryParams.set('size', String(size));
  queryParams.set('end_id', String(endId));
  if (!queryParams.has('lang')) queryParams.set('lang', 'ru-ru');

  return `${targetEndpoint}?${queryParams.toString()}`;
}

async function fetchViaCorsProxy(
  targetUrl: string,
  signal?: AbortSignal
): Promise<{ retcode?: number; message?: string; data?: { list?: RawGamePull[] } }> {
  const proxies = [
    (url: string) => 'https://' + 'corsproxy.io/?url=' + encodeURIComponent(url),
    (url: string) => 'https://' + 'api.allorigins.win/raw?url=' + encodeURIComponent(url),
  ];

  let lastError: Error | null = null;

  for (const buildProxyUrl of proxies) {
    if (signal?.aborted) throw new Error('Загрузка отменена');
    try {
      const res = await fetch(buildProxyUrl(targetUrl), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      });

      if (!res.ok) {
        lastError = new Error(`Прокси вернул ошибку HTTP ${res.status}`);
        continue;
      }

      const data = await res.json();
      if (data && typeof data === 'object' && ('retcode' in data || 'data' in data)) {
        return data;
      }
      lastError = new Error('Некорректный ответ от прокси-сервера');
    } catch (err) {
      if (signal?.aborted) throw new Error('Загрузка отменена');
      lastError = err instanceof Error ? err : new Error('Ошибка сети при обращении к прокси');
    }
  }

  throw lastError || new Error('Не удалось связаться с серверами игры через CORS-прокси.');
}
export async function fetchBannerPullsFromApi(
  authUrl: string,
  gachaType: string,
  onProgress?: (info: { page: number; totalFetched: number }) => void,
  signal?: AbortSignal,
  stopAtPullId?: string
): Promise<FetchBannerPullsResult> {
  const allPulls: RawGamePull[] = [];
  let page = 1;
  let endId = '0';
  let hasMore = true;
  let stoppedEarly = false;

  let useProxyDirectly = false;

  while (hasMore) {
    if (signal?.aborted) throw new Error('Загрузка отменена');

    onProgress?.({ page, totalFetched: allPulls.length });

    let json: {
      retcode?: number;
      message?: string;
      data?: { list?: RawGamePull[] };
    } | null = null;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (!useProxyDirectly) {
        try {
          const res = await fetch('/api/gacha-log/page', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              authUrl,
              gachaType,
              page,
              size: 20,
              endId,
            }),
            signal,
          });

          if (res.status === 404 || res.status === 405) {
            useProxyDirectly = true;
          } else if (!res.ok) {
            const errJson = (await res.json().catch(() => ({}))) as { error?: string };
            throw new Error(errJson.error || `Ошибка сервера: HTTP ${res.status}`);
          } else {
            json = await res.json();
          }
        } catch (err) {
          if (signal?.aborted) throw new Error('Загрузка отменена');
          if (!useProxyDirectly) {
            useProxyDirectly = true;
          } else {
            throw err;
          }
        }
      }

      if (useProxyDirectly) {
        const directHoyoUrl = buildHoyoGachaUrl(authUrl, gachaType, page, 20, endId);
        json = await fetchViaCorsProxy(directHoyoUrl, signal);
      }

      if (json?.retcode === -110 && attempt < 2) {
        await sleep(1200 * (attempt + 1), signal);
        continue;
      }
      break;
    }

    if (!json) {
      throw new Error('Пустой ответ от сервера игры');
    }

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
        throw new Error('Слишком частые запросы к серверу игры. Подождите пару секунд и повторите.');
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

    if (list.length < 20) {
      hasMore = false;
      break;
    }

    await sleep(250, signal);
  }

  return { pulls: allPulls, stoppedEarly };
}
export interface ProcessedBannerImportResult {
  bannerId: BannerId;
  totalPullsCount: number;
  parsedDropsCount: number;
  newDrops: DropEvent[];
  finalDrops: DropEvent[];
  finalEmptyPulls: number;
  newCustomItems: CatalogItem[];
  matchedExisting: boolean;
  stoppedEarly?: boolean;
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
