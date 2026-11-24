/**
 * hreflang alternates: a language must never point at a page that does not exist.
 *
 * Run with: pnpm --filter kono-elm test:seo
 */

import { languageAlternates } from '../src/lib/alternates';

let checks = 0;
let failures = 0;

function check(label: string, actual: unknown, expected: unknown) {
  checks++;
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    failures++;
    console.error(`✗ ${label}\n   expected ${JSON.stringify(expected)}\n   got      ${JSON.stringify(actual)}`);
  } else {
    console.log(`✓ ${label}`);
  }
}

const siteUrl = 'https://hudalibrary.com';

check(
  'an Arabic book with an English edition lists both',
  languageAlternates({
    siteUrl,
    lang: 'ar',
    paths: { ar: '/book/الشفا--h86pu8', en: '/en/book/ash-shifa-ioikwe' }
  }),
  {
    ar: `${siteUrl}/book/الشفا--h86pu8`,
    en: `${siteUrl}/en/book/ash-shifa-ioikwe`,
    'x-default': `${siteUrl}/book/الشفا--h86pu8`
  }
);

check(
  'an Arabic-only book publishes no English alternate',
  languageAlternates({ siteUrl, lang: 'ar', paths: { ar: '/book/الشفا--h86pu8' } }),
  { ar: `${siteUrl}/book/الشفا--h86pu8`, 'x-default': `${siteUrl}/book/الشفا--h86pu8` }
);

check(
  'an English-only book publishes no Arabic alternate',
  languageAlternates({ siteUrl, lang: 'en', paths: { en: '/en/book/daily-azkar-duas-mby27z' } }),
  {
    en: `${siteUrl}/en/book/daily-azkar-duas-mby27z`,
    'x-default': `${siteUrl}/en/book/daily-azkar-duas-mby27z`
  }
);

check(
  'a section page points only at itself',
  languageAlternates({ siteUrl, lang: 'ar', paths: { ar: '/كتب-الصيدلة' } }),
  { ar: `${siteUrl}/كتب-الصيدلة`, 'x-default': `${siteUrl}/كتب-الصيدلة` }
);

check(
  'x-default follows the edition of the page it is on',
  Object.keys(
    languageAlternates({ siteUrl, lang: 'en', paths: { ar: '/book/a--h86pu8', en: '/en/book/b-ioikwe' } })
  ),
  ['ar', 'en', 'x-default']
);
check(
  'x-default is the English URL on an English page',
  languageAlternates({ siteUrl, lang: 'en', paths: { ar: '/book/a--h86pu8', en: '/en/book/b-ioikwe' } })['x-default'],
  `${siteUrl}/en/book/b-ioikwe`
);

check('no editions means no alternates', languageAlternates({ siteUrl, lang: 'ar', paths: {} }), {});

check(
  'an empty path is ignored rather than published as the site root',
  languageAlternates({ siteUrl, lang: 'ar', paths: { ar: '/book/a--h86pu8', en: '' } }),
  { ar: `${siteUrl}/book/a--h86pu8`, 'x-default': `${siteUrl}/book/a--h86pu8` }
);

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures > 0) process.exit(1);
