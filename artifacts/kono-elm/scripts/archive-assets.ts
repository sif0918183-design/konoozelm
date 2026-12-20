import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const SITE = (process.env.SITE_URL || 'https://hudalibrary.com').replace(/\/$/, '');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const ROOT = path.join(process.cwd(), '.open-next', 'assets', '_next', 'static');

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else files.push(full);
  }
  return files;
}

/**
 * Copies this build's script chunks and stylesheets into R2. A stored page keeps
 * pointing at the chunks of the build that rendered it, and a later deploy drops
 * whatever it no longer ships, so the copy here is what keeps those pages
 * interactive until they are rendered again.
 */
async function main() {
  if (!ADMIN_PASSWORD) {
    console.error('archive-assets: ADMIN_PASSWORD is empty');
    process.exit(1);
  }

  const files = await walk(ROOT).catch(() => [] as string[]);
  if (files.length === 0) {
    console.error(`archive-assets: nothing under ${ROOT}; run the build first`);
    process.exit(1);
  }

  let stored = 0;
  let failed = 0;

  for (const file of files) {
    const relative = path.relative(path.join(process.cwd(), '.open-next', 'assets'), file).split(path.sep).join('/');
    const key = `assets/${relative}`;
    const body = await readFile(file);

    const response = await fetch(`${SITE}/__meta/prerender?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'x-admin-token': ADMIN_PASSWORD, 'content-type': 'application/octet-stream' },
      body
    }).catch(() => null);

    if (response?.ok) stored += 1;
    else {
      failed += 1;
      console.warn(`  failed ${response?.status ?? 'network'} ${key}`);
    }
  }

  console.log(`archive-assets: ${stored} stored, ${failed} failed of ${files.length}`);
  if (failed > 0) process.exit(1);
}

main();
