/**
 * The AI-crawler gate.
 *
 * Search engines are welcome; the models pay. `worker.ts` runs this before it
 * serves anything, so an AI crawler cannot reach the renderer, the stored pages
 * in R2 or an image route without a licence — `robots.ts` is the request, this
 * is the enforcement.
 *
 * A licence is `v1.<expiresAtMs>.<nonce>.<hmacSha256Hex>`, signed with
 * `AI_LICENSE_SECRET` and carried by the crawler in an `x-ai-license` header or
 * an `?ai_key=` parameter. `/api/ai-license/claim` mints one per USDC payment on
 * Base. Verification is Web Crypto only and reads no storage, so a licensed
 * request costs the same ten milliseconds as an unlicensed one.
 */

export const DEFAULT_LICENSE_WALLET = '0x988d2684ab66206324e35c032558d6d9bd938fbc';
export const BASE_CHAIN_ID = 8453;
export const USDC_BASE = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
export const LICENSE_PATH = '/ai-license';
export const CLAIM_PATH = '/api/ai-license/claim';
export const REQUEST_PATH = '/api/ai-license/request';

export type VisitorKind = 'search' | 'ai' | 'user-fetch' | 'browser';

/** Allowed: the two engines whose visitors pay for the bandwidth. */
const SEARCH_BOT =
  /googlebot|google-inspectiontool|adsbot-google|mediapartners-google|storebot-google|googleother|bingbot|bingpreview|msnbot|yandexbot|duckduckbot|baiduspider|applebot/i;

/** A person asked an assistant to open this page: one fetch, not a crawl. */
const USER_FETCH_BOT = /chatgpt-user|perplexity-user|claude-web|mistralai-user|phind/i;

/** Training and answer-engine crawlers: they index the whole library. */
const AI_CRAWLER =
  /gptbot|oai-searchbot|claudebot|anthropic-ai|ccbot|perplexitybot|bytespider|amazonbot|meta-externalagent|meta-externalfetcher|facebookbot|cohere-ai|diffbot|youbot|imagesiftbot|timpibot|omgilibot|img2dataset|friendlycrawler|mistralai|google-cloudvertexbot|azureai|ai2bot|kagibot|pangubot|webzio|kangaroo\s?bot/i;

export function classifyVisitor(userAgent: string | null | undefined): VisitorKind {
  const ua = (userAgent || '').trim();
  if (!ua) return 'browser';
  if (SEARCH_BOT.test(ua)) return 'search';
  if (USER_FETCH_BOT.test(ua)) return 'user-fetch';
  if (AI_CRAWLER.test(ua)) return 'ai';
  return 'browser';
}

export interface GateConfig {
  secret?: string;
  priceUsd?: string;
  days?: string;
  wallet?: string;
  allowUserFetch?: string;
}

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(value: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

async function hmacHex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(payload)));
}

function equalHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) {
    diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return diff === 0;
}

/**
 * The nonce comes from the payment hash, so the same transaction always mints
 * the same licence: a replayed claim cannot multiply one payment into two keys,
 * and no storage is needed to remember which payments were used.
 */
export async function mintLicense(expiresAt: number, paymentSeed: string, secret: string): Promise<string> {
  const nonce = (await sha256Hex(paymentSeed.trim().toLowerCase())).slice(0, 32);
  const payload = `v1.${Math.floor(expiresAt)}.${nonce}`;
  return `${payload}.${await hmacHex(secret, payload)}`;
}

export async function verifyLicense(token: string | null | undefined, secret: string | undefined): Promise<boolean> {
  if (!token || !secret) return false;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return false;
  if (!/^[0-9a-f]{32}$/.test(parts[2]) || !/^[0-9a-f]{64}$/.test(parts[3])) return false;
  const expiresAt = Number(parts[1]);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return false;
  return equalHex(await hmacHex(secret, `v1.${parts[1]}.${parts[2]}`), parts[3]);
}

const EXEMPT_PATHS = [
  '/robots.txt',
  '/sitemap.xml',
  LICENSE_PATH,
  '/api/ai-license/',
  '/__cron/',
  '/__meta/',
  '/book-meta/'
];

function isExempt(pathname: string): boolean {
  return EXEMPT_PATHS.some((path) => pathname === path || pathname.startsWith(path));
}

function paymentRequired(url: URL, config: GateConfig, kind: VisitorKind): Response {
  const wallet = config.wallet || DEFAULT_LICENSE_WALLET;
  const price = Number(config.priceUsd || 30);
  const days = Number(config.days || 30);
  const origin = `${url.protocol}//${url.host}`;

  return new Response(
    JSON.stringify(
      {
        error: 'payment_required',
        message:
          'AI crawlers and training bots need a paid licence to read hudalibrary.com. Google and Bing are exempt.',
        license: `${origin}${LICENSE_PATH}`,
        request: `${origin}${REQUEST_PATH}`,
        claim: `${origin}${CLAIM_PATH}`,
        price: { amount: price, currency: 'USDC', chain: 'base', chainId: BASE_CHAIN_ID, asset: USDC_BASE },
        payTo: wallet,
        period: `${days} days`,
        header: 'x-ai-license',
        detector: kind
      },
      null,
      2
    ),
    {
      status: 402,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'x-robots-tag': 'noindex, nofollow',
        link: `<${origin}${LICENSE_PATH}>; rel="payment"`,
        vary: 'user-agent'
      }
    }
  );
}

/**
 * Returns the refusal to send, or null to let the request through. Called from
 * the Worker before any route, asset or stored page is touched.
 */
export async function aiGate(request: Request, url: URL, config: GateConfig): Promise<Response | null> {
  const kind = classifyVisitor(request.headers.get('user-agent'));
  if (kind === 'browser' || kind === 'search') return null;
  if (kind === 'user-fetch' && config.allowUserFetch === '1') return null;
  if (isExempt(url.pathname)) return null;

  const token = request.headers.get('x-ai-license') || url.searchParams.get('ai_key');
  if (await verifyLicense(token, config.secret)) return null;

  return paymentRequired(url, config, kind);
}
