import { NextResponse } from 'next/server';
import { DEFAULT_LICENSE_WALLET, mintLicense } from '@/lib/ai-gate';
import { USDC_DECIMALS, verifyUsdcPayment } from '@/lib/base-payment';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const DAY_MS = 24 * 60 * 60 * 1000;
/** A payment older than this cannot buy a fresh licence, or an old receipt would. */
const PAYMENT_WINDOW_DAYS = 30;

/**
 * Turns a Base transaction into a licence key.
 *
 * The key is signed with AI_LICENSE_SECRET and expires at the payment time plus
 * the licence period, so a crawler that stops paying stops reading. The nonce is
 * derived from the transaction hash, which makes a second claim of the same
 * payment return the same key instead of a second one.
 */
export async function POST(request: Request) {
  const secret = process.env.AI_LICENSE_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: 'not_configured', message: 'AI_LICENSE_SECRET is not set on this deployment.' },
      { status: 503, headers: { 'cache-control': 'no-store' } }
    );
  }

  const body = (await request.json().catch(() => null)) as { txHash?: unknown } | null;
  const txHash = typeof body?.txHash === 'string' ? body.txHash.trim() : '';
  if (!txHash) {
    return NextResponse.json(
      { error: 'bad_request', message: 'POST {"txHash":"0x…"} with the payment transaction.' },
      { status: 400, headers: { 'cache-control': 'no-store' } }
    );
  }

  const wallet = process.env.AI_LICENSE_WALLET || DEFAULT_LICENSE_WALLET;
  const priceUsd = Number(process.env.AI_LICENSE_PRICE_USD || 30);
  const days = Number(process.env.AI_LICENSE_DAYS || 30);
  const amount = Number.isFinite(priceUsd) && priceUsd > 0 ? priceUsd : 30;
  const period = Number.isFinite(days) && days > 0 ? days : 30;

  const verdict = await verifyUsdcPayment({
    txHash,
    to: wallet,
    minUnits: Math.round(amount * 10 ** USDC_DECIMALS),
    notBeforeMs: Date.now() - PAYMENT_WINDOW_DAYS * DAY_MS,
    rpcUrl: process.env.BASE_RPC_URL
  });

  if (!verdict.ok || !verdict.paidAt) {
    return NextResponse.json(
      { error: 'payment_not_found', message: verdict.reason || 'that transaction did not pay this licence' },
      { status: 402, headers: { 'cache-control': 'no-store' } }
    );
  }

  const expiresAt = verdict.paidAt + period * DAY_MS;
  if (expiresAt <= Date.now()) {
    return NextResponse.json(
      { error: 'payment_expired', message: 'that payment is older than the licence period' },
      { status: 402, headers: { 'cache-control': 'no-store' } }
    );
  }

  const license = await mintLicense(expiresAt, txHash, secret);

  return NextResponse.json(
    {
      license,
      header: 'x-ai-license',
      query: 'ai_key',
      expiresAt: new Date(expiresAt).toISOString(),
      days: period,
      payer: verdict.payer,
      paid: (verdict.amountUnits || 0) / 10 ** USDC_DECIMALS,
      note: 'Send the licence on every request: header x-ai-license, or ?ai_key=… on a single URL.'
    },
    { headers: { 'cache-control': 'no-store' } }
  );
}
