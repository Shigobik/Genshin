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
      ? 'https://mihoyo.com'
      : 'https://hoyoverse.com';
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
    (url: string) => 'https://corsproxy.io' + encodeURIComponent(url),
    (url: string) => 'https://allorigins.win' + encodeURIComponent(url),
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
