import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const REPO = 'sif0918183-design/konoozelm';

/**
 * Trigger for the cron Worker. The site Worker is redeployed by the Cloudflare
 * build pipeline, which drops any handler attached to it, so the schedule lives
 * in `artifacts/konoozelm-cron` and asks this route to dispatch instead. The
 * GitHub token stays in one place: this Worker's secret.
 */
export async function POST(request: Request): Promise<Response> {
  const key = process.env.AUTOMATION_TRIGGER_KEY;
  if (!key || request.headers.get('x-automation-key') !== key) {
    return NextResponse.json({ error: 'not found' }, { status: 404 });
  }

  const token = process.env.GITHUB_DISPATCH_TOKEN;
  if (!token) {
    return NextResponse.json({ error: 'GITHUB_DISPATCH_TOKEN is missing' }, { status: 500 });
  }

  const response = await fetch(`https://api.github.com/repos/${REPO}/dispatches`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
      'user-agent': 'konoozelm-site'
    },
    body: JSON.stringify({ event_type: 'daily-sweep' })
  });

  if (!response.ok) {
    const body = await response.text();
    return NextResponse.json(
      { ok: false, status: response.status, body: body.slice(0, 300) },
      { status: 502 }
    );
  }

  return NextResponse.json({ ok: true, status: response.status });
}
