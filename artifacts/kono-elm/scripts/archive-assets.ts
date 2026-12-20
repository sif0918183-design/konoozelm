import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const SITE = (process.env.SITE_URL || 'https://hudalibrary.com').replace(/\/$/, '');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
// The prerender job runs `next build`, which leaves the chunks in .next/static;
// a worker build copies them to .open-next/assets first. Either location holds
// the same content-addressed files.
const SOURCES = [
  { dir: path.join(process.cwd(), '.open-next', 'assets'), prefix: '' },
  { dir: path.join(process.cwd(), '.next', 'static'), prefix: '_next/static/' }
];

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

  const files: Array<{ file: string; key: string }> = [];
  for (const source of SOURCES) {
    const found = await walk(source.dir).catch(() => [] as string[]);
    for (const file of found) {
      const relative = path.relative(source.dir, file).split(path.sep).join('/');
      files.push({ file, key: `assets/${source.prefix}${relative}` });
    }
  }

  if (files.length === 0) {
    console.warn('archive-assets: no build output found, nothing to archive');
    return;
  }

  let stored = 0;
  let failed = 0;

  for (const { file, key } of files) {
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
