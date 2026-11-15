/**
 * PixelFit Cloudflare Worker (free plan).
 *
 * Only /api/* reaches this code (see `run_worker_first` in wrangler.toml);
 * everything else is served straight from Static Assets. The Worker does no
 * image or PDF processing: it is a thin, SSRF-guarded fetch proxy so that
 * "Load from URL" works for cross-origin files, plus a health check.
 */
import { anyPrivateAddress, validateTargetUrl } from './ssrf';

export interface Env {
  ASSETS: Fetcher;
  FETCH_PROXY_MAX_BYTES?: string;
  FETCH_PROXY_BLOCKLIST?: string;
}

const ALLOWED_CONTENT_TYPES = [/^image\//, /^application\/pdf$/, /^application\/vnd\.openxmlformats-officedocument\./, /^text\/csv$/, /^application\/octet-stream$/];
const FETCH_TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 3;

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });
}

/** Resolve a hostname with Cloudflare DoH and reject private answers (DNS rebinding guard). */
async function resolvesToPrivate(hostname: string): Promise<boolean> {
  const addresses: string[] = [];
  for (const type of ['A', 'AAAA']) {
    try {
      const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=${type}`, {
        headers: { accept: 'application/dns-json' },
        cf: { cacheTtl: 60 },
      } as RequestInit);
      if (!res.ok) continue;
      const data = (await res.json()) as { Answer?: { type: number; data: string }[] };
      for (const a of data.Answer ?? []) {
        if (a.type === 1 || a.type === 28) addresses.push(a.data);
      }
    } catch {
      /* DNS failure: let the fetch itself fail */
    }
  }
  return anyPrivateAddress(addresses);
}

async function handleFetchUrl(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, { allow: 'GET' });
  const target = new URL(request.url).searchParams.get('url') ?? '';
  const blocklist = (env.FETCH_PROXY_BLOCKLIST ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const maxBytes = Number(env.FETCH_PROXY_MAX_BYTES ?? 50 * 1024 * 1024);

  let current = target;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const check = validateTargetUrl(current, blocklist);
    if (!check.ok || !check.url) return json({ error: check.reason ?? 'Blocked URL' }, 400);
    const url = check.url;
    const isIpLiteral = /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname) || url.hostname.startsWith('[');
    if (!isIpLiteral && (await resolvesToPrivate(url.hostname))) return json({ error: 'Host resolves to a private address' }, 400);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    let upstream: Response;
    try {
      upstream = await fetch(url.toString(), {
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'user-agent': 'PixelFit-URL-Proxy/1.0 (+https://pixelfit.pages.dev)', accept: '*/*' },
        cf: { cacheTtl: 0 },
      } as RequestInit);
    } catch (err) {
      clearTimeout(timer);
      return json({ error: err instanceof Error && err.name === 'AbortError' ? 'Upstream timed out' : 'Upstream fetch failed' }, 502);
    }

    if ([301, 302, 303, 307, 308].includes(upstream.status)) {
      clearTimeout(timer);
      const loc = upstream.headers.get('location');
      if (!loc) return json({ error: 'Redirect without location' }, 502);
      current = new URL(loc, url).toString();
      continue;
    }
    if (!upstream.ok) {
      clearTimeout(timer);
      return json({ error: `Upstream returned ${upstream.status}` }, 502);
    }

    const type = (upstream.headers.get('content-type') ?? 'application/octet-stream').split(';')[0]!.trim().toLowerCase();
    if (!ALLOWED_CONTENT_TYPES.some((re) => re.test(type))) {
      clearTimeout(timer);
      return json({ error: `Unsupported content type: ${type}` }, 415);
    }
    const declared = Number(upstream.headers.get('content-length') ?? 0);
    if (declared > maxBytes) {
      clearTimeout(timer);
      return json({ error: 'File is too large' }, 413);
    }

    // Stream through with a hard byte cap.
    let seen = 0;
    const capped = upstream.body!.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, ctrl) {
          seen += chunk.byteLength;
          if (seen > maxBytes) {
            ctrl.error(new Error('File is too large'));
            controller.abort();
            return;
          }
          ctrl.enqueue(chunk);
        },
        flush() {
          clearTimeout(timer);
        },
      }),
    );
    const name = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? 'download').replace(/["\\]/g, '');
    return new Response(capped, {
      status: 200,
      headers: {
        'content-type': type,
        'content-disposition': `attachment; filename="${name}"`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'access-control-allow-origin': new URL(request.url).origin,
        ...(declared ? { 'content-length': String(declared) } : {}),
      },
    });
  }
  return json({ error: 'Too many redirects' }, 502);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/fetch-url') return handleFetchUrl(request, env);
    if (url.pathname === '/api/health') return json({ ok: true, time: new Date().toISOString() });
    if (url.pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404);
    // Not normally reached (assets are served first), kept as a safe fallback.
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
