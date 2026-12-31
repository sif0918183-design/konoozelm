/**
 * Reads a Base transaction and answers one question: did this hash move at
 * least `minUnits` USDC to `to`?
 *
 * Only `eth_getTransactionReceipt` and `eth_getBlockByNumber` are used, against
 * a public RPC, so nothing here needs an API key or a database. The ERC-20
 * `Transfer` log is the receipt of record: a plain ETH transfer to the same
 * address is not a payment, because the price is quoted in USDC.
 */

export const USDC_BASE = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
export const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
export const DEFAULT_RPC_URL = 'https://mainnet.base.org';
export const USDC_DECIMALS = 6;

export interface PaymentVerdict {
  ok: boolean;
  reason?: string;
  payer?: string;
  amountUnits?: number;
  paidAt?: number;
}

interface RpcLog {
  address?: string;
  topics?: string[];
  data?: string;
}

interface RpcReceipt {
  status?: string;
  blockNumber?: string;
  logs?: RpcLog[];
  from?: string;
}

async function rpc<T>(url: string, method: string, params: unknown[]): Promise<T | null> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  });
  if (!response.ok) throw new Error(`rpc ${method} failed: ${response.status}`);
  const body = (await response.json()) as { result?: T | null; error?: { message?: string } };
  if (body.error) throw new Error(`rpc ${method}: ${body.error.message || 'error'}`);
  // A null result is an answer: the node has no such transaction yet.
  return body.result ?? null;
}

function topicToAddress(topic: string): string {
  return `0x${topic.slice(-40)}`.toLowerCase();
}

/**
 * Sums every USDC transfer to `to` in the receipt. Exported for the tests, which
 * feed it log fixtures instead of a chain.
 */
export function sumTransfersTo(logs: RpcLog[] | undefined, to: string): { units: number; payer: string } {
  const target = to.toLowerCase();
  let units = 0;
  let payer = '';

  (logs || []).forEach((log) => {
    if ((log.address || '').toLowerCase() !== USDC_BASE) return;
    const topics = log.topics || [];
    if (topics.length !== 3 || (topics[0] || '').toLowerCase() !== TRANSFER_TOPIC) return;
    if (topicToAddress(topics[2]) !== target) return;
    const value = Number.parseInt((log.data || '0x0').replace(/^0x/, '') || '0', 16);
    if (!Number.isFinite(value) || value <= 0) return;
    units += value;
    payer = topicToAddress(topics[1]);
  });

  return { units, payer };
}

export async function verifyUsdcPayment(options: {
  txHash: string;
  to: string;
  minUnits: number;
  notBeforeMs: number;
  rpcUrl?: string;
}): Promise<PaymentVerdict> {
  const { txHash, to, minUnits, notBeforeMs } = options;
  const rpcUrl = options.rpcUrl || DEFAULT_RPC_URL;

  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
    return { ok: false, reason: 'tx hash is not a 32-byte hex string' };
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(to)) {
    return { ok: false, reason: 'the receiving wallet is not configured' };
  }

  let receipt: RpcReceipt | null;
  try {
    receipt = await rpc<RpcReceipt>(rpcUrl, 'eth_getTransactionReceipt', [txHash]);
  } catch (error) {
    return { ok: false, reason: `rpc error: ${(error as Error).message}` };
  }

  if (!receipt) return { ok: false, reason: 'transaction not found yet; wait for a confirmation and retry' };
  if (receipt.status !== '0x1') return { ok: false, reason: 'transaction reverted' };

  const { units, payer } = sumTransfersTo(receipt.logs, to);
  if (units < minUnits) {
    return { ok: false, reason: `paid ${units / 10 ** USDC_DECIMALS} USDC, the licence costs ${minUnits / 10 ** USDC_DECIMALS}` };
  }

  let block: { timestamp?: string } | null;
  try {
    block = await rpc<{ timestamp?: string }>(rpcUrl, 'eth_getBlockByNumber', [receipt.blockNumber, false]);
  } catch (error) {
    return { ok: false, reason: `rpc error: ${(error as Error).message}` };
  }

  const paidAt = Number.parseInt(block?.timestamp || '0x0', 16) * 1000;
  if (!Number.isFinite(paidAt) || paidAt <= 0) return { ok: false, reason: 'block timestamp unavailable' };
  if (paidAt < notBeforeMs) {
    return { ok: false, reason: 'that payment is older than the licence window' };
  }

  return { ok: true, payer, amountUnits: units, paidAt };
}
