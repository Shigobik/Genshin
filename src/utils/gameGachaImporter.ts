import type {
  BannerId,
  BannersStore,
  CatalogItem,
  DropEvent,
} from '../types/wish';
import { normalizeNameKey } from './wishCalculator';

const BANNER_TO_PRIMARY_GACHA_TYPE: Record<BannerId, string> = {
  character: '301',
  weapon: '302',
  standard: '200',
  chronicled: '500',
  beginner: '100',
};

export function buildPowerShellExportCommand(
  banners?: BannersStore,
  mode: 'append' | 'replace' = 'append'
): string {
  const stopEntries: string[] = [];

  if (mode === 'append' && banners) {
    for (const [bId, gType] of Object.entries(BANNER_TO_PRIMARY_GACHA_TYPE) as [
      BannerId,
      string,
    ][]) {
      const drops = banners[bId]?.drops ?? [];
      if (drops.length === 0) continue;
      const lastDrop = drops[drops.length - 1];
      if (!lastDrop?.id?.startsWith('game_')) continue;
      const rawId = lastDrop.id.slice(5).trim();
      if (/^\d+$/.test(rawId)) {
        stopEntries.push(`'${gType}'='${rawId}'`);
      }
    }
  }

  const stopLiteral = `@{${stopEntries.join(';')}}`;

  return `' ' | Set-Clipboard; Set-ExecutionPolicy Bypass -Scope Process -Force; [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor 3072; iex "&{$((New-Object System.Net.WebClient).DownloadString('https://gist.github.com/MadeBaruna/1d75c1d37d19eca71591ec8a31178235/raw/getlink.ps1'))} global"; $u = ([string](Get-Clipboard -ErrorAction SilentlyContinue)).Trim(); if ($u -match 'getGachaLog.+authkey=') { $wc = New-Object System.Net.WebClient; $wc.Encoding = [System.Text.Encoding]::UTF8; $parts = $u -split '\\?', 2; $kept = @($parts[1] -split '&' | Where-Object { $_ -and $_ -notmatch '^(gacha_type|page|size|end_id)=' }); $base = $parts[0] + '?' + ($kept -join '&'); $names = @{'301'='Событие персонажа';'302'='Событие оружия';'200'='Стандартная';'500'='Молитва хроник';'100'='Молитва новичка'}; $stop = ${stopLiteral}; $banners = @{}; $partial = @{}; $idx = 0; $total = 0; Write-Host "\`n--- Загрузка истории молитв ---\`n" -ForegroundColor Cyan; foreach ($t in '301','302','200','500','100') { $idx++; $label = $names[$t]; $sid = $stop[$t]; $arr = New-Object System.Collections.ArrayList; $end = '0'; $pg = 1; $ok = $true; $hit = $false; while ($true) { Write-Host -NoNewline "\`r[$idx/5] $label - стр. $pg ($($arr.Count) круток)   " -ForegroundColor Cyan; $q = "$base&gacha_type=$t&page=$pg&size=20&end_id=$end"; $j = $null; for ($a = 0; $a -lt 3; $a++) { try { $j = $wc.DownloadString($q) | ConvertFrom-Json } catch { $j = $null }; if ($j -and $j.retcode -eq -110) { Start-Sleep -Milliseconds (1200 * ($a + 1)) } elseif ($j) { break } else { Start-Sleep -Milliseconds 800 } }; if (-not $j -or $j.retcode -ne 0) { $ok = $false; if ($j -and $j.message) { Write-Host "\`r[$idx/5] $label - ошибка: $($j.message)          " -ForegroundColor Yellow } else { Write-Host "\`r[$idx/5] $label - ошибка запроса          " -ForegroundColor Yellow }; break }; if (-not $j.data -or -not $j.data.list) { break }; $list = @($j.data.list); if ($list.Count -eq 0) { break }; foreach ($x in $list) { $xid = [string]$x.id; if ($sid -and $xid -eq $sid) { $hit = $true; break }; [void]$arr.Add(@{ id=$xid; gacha_type=[string]$x.gacha_type; time=[string]$x.time; name=[string]$x.name; item_type=[string]$x.item_type; rank_type=[string]$x.rank_type }) }; if ($hit -or $list.Count -lt 20) { break }; $end = [string]$list[-1].id; $pg++; Start-Sleep -Milliseconds 220 }; $banners[$t] = @($arr.ToArray()); $partial[$t] = $hit; $total += $arr.Count; if ($ok) { $skip = if ($hit) { ' (быстрый пропуск)' } else { '' }; Write-Host "\`r[$idx/5] $label - $($arr.Count) круток$skip [OK]          " -ForegroundColor Green } }; (@{ format='genshin-wish-archive-v1'; mode='${mode}'; banners=$banners; partial=$partial } | ConvertTo-Json -Depth 5 -Compress) | Set-Clipboard; Write-Host "\`nГотово! Скопировано $total круток в буфер обмена." -ForegroundColor Green; Start-Sleep -Milliseconds 900; exit }`;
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
  stoppedEarlyByBanner: Record<BannerId, boolean>;
  totalPulls: number;
  mode?: 'append' | 'replace';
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

  const stoppedEarlyByBanner: Record<BannerId, boolean> = {
    character: false,
    weapon: false,
    standard: false,
    chronicled: false,
    beginner: false,
  };

  // Format 1: genshin-wish-archive-v1 (PowerShell direct export)
  if (obj.format === 'genshin-wish-archive-v1' && obj.banners && typeof obj.banners === 'object') {
    const bannersObj = obj.banners as Record<string, unknown>;
    const partialObj =
      obj.partial && typeof obj.partial === 'object'
        ? (obj.partial as Record<string, unknown>)
        : null;

    let totalPulls = 0;
    for (const [gType, rawList] of Object.entries(bannersObj)) {
      const bId = GACHA_TYPE_TO_BANNER[gType];
      if (!bId) continue;
      if (partialObj && partialObj[gType] === true) {
        stoppedEarlyByBanner[bId] = true;
      }
      const arr = Array.isArray(rawList) ? rawList : rawList ? [rawList] : [];
      for (const entry of arr) {
        const coerced = coerceRawPull(entry, gType);
        if (coerced) {
          pullsByBanner[bId].push(coerced);
          totalPulls += 1;
        }
      }
    }
    const mode: 'append' | 'replace' | undefined =
      obj.mode === 'replace'
        ? 'replace'
        : obj.mode === 'append'
          ? 'append'
          : Object.values(stoppedEarlyByBanner).some(Boolean)
            ? 'append'
            : undefined;
    return { pullsByBanner, stoppedEarlyByBanner, totalPulls, mode };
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
      return { pullsByBanner, stoppedEarlyByBanner, totalPulls };
    }
  }

  return null;
}

function comparePullIds(a: string, b: string): number {
  if (a.length !== b.length) return a.length - b.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

export interface ProcessedBannerImportResult {
  bannerId: BannerId;
  totalPullsCount: number;
  newPullsCount: number;
  parsedDropsCount: number;
  newDrops: DropEvent[];
  finalDrops: DropEvent[];
  finalEmptyPulls: number;
  newCustomItems: CatalogItem[];
  matchedExisting: boolean;
  stoppedEarly?: boolean;
  preservedCount?: number;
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

      const gameTime = pull.time ? pull.time.trim().replace('T', ' ') : undefined;
      const parsedTime = gameTime ? Date.parse(gameTime.replace(' ', 'T')) : NaN;
      parsedDrops.push({
        drop: {
          id: `game_${pull.id}`,
          itemId,
          step: stepCounter,
          ...(gameTime ? { gameTime } : {}),
          createdAt: Number.isFinite(parsedTime) ? parsedTime : Date.now(),
        },
        gamePull: pull,
      });

      stepCounter = 0;
    }
  }

  const trailingEmptyPulls = stepCounter;

  if (mode === 'replace') {
    if (existingDrops.length === 0) {
      const finalDrops = parsedDrops.map((p) => p.drop);
      return {
        bannerId,
        totalPullsCount: sortedPulls.length,
        newPullsCount: sortedPulls.length,
        parsedDropsCount: parsedDrops.length,
        newDrops: finalDrops,
        finalDrops,
        finalEmptyPulls: trailingEmptyPulls,
        newCustomItems,
        matchedExisting: false,
        stoppedEarly: false,
        preservedCount: 0,
      };
    }

    if (sortedPulls.length === 0) {
      return {
        bannerId,
        totalPullsCount: 0,
        newPullsCount: 0,
        parsedDropsCount: 0,
        newDrops: [],
        finalDrops: existingDrops,
        finalEmptyPulls: Math.max(0, existingEmptyPulls),
        newCustomItems: [],
        matchedExisting: false,
        stoppedEarly: false,
        preservedCount: existingDrops.length,
      };
    }

    const getDropTime = (d: DropEvent): string => {
      if (d.gameTime && d.gameTime.trim()) return d.gameTime.trim().replace('T', ' ');
      const n = (d.note || '').trim();
      return /^\d{4}-\d{2}-\d{2}/.test(n) ? n.replace('T', ' ') : '';
    };

    const firstPullId = sortedPulls[0].id;
    const firstPullTime = sortedPulls[0].time ? sortedPulls[0].time.trim().replace('T', ' ') : '';
    const firstPullDate = firstPullTime.slice(0, 10);

    // 1. Locate earliest existing drop inside the 6-month API window by game ID or gameTime
    let cutoffIdx = -1;
    for (let i = 0; i < existingDrops.length; i++) {
      const existing = existingDrops[i];
      if (existing.id.startsWith('game_')) {
        const existingPullId = existing.id.slice(5);
        if (/^\d+$/.test(existingPullId) && comparePullIds(existingPullId, firstPullId) >= 0) {
          cutoffIdx = i;
          break;
        }
      } else {
        const existingTime = getDropTime(existing);
        if (firstPullTime && existingTime) {
          const cmpLen = Math.min(firstPullTime.length, existingTime.length);
          const cmpExisting = existingTime.slice(0, cmpLen);
          const cmpFirst = firstPullTime.slice(0, cmpLen);
          if (cmpLen >= 19 ? cmpExisting >= cmpFirst : existingTime.slice(0, 10) > firstPullDate) {
            cutoffIdx = i;
            break;
          }
        }
      }
    }

    // 2. Fallback: align by drop sequence (e.g. imported from Google Sheets without IDs/dates)
    if (cutoffIdx === -1 && parsedDrops.length > 0) {
      let bestCutoff = -1;
      let bestScore = -1;

      for (let eIdx = 0; eIdx < existingDrops.length; eIdx++) {
        for (let pIdx = 0; pIdx < parsedDrops.length; pIdx++) {
          let matched = 0;
          let stepMatches = 0;
          let dateMatches = 0;

          for (
            let off = 0;
            eIdx + off < existingDrops.length && pIdx + off < parsedDrops.length;
            off++
          ) {
            const ex = existingDrops[eIdx + off];
            const cand = parsedDrops[pIdx + off].drop;
            if (ex.itemId !== cand.itemId) break;
            const exTime = getDropTime(ex);
            const candTime = getDropTime(cand);
            if (exTime && candTime) {
              const cmpLen = Math.min(exTime.length, candTime.length);
              if (exTime.slice(0, cmpLen) !== candTime.slice(0, cmpLen)) break;
              dateMatches += 1;
            }
            if (ex.step === cand.step) {
              stepMatches += 1;
            }
            matched += 1;
          }

          const isMatch =
            (matched >= 2 && stepMatches >= 1) ||
            (matched >= 1 && dateMatches >= 1) ||
            (matched === 1 &&
              (existingDrops.length === 1 || parsedDrops.length === 1) &&
              existingDrops[eIdx].step === parsedDrops[pIdx].drop.step);

          if (isMatch) {
            const score = matched * 100 + stepMatches * 10 + dateMatches * 25;
            if (score > bestScore) {
              bestScore = score;
              bestCutoff = Math.max(0, eIdx - pIdx);
            }
          }
        }
      }

      if (bestCutoff !== -1) {
        cutoffIdx = bestCutoff;
      }
    }

    // 3. No overlap found — existing drops are strictly older than the 6-month window
    if (cutoffIdx === -1) {
      cutoffIdx = existingDrops.length;
    }

    const preservedOldDrops = existingDrops.slice(0, cutoffIdx);
    const replacedWindowOldDrops = existingDrops.slice(cutoffIdx);

    let replacementDrops = parsedDrops.map((p) => p.drop);
    if (replacementDrops.length > 0) {
      if (cutoffIdx === existingDrops.length && existingEmptyPulls > 0) {
        replacementDrops = replacementDrops.map((d, idx) =>
          idx === 0 ? { ...d, step: d.step + existingEmptyPulls } : d
        );
      } else if (replacedWindowOldDrops.length > 0) {
        const firstOld = replacedWindowOldDrops[0];
        const firstNew = replacementDrops[0];
        const oldTime = getDropTime(firstOld);
        const newTime = getDropTime(firstNew);
        const cmpLen = oldTime && newTime ? Math.min(oldTime.length, newTime.length) : 0;
        const sameDrop =
          firstOld.id === firstNew.id ||
          (firstOld.itemId === firstNew.itemId &&
            (!oldTime || !newTime || oldTime.slice(0, cmpLen) === newTime.slice(0, cmpLen)));
        if (sameDrop && firstOld.step > firstNew.step) {
          replacementDrops = [
            { ...firstNew, step: firstOld.step },
            ...replacementDrops.slice(1),
          ];
        }
      }
    }

    const finalDrops = [...preservedOldDrops, ...replacementDrops];
    const finalEmptyPulls =
      replacementDrops.length > 0
        ? trailingEmptyPulls
        : cutoffIdx < existingDrops.length
          ? trailingEmptyPulls
          : Math.max(Math.max(0, existingEmptyPulls), sortedPulls.length);

    return {
      bannerId,
      totalPullsCount: sortedPulls.length,
      newPullsCount: sortedPulls.length,
      parsedDropsCount: parsedDrops.length,
      newDrops: replacementDrops,
      finalDrops,
      finalEmptyPulls,
      newCustomItems,
      matchedExisting: preservedOldDrops.length > 0,
      stoppedEarly: false,
      preservedCount: preservedOldDrops.length,
    };
  }

  if (existingDrops.length === 0) {
    const finalDrops = parsedDrops.map((p) => p.drop);
    return {
      bannerId,
      totalPullsCount: sortedPulls.length,
      newPullsCount: sortedPulls.length,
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
    const newPullsCount = Math.max(
      0,
      sortedPulls.length - Math.max(0, existingEmptyPulls)
    );
    return {
      bannerId,
      totalPullsCount: sortedPulls.length,
      newPullsCount,
      parsedDropsCount: parsedDrops.length,
      newDrops,
      finalDrops: [...existingDrops, ...newDrops],
      finalEmptyPulls:
        parsedDrops.length > 0
          ? trailingEmptyPulls
          : Math.max(Math.max(0, existingEmptyPulls), trailingEmptyPulls),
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

      const getAppendDropTime = (d: DropEvent): string => {
        if (d.gameTime && d.gameTime.trim()) return d.gameTime.trim().replace('T', ' ');
        const n = (d.note || '').trim();
        return /^\d{4}-\d{2}-\d{2}/.test(n) ? n.replace('T', ' ') : '';
      };

      const existingDate = getAppendDropTime(existing);
      const candidateDate = getAppendDropTime(candidate.drop);
      if (existingDate && candidateDate) {
        const cmpLen = Math.min(existingDate.length, candidateDate.length);
        if (existingDate.slice(0, cmpLen) !== candidateDate.slice(0, cmpLen)) break;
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
        ...(lastExisting.gameTime || matchedTailDrop.gameTime
          ? { gameTime: lastExisting.gameTime || matchedTailDrop.gameTime }
          : {}),
      };
    }
    const finalDrops = [...upgradedExistingDrops, ...newDrops];

    const pullsSinceMatchedDrop =
      newParsedDrops.reduce((sum, p) => sum + p.drop.step, 0) + trailingEmptyPulls;
    const newPullsCount = Math.max(
      0,
      pullsSinceMatchedDrop - Math.max(0, existingEmptyPulls)
    );

    return {
      bannerId,
      totalPullsCount: sortedPulls.length,
      newPullsCount,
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
      newPullsCount: sortedPulls.length,
      parsedDropsCount: parsedDrops.length,
      newDrops,
      finalDrops: [...existingDrops, ...newDrops],
      finalEmptyPulls: trailingEmptyPulls,
      newCustomItems,
      matchedExisting: false,
    };
  }

  const newPullsCount = Math.max(
    0,
    sortedPulls.length - Math.max(0, existingEmptyPulls)
  );
  return {
    bannerId,
    totalPullsCount: sortedPulls.length,
    newPullsCount,
    parsedDropsCount: 0,
    newDrops: [],
    finalDrops: existingDrops,
    finalEmptyPulls: Math.max(Math.max(0, existingEmptyPulls), sortedPulls.length),
    newCustomItems: [],
    matchedExisting: false,
  };
}
