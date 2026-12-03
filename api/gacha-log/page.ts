export const config = {
  runtime: 'edge',
};

function getCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin') || '';
  let allowedOrigin = '';

  if (origin) {
    try {
      const parsed = new URL(origin);
      const isHttps = parsed.protocol === 'https:';
      const isLocal =
        parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
      if (isHttps || isLocal) {
        allowedOrigin = origin;
      }
    } catch {
      // Invalid Origin header
    }
  }

  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
  }
  return headers;
}

function jsonResponse(
  body: unknown,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders,
    },
  });
}

export default async function handler(request: Request): Promise<Response> {
  const corsHeaders = getCorsHeaders(request);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  }

  let body: {
    authUrl?: unknown;
    gachaType?: unknown;
    page?: unknown;
    size?: unknown;
    endId?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Некорректное тело запроса' }, 400, corsHeaders);
  }

  const { authUrl, gachaType, page = 1, size = 20, endId = '0' } = body || {};
  if (!authUrl || typeof authUrl !== 'string') {
    return jsonResponse({ error: 'Не указана ссылка' }, 400, corsHeaders);
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(authUrl.trim());
  } catch {
    return jsonResponse({ error: 'Некорректная ссылка на историю' }, 400, corsHeaders);
  }

  const host = parsedUrl.hostname.toLowerCase();
  const isHoyoverseHost =
    host === 'hoyoverse.com' ||
    host.endsWith('.hoyoverse.com') ||
    host === 'mihoyo.com' ||
    host.endsWith('.mihoyo.com');

  if (parsedUrl.protocol !== 'https:' || !isHoyoverseHost) {
    return jsonResponse(
      {
        error:
          'Ссылка должна вести по HTTPS на официальные серверы игры (hoyoverse.com или mihoyo.com)',
      },
      400,
      corsHeaders
    );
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
      return jsonResponse(
        { error: `Сервер игры вернул статус HTTP ${upstreamRes.status}` },
        upstreamRes.status,
        corsHeaders
      );
    }

    const data = await upstreamRes.json();
    return jsonResponse(data, 200, corsHeaders);
  } catch {
    return jsonResponse(
      {
        error:
          'Не удалось связаться с сервером игры. Проверьте интернет или повторите позже.',
      },
      502,
      corsHeaders
    );
  }
}
