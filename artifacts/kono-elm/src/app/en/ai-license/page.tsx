import { Metadata } from 'next';
import StaticPageLayout from '@/components/StaticPageLayout';
import LicensePanel from '@/components/ai-license/LicensePanel';
import { DEFAULT_LICENSE_WALLET } from '@/lib/ai-gate';

export const metadata: Metadata = {
  title: 'AI content licence - Huda Library',
  description:
    'Terms for machine reading of Huda Library: search engines are free, automated crawlers and training bots need a paid licence in USDC on Base.',
  robots: { index: false, follow: false }
};

export default function AiLicensePageEn() {
  return (
    <StaticPageLayout title="AI content licence" lang="en">
      <p className="text-lg text-gray-800">
        Huda Library is open to readers and to search engines. Automated crawlers that collect the text to
        train models or to build answers need a paid licence. A request without one is refused with{' '}
        <code>402 Payment Required</code>.
      </p>

      <h2>Who reads for free</h2>
      <ul>
        <li>
          <strong>Googlebot</strong> and <strong>Bingbot</strong>, with the other known search crawlers: free,
          because they bring real visitors.
        </li>
        <li>Human readers and ordinary browsers: no restriction.</li>
      </ul>

      <h2>Who needs a licence</h2>
      <ul>
        <li>Training and harvesting crawlers such as GPTBot, ClaudeBot, CCBot, Bytespider and PerplexityBot.</li>
        <li>Any automated agent reading the library at scale, for training or for an answer index.</li>
      </ul>

      <h2>How the licence works</h2>
      <ol>
        <li>Pay the price shown below in USDC on Base to the receiving wallet.</li>
        <li>Send the transaction hash to the claim endpoint; the service checks the transfer on chain.</li>
        <li>You receive a signed key to send in the <code>x-ai-license</code> header on every request, or as <code>?ai_key=</code>.</li>
      </ol>

      <p>
        The key is bound to the payment itself: sending the same transaction hash again does not mint a second
        key, and the key expires after the stated period, so a crawler that stops paying stops reading.
      </p>

      <div className="not-prose my-6 rounded-2xl border border-primary-900/10 bg-[#fcfcf8] p-4 text-sm text-gray-800">
        <p className="mb-1">
          <strong>Wallet:</strong> <code dir="ltr">{DEFAULT_LICENSE_WALLET}</code>
        </p>
        <p className="mb-1">
          <strong>Network:</strong> Base (8453) — <strong>Asset:</strong> USDC
        </p>
        <p>
          <strong>Price and period:</strong> as quoted in the card below, set on the worker by{' '}
          <code dir="ltr">AI_LICENSE_PRICE_USD</code> and <code dir="ltr">AI_LICENSE_DAYS</code>.
        </p>
      </div>

      <LicensePanel lang="en" />

      <h2>For automated agents</h2>
      <p>
        Start at <code>GET /api/ai-license/request</code> for the price, wallet and network, then{' '}
        <code>POST /api/ai-license/claim</code> with <code>{'{ "txHash": "0x…" }'}</code> to receive the key.
        Every refusal carries the price and the wallet in the response body, so nothing has to be guessed.
      </p>

      <h2>An honest note</h2>
      <p>
        A gate cannot force anyone to pay: a crawler without a key is refused, and that is all. A crawler that
        claims to be Googlebot is hard to tell apart inside the worker itself, so a list of known crawlers and{' '}
        <code>robots.txt</code> are used together, and full identity checks stay possible in the Cloudflare
        logs.
      </p>
    </StaticPageLayout>
  );
}
