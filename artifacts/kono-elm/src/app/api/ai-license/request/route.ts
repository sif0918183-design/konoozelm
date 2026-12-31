import { NextResponse } from 'next/server';
import { BASE_CHAIN_ID, DEFAULT_LICENSE_WALLET, USDC_BASE, REQUEST_PATH } from '@/lib/ai-gate';
import { USDC_DECIMALS } from '@/lib/base-payment';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * What a licence costs and where to send it. Stateless on purpose: the claim
 * route verifies the payment on chain, so there is nothing to keep here and
 * nothing an agent has to hold on to.
 */
function quote() {
  const wallet = process.env.AI_LICENSE_WALLET || DEFAULT_LICENSE_WALLET;
  const priceUsd = Number(process.env.AI_LICENSE_PRICE_USD || 30);
  const days = Number(process.env.AI_LICENSE_DAYS || 30);
  const amount = Number.isFinite(priceUsd) && priceUsd > 0 ? priceUsd : 30;
  const period = Number.isFinite(days) && days > 0 ? days : 30;

  return {
    wallet,
    chain: 'base',
    chainId: BASE_CHAIN_ID,
    asset: { symbol: 'USDC', address: USDC_BASE, decimals: USDC_DECIMALS },
    amount,
    amountUnits: Math.round(amount * 10 ** USDC_DECIMALS),
    days: period,
    claim: '/api/ai-license/claim',
    license: '/ai-license',
    steps: [
      `Send ${amount} USDC on Base (chain ${BASE_CHAIN_ID}) to ${wallet}.`,
      'POST {"txHash":"0x…"} to /api/ai-license/claim.',
      'Send the returned licence in an x-ai-license header, or as ?ai_key=…, on every request.'
    ]
  };
}

export async function GET() {
  return NextResponse.json(quote(), { headers: { 'cache-control': 'no-store' } });
}

export async function POST() {
  return NextResponse.json(quote(), {
    headers: { 'cache-control': 'no-store', 'x-license-request': REQUEST_PATH }
  });
}
