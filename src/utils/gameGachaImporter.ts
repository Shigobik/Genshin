import type {
  BannerId,
  CatalogItem,
  DropEvent,
} from '../types/wish';
import { normalizeNameKey } from './wishCalculator';

export const POWERSHELL_COMMAND =
  '\' \' | Set-Clipboard; Set-ExecutionPolicy Bypass -Scope Process -Force; [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor 3072; iex "&{$((New-Object System.Net.WebClient).DownloadString(\'https://gist.github.com/MadeBaruna/1d75c1d37d19eca71591ec8a31178235/raw/getlink.ps1\'))} global"; if ((Get-Clipboard -ErrorAction SilentlyContinue) -match \'getGachaLog.+authkey=\') { exit }';

export const POWERSHELL_DIRECT_EXPORT_COMMAND =
  '\' \' | Set-Clipboard; Set-ExecutionPolicy Bypass -Scope Process -Force; [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor 3072; iex "&{$((New-Object System.Net.WebClient).DownloadString(\'https://gist.github.com/MadeBaruna/1d75c1d37d19eca71591ec8a31178235/raw/getlink.ps1\'))} global"; $u = ([string](Get-Clipboard -ErrorAction SilentlyContinue)).Trim(); if ($u -match \'getGachaLog.+authkey=\') { $wc = New-Object System.Net.WebClient; $wc.Encoding = [System.Text.Encoding]::UTF8; $parts = $u.Split(\'?\', 2); $kept = @($parts[1].Split(\'&\') | Where-Object { $_ -and $_ -notmatch \'^(gacha_type|page|size|end_id)=\' }); $base = $parts[0] + \'?\' + ($kept -join \'&\'); $banners = @{}; foreach ($t in \'301\',\'302\',\'200\',\'500\',\'100\') { Write-Host "Loading banner $t..." -ForegroundColor Cyan; $arr = New-Object System.Collections.ArrayList; $end = \'0\'; $pg = 1; while ($true) { $q = "$base&gacha_type=$t&page=$pg&size=20&end_id=$end"; $j = $null; for ($a = 0; $a -lt 3; $a++) { $j = $wc.DownloadString($q) | ConvertFrom-Json; if ($j.retcode -eq -110) { Start-Sleep -Milliseconds (1200 * ($a + 1)) } else { break } }; if (-not $j -or $j.retcode -ne 0) { if ($j.message) { Write-Host "Banner $t: $($j.message)" -ForegroundColor Yellow }; break }; $list = @($j.data.list); if ($list.Count -eq 0) { break }; foreach ($x in $list) { [void]$arr.Add(@{ id=[string]$x.id; gacha_type=[string]$x.gacha_type; time=[string]$x.time; name=[string]$x.name; item_type=[string]$x.item_type; rank_type=[string]$x.rank_type }) }; if ($list.Count -lt 20) { break }; $end = [string]$list[-1].id; $pg++; Start-Sleep -Milliseconds 220 }; $banners[$t] = @($arr.ToArray()) }; (@{ format=\'genshin-wish-archive-v1\'; banners=$banners } | ConvertTo-Json -Depth 5 -Compress) | Set-Clipboard; Write-Host "Done! Return to the site and click Paste." -ForegroundColor Green; exit }';

export const CLOUDFLARE_WORKER_CODE = `export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    let allowOrigin = '';
    try {
      const u = new URL(origin);
      if (u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))) {
        allowOrigin = origin;
      }
    } catch {}
    const cors = {
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin',
      ...(allowOrigin ? { 'Access-Control-Allow-Origin': allowOrigin } : {}),
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405, headers: cors });

    const { authUrl, gachaType, page = 1, size = 20, endId = '0' } = await request.json().catch(() => ({}));
    if (!authUrl || typeof authUrl !== 'string') return Response.json({ error: 'Не указана ссылка' }, { status: 400, headers: cors });

    let parsed;
    try { parsed = new URL(authUrl.trim()); } catch { return Response.json({ error: 'Некорректная ссылка' }, { status: 400, headers: cors }); }
    const host = parsed.hostname.toLowerCase();
    const okHost = host === 'hoyoverse.com' || host.endsWith('.hoyoverse.com') || host === 'mihoyo.com' || host.endsWith('.mihoyo.com');
    if (parsed.protocol !== 'https:' || !okHost) return Response.json({ error: 'Допускаются только серверы hoyoverse.com / mihoyo.com' }, { status: 400, headers: cors });

    const allowedPaths = ['/event/gacha_info/api/getGachaLog', '/gacha_info/api/getGachaLog'];
    const endpoint = allowedPaths.includes(parsed.pathname)
      ? \`\${parsed.origin}\${parsed.pathname}\`
      : (host.endsWith('mihoyo.com') ? 'https://public-operation-hk4e.mihoyo.com/gacha_info/api/getGachaLog' : 'https://public-operation-hk4e.hoyoverse.com/gacha_info/api/getGachaLog');

    const params = new URLSearchParams(parsed.search);
    if (['100', '200', '301', '302', '400', '500'].includes(String(gachaType))) params.set('gacha_type', String(gachaType));
    params.set('page', String(Math.max(1, Math.min(500, Math.floor(Number(page) || 1)))));
    params.set('size', String(Math.max(1, Math.min(20, Math.floor(Number(size) || 20)))));
    params.set('end_id', /^\\d{1,30}$/.test(String(endId)) ? String(endId) : '0');
    if (!params.has('lang')) params.set('lang', 'ru-ru');

    const res = await fetch(\`\${endpoint}?\${params}\`, { redirect: 'error', headers: { Accept: 'application/json' } });
    const data = await res.json();
    return Response.json(data, { status: res.ok ? 200 : res.status, headers: cors });
  },
};`;

export const PROXY_URL_STORAGE_KEY = 'genshin_wishes_gacha_proxy_url_v1';

export function isLikelyStaticHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host.endsWith('.github.io');
}

export function validateProxyUrl(raw: string): { valid: boolean; normalized: string; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: true, normalized: '' };

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalized: '', error: 'Введите корректный URL (например, https://...workers.dev).' };
  }

  const host = parsed.hostname.toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    return { valid: false, normalized: '', error: 'URL прокси должен начинаться с https://' };
  }

  return { valid: true, normalized: trimmed.replace(/\/+$/, '') };
}

export function getConfiguredProxyUrl(): string {
  try {
    const saved = window.localStorage.getItem(PROXY_URL_STORAGE_KEY);
    if (saved && saved.trim()) {
      const check = validateProxyUrl(saved);
      if (check.valid && check.normalized) return check.normalized;
    }
  } catch {
    // Ignore storage access errors
  }
  const envUrl = import.meta.env.VITE_GACHA_PROXY_URL;
  if (typeof envUrl === 'string' && envUrl.trim()) {
    const check = validateProxyUrl(envUrl);
    if (check.valid && check.normalized) return check.normalized;
  }
  return '';
}

export function setConfiguredProxyUrl(raw: string): { ok: boolean; normalized: string; error?: string } {
  const check = validateProxyUrl(raw);
  if (!check.valid) return { ok: false, normalized: '', error: check.error };
  try {
    if (check.normalized) {
      window.localStorage.setItem(PROXY_URL_STORAGE_KEY, check.normalized);
    } else {
      window.localStorage.removeItem(PROXY_URL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
  return { ok: true, normalized: check.normalized };
}

export class StaticHostProxyError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'StaticHostProxyError';
    this.status = status;
  }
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
  weapon: { gachaType: '302', label: 'Молитва события оружия' },
  standard: { gachaType: '200', label: 'Стандартная молитва' },
  chronicled: { gachaType: '500', label: 'Молитва хроник' },
  beginner: { gachaType: '100', label: 'Молитва новичка' },
};

const GACHA_TYPE_TO_BANNER: Record<string, BannerId> = {
  '301': 'character',
  '400': 'character',
  '302': 'weapon',
  '200': 'standard',
  '500': 'chronicled',
  '100': 'beginner',
};

function coerceRawPull(item: unknown, fallbackGachaType = '301'): RawGamePull | null {
  if (!item || typeof item !== 'object') return null;
  const r = item as Record<string, unknown>;
  const id = String(r.id ?? '').trim();
  const name = String(r.name ?? '').trim();
  const rankType = String(r.rank_type ?? '').trim();
  if (!id || !name || !rankType) return null;
  return {
    uid: String(r.uid ?? ''),
    gacha_type: String(r.gacha_type ?? r.uigf_gacha_type ?? fallbackGachaType),
    item_id: String(r.item_id ?? ''),
    count: String(r.count ?? '1'),
    time: String(r.time ?? ''),
    name,
    lang: String(r.lang ?? 'ru-ru'),
    item_type: String(r.item_type ?? ''),
    rank_type: rankType,
    id,
  };
}

export interface ParsedDirectExportPayload {
  pullsByBanner: Record<BannerId, RawGamePull[]>;
  totalPulls: number;
}

export function parseDirectExportPayload(rawText: string): ParsedDirectExportPayload | null {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith('{')) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;

  const pullsByBanner: Record<BannerId, RawGamePull[]> = {
    character: [],
    weapon: [],
    standard: [],
    chronicled: [],
    beginner: [],
  };

  // Format 1: genshin-wish-archive-v1 (PowerShell direct export)
  if (obj.format === 'genshin-wish-archive-v1' && obj.banners && typeof obj.banners === 'object') {
    const bannersObj = obj.banners as Record<string, unknown>;
    let totalPulls = 0;
    for (const [gType, rawList] of Object.entries(bannersObj)) {
      const bId = GACHA_TYPE_TO_BANNER[gType];
      if (!bId) continue;
      const arr = Array.isArray(rawList) ? rawList : rawList ? [rawList] : [];
      for (const entry of arr) {
        const coerced = coerceRawPull(entry, gType);
        if (coerced) {
          pullsByBanner[bId].push(coerced);
          totalPulls += 1;
        }
      }
    }
    return { pullsByBanner, totalPulls };
  }

  // Format 2: UIGF v2 / v3 (`list` array)
  if (Array.isArray(obj.list)) {
    let totalPulls = 0;
    for (const entry of obj.list) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      const gType = String(rec.uigf_gacha_type ?? rec.gacha_type ?? '');
      const bId = GACHA_TYPE_TO_BANNER[gType];
      if (!bId) continue;
      const coerced = coerceRawPull(rec, gType);
      if (coerced) {
        pullsByBanner[bId].push(coerced);
        totalPulls += 1;
      }
    }
    if (totalPulls > 0) {
      return { pullsByBanner, totalPulls };
    }
  }

  return null;
}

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

export async function fetchBannerPullsFromApi(
  authUrl: string,
  gachaType: string,
  onProgress?: (info: { page: number; totalFetched: number }) => void,
  signal?: AbortSignal,
  stopAtPullId?: string,
  proxyUrlOverride?: string
): Promise<FetchBannerPullsResult> {
  const customProxy = (proxyUrlOverride ?? getConfiguredProxyUrl()).trim();
  const endpoint = customProxy || '/api/gacha-log/page';

  const allPulls: RawGamePull[] = [];
  let page = 1;
  let endId = '0';
  let hasMore = true;
  let stoppedEarly = false;

  while (hasMore) {
    if (signal?.aborted) throw new Error('Загрузка отменена');

    onProgress?.({ page, totalFetched: allPulls.length });

    let json: {
      retcode?: number;
      message?: string;
      data?: { list?: RawGamePull[] };
    } | null = null;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const res = await fetch(endpoint, {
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

      if (!res.ok) {
        if (!customProxy && (res.status === 404 || res.status === 405)) {
          throw new StaticHostProxyError(
            res.status,
            `На статичном сайте (GitHub Pages) встроенный сервер недоступен (HTTP ${res.status}). Используйте режим «Без сервера (GitHub Pages)» в шаге 1 или укажите URL своего прокси (Cloudflare Worker / Vercel).`
          );
        }
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `Ошибка сервера: HTTP ${res.status}`);
      }

      json = (await res.json()) as {
        retcode?: number;
        message?: string;
        data?: { list?: RawGamePull[] };
      };

      if (json.retcode === -110 && attempt < 2) {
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

    await sleep(220, signal);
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
