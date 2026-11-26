/**
 * Daily book automation trigger.
 *
 * GitHub never delivered a `schedule` event for this repository, so the cron
 * lives here. A Worker cannot call its own hostname (the loop-back times out
 * with 522), so the tick does not run the sweep itself: it asks the site's
 * read-only `/api/automation/state` endpoint and, when today's sweep has not
 * finished yet, dispatches the GitHub workflow that owns the sweep logic.
 *
 * This lives in its own Worker because the site Worker is redeployed by the
 * Cloudflare build pipeline, which would drop a handler attached to it.
 */

interface WorkerKV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

interface ExecutionContext {
  waitUntil(promise: Promise<any>): void;
}

interface ScheduledController {
  cron: string;
  scheduledTime: number;
}

interface Env {
  CRON_KV: WorkerKV;
  SITE_URL: string;
  GITHUB_DISPATCH_TOKEN?: string;
  CRON_DEBUG_TOKEN?: string;
}

const REPO = 'sif0918183-design/konoozelm';
const DISPATCH_KEY = 'automation:last-dispatch';
const TICK_KEY = 'automation:last-tick';
const DISPATCH_COOLDOWN_MS = 45 * 60 * 1000;

function log(message: string): void {
  console.log(`[automation-cron] ${message}`);
}

function utcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

async function settings(env: Env): Promise<any | null> {
  const response = await fetch(`${env.SITE_URL}/api/automation/state`, {
    headers: { accept: 'application/json' }
  });
  if (!response.ok) throw new Error(`state read failed: ${response.status}`);
  return response.json();
}

async function dispatchSweep(env: Env): Promise<void> {
  const response = await fetch(`https://api.github.com/repos/${REPO}/dispatches`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'konoozelm-cron',
      'content-type': 'application/json'
    },
    body: JSON.stringify({ event_type: 'daily-sweep' })
  });

  if (!response.ok) throw new Error(`dispatch failed: ${response.status} ${await response.text()}`);
  await env.CRON_KV.put(DISPATCH_KEY, new Date().toISOString());
}

async function tick(env: Env, force = false): Promise<string> {
  if (!env.GITHUB_DISPATCH_TOKEN) return 'GITHUB_DISPATCH_TOKEN is missing';

  const row = await settings(env);
  if (!row) return 'no automation settings row';
  if (!row.enabled) return 'automation is off in the dashboard';

  const handledToday =
    row.lastRunAt &&
    String(row.lastRunAt).slice(0, 10) === utcDay() &&
    (row.lastRunStatus === 'completed' || row.lastRunStatus === 'disabled');
  if (!force && handledToday) return `already handled today at ${row.lastRunAt} (${row.lastRunStatus})`;

  const lastDispatch = await env.CRON_KV.get(DISPATCH_KEY);
  if (lastDispatch && Date.now() - Date.parse(lastDispatch) < DISPATCH_COOLDOWN_MS) {
    return `a sweep was dispatched at ${lastDispatch}; waiting for it to finish`;
  }

  await dispatchSweep(env);
  return 'dispatched daily-sweep';
}

/**
 * `/status` and `/run` exist because a cron trigger gives no visible signal when
 * it is misconfigured; both need CRON_DEBUG_TOKEN.
 */
async function fetchHandler(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const allowed = url.pathname === '/status' || url.pathname === '/run';

  if (!allowed || !env.CRON_DEBUG_TOKEN || url.searchParams.get('token') !== env.CRON_DEBUG_TOKEN) {
    return new Response('not found', { status: 404 });
  }

  if (url.pathname === '/status') {
    const lastTick = (await env.CRON_KV.get(TICK_KEY)) || 'never';
    const lastDispatch = (await env.CRON_KV.get(DISPATCH_KEY)) || 'never';
    const row = await settings(env).catch((error: any) => ({ error: String(error?.message || error) }));
    return new Response(`last tick: ${lastTick}\nlast dispatch: ${lastDispatch}\nsettings: ${JSON.stringify(row)}`, {
      headers: { 'content-type': 'text/plain' }
    });
  }

  const result = await tick(env, url.searchParams.get('force') === '1').catch(
    (error: any) => `tick failed: ${error?.message || error}`
  );
  return new Response(result, { headers: { 'content-type': 'text/plain' } });
}

async function scheduledHandler(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
  ctx.waitUntil(
    env.CRON_KV.put(TICK_KEY, `${new Date().toISOString()} cron=${event.cron}`).catch(() => undefined)
  );
  ctx.waitUntil(
    tick(env)
      .then((result) => log(`${event.cron}: ${result}`))
      .catch((error: any) => log(`tick failed: ${error?.message || error}`))
  );
}

export default { fetch: fetchHandler, scheduled: scheduledHandler };
