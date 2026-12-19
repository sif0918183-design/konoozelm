import { MetadataRoute } from 'next';
import { getSiteUrl } from '@/lib/utils';

/**
 * Search engines are welcome; AI crawlers are not.
 *
 * Each of their requests renders a book page, and a render is several Supabase
 * queries whose payload dominates the free plan's egress allowance. They send no
 * visitors, so the allowance is better spent on Google and Bing.
 */
const AI_CRAWLERS = [
  'GPTBot',
  'ChatGPT-User',
  'OAI-SearchBot',
  'ClaudeBot',
  'Claude-Web',
  'anthropic-ai',
  'PerplexityBot',
  'Perplexity-User',
  'CCBot',
  'Bytespider',
  'Amazonbot',
  'Applebot-Extended',
  'meta-externalagent',
  'FacebookBot',
  'cohere-ai',
  'Diffbot',
  'YouBot',
  'ImagesiftBot',
  'Timpibot',
  'Omgilibot'
];

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();

  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/admin/', '/api/', '/reader']
      },
      ...AI_CRAWLERS.map((userAgent) => ({ userAgent, disallow: '/' }))
    ],
    sitemap: `${siteUrl}/sitemap.xml`
  };
}
