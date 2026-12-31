import http from 'node:http';
import assert from 'node:assert';
import { classifyVisitor, mintLicense, verifyLicense, aiGate } from '../src/lib/ai-gate';
import { sumTransfersTo, verifyUsdcPayment, USDC_BASE, TRANSFER_TOPIC } from '../src/lib/base-payment';

const WALLET = '0x988d2684ab66206324e35c032558d6d9bd938fbc';

function pad(address: string): string {
  return `0x${address.slice(2).toLowerCase().padStart(64, '0')}`;
}

function transferLog(to: string, units: number, token = USDC_BASE) {
  return {
    address: token,
    topics: [TRANSFER_TOPIC, pad('0x1111111111111111111111111111111111111111'), pad(to)],
    data: `0x${units.toString(16)}`
  };
}

async function testClassify() {
  const cases: [string, string][] = [
    ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'search'],
    ['Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)', 'search'],
    ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.1; +https://openai.com/gptbot)', 'ai'],
    ['Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)', 'ai'],
    ['CCBot/2.0 (https://commoncrawl.org/faq/)', 'ai'],
    ['Mozilla/5.0 (compatible; PerplexityBot/1.0)', 'ai'],
    ['Mozilla/5.0 (compatible; Bytespider; spider-feedback@bytedance.com)', 'ai'],
    ['Mozilla/5.0 (compatible; ChatGPT-User/1.0)', 'user-fetch'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36', 'browser'],
    ['', 'browser']
  ];
  cases.forEach(([ua, expected]) => {
    assert.strictEqual(classifyVisitor(ua), expected, `UA ${ua.slice(0, 40)} should be ${expected}`);
  });
  console.log(`classify: ${cases.length} cases ok`);
}

async function testLicence() {
  const secret = 'test-secret';
  const expires = Date.now() + 86400000;
  const token = await mintLicense(expires, '0xabc', secret);
  assert.ok(await verifyLicense(token, secret), 'a fresh licence verifies');
  assert.ok(!(await verifyLicense(token, 'other-secret')), 'a foreign secret does not verify');
  assert.ok(!(await verifyLicense(token.slice(0, -2) + '00', secret)), 'a tampered signature does not verify');
  assert.ok(!(await verifyLicense(null, secret)), 'no token does not verify');
  assert.ok(!(await verifyLicense(token, undefined)), 'no secret does not verify');

  const expired = await mintLicense(Date.now() - 1000, '0xabc', secret);
  assert.ok(!(await verifyLicense(expired, secret)), 'an expired licence does not verify');

  const again = await mintLicense(expires, '0xABC', secret);
  assert.strictEqual(token, again, 'the same payment mints the same licence');
  console.log('licence: mint, replay, tamper, expiry ok');
}

async function testTransfers() {
  const ok = sumTransfersTo([transferLog(WALLET, 30_000_000)], WALLET);
  assert.strictEqual(ok.units, 30_000_000, 'a matching transfer is counted');
  assert.strictEqual(ok.payer, '0x1111111111111111111111111111111111111111', 'payer read from topics');

  assert.strictEqual(sumTransfersTo([transferLog(WALLET, 1, '0xdeadbeef')], WALLET).units, 0, 'another token is ignored');
  assert.strictEqual(
    sumTransfersTo([transferLog('0x2222222222222222222222222222222222222222', 5)], WALLET).units,
    0,
    'another recipient is ignored'
  );
  assert.strictEqual(
    sumTransfersTo([{ ...transferLog(WALLET, 5), topics: ['0x00', pad(WALLET), pad(WALLET)] }], WALLET).units,
    0,
    'a non-transfer topic is ignored'
  );
  console.log('transfers: 4 fixtures ok');
}

async function testVerifyAgainstFakeRpc() {
  const goodHash = `0x${'ab'.repeat(32)}`;
  const revertedHash = `0x${'cd'.repeat(32)}`;
  const poorHash = `0x${'ef'.repeat(32)}`;
  const nowSeconds = Math.floor(Date.now() / 1000);

  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
    });
    request.on('end', () => {
      const payload = JSON.parse(body) as { method: string; params: string[] };
      const send = (result: unknown) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
      };

      if (payload.method === 'eth_getBlockByNumber') {
        send({ timestamp: `0x${nowSeconds.toString(16)}` });
        return;
      }
      const hash = payload.params[0];
      if (hash === goodHash) {
        send({ status: '0x1', blockNumber: '0x10', logs: [transferLog(WALLET, 30_000_000)] });
        return;
      }
      if (hash === poorHash) {
        send({ status: '0x1', blockNumber: '0x10', logs: [transferLog(WALLET, 1_000_000)] });
        return;
      }
      if (hash === revertedHash) {
        send({ status: '0x0', blockNumber: '0x10', logs: [] });
        return;
      }
      send(null);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const rpcUrl = `http://127.0.0.1:${port}`;

  const base = { to: WALLET, minUnits: 30_000_000, notBeforeMs: Date.now() - 86400000, rpcUrl };

  const good = await verifyUsdcPayment({ ...base, txHash: goodHash });
  assert.ok(good.ok, `a real payment passes: ${good.reason}`);
  assert.strictEqual(good.amountUnits, 30_000_000, 'amount reported');
  assert.ok(good.paidAt && good.paidAt > 0, 'payment time reported');

  const poor = await verifyUsdcPayment({ ...base, txHash: poorHash });
  assert.ok(!poor.ok && /paid 1 USDC/.test(poor.reason || ''), `a short payment is refused: ${poor.reason}`);

  const reverted = await verifyUsdcPayment({ ...base, txHash: revertedHash });
  assert.ok(!reverted.ok && /reverted/.test(reverted.reason || ''), 'a reverted tx is refused');

  const missing = await verifyUsdcPayment({ ...base, txHash: `0x${'99'.repeat(32)}` });
  assert.ok(!missing.ok && /not found/.test(missing.reason || ''), 'an unknown tx is refused');

  const old = await verifyUsdcPayment({ ...base, txHash: goodHash, notBeforeMs: Date.now() + 60000 });
  assert.ok(!old.ok && /older than/.test(old.reason || ''), 'a payment outside the window is refused');

  const badHash = await verifyUsdcPayment({ ...base, txHash: '0x1234' });
  assert.ok(!badHash.ok && /hex string/.test(badHash.reason || ''), 'a malformed hash is refused');

  server.close();
  console.log('verifyUsdcPayment: 6 cases ok');
}

async function testGate() {
  const secret = 'test-secret';
  const url = new URL('https://hudalibrary.com/book/some-book');
  const config = { secret, wallet: WALLET, priceUsd: '30', days: '30' };

  const aiRequest = new Request(url, { headers: { 'user-agent': 'GPTBot/1.1' } });
  const refused = await aiGate(aiRequest, url, config);
  assert.ok(refused, 'GPTBot is refused');
  assert.strictEqual(refused?.status, 402, 'with 402');
  const body = (await refused?.json()) as { payTo?: string; price?: { amount?: number } };
  assert.strictEqual(body.payTo, WALLET, 'the wallet is in the refusal');
  assert.strictEqual(body.price?.amount, 30, 'the price is in the refusal');
  assert.strictEqual(refused?.headers.get('link'), '<https://hudalibrary.com/ai-license>; rel="payment"');

  const google = new Request(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' } });
  assert.strictEqual(await aiGate(google, url, config), null, 'Googlebot passes');

  const bing = new Request(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; bingbot/2.0)' } });
  assert.strictEqual(await aiGate(bing, url, config), null, 'Bingbot passes');

  const browser = new Request(url, { headers: { 'user-agent': 'Mozilla/5.0 Chrome/120' } });
  assert.strictEqual(await aiGate(browser, url, config), null, 'a browser passes');

  const licence = await mintLicense(Date.now() + 86400000, '0xabc', secret);
  const paid = new Request(url, { headers: { 'user-agent': 'GPTBot/1.1', 'x-ai-license': licence } });
  assert.strictEqual(await aiGate(paid, url, config), null, 'a paid crawler passes');

  const paidQuery = new URL(`https://hudalibrary.com/book/some-book?ai_key=${licence}`);
  const paidByQuery = new Request(paidQuery, { headers: { 'user-agent': 'CCBot/2.0' } });
  assert.strictEqual(await aiGate(paidByQuery, paidQuery, config), null, 'the key works as a parameter too');

  const stale = new Request(url, { headers: { 'user-agent': 'GPTBot/1.1', 'x-ai-license': await mintLicense(Date.now() - 1000, '0xabc', secret) } });
  assert.ok(await aiGate(stale, url, config), 'an expired licence is refused again');

  const licencePage = new URL('https://hudalibrary.com/ai-license');
  assert.strictEqual(
    await aiGate(new Request(licencePage, { headers: { 'user-agent': 'GPTBot/1.1' } }), licencePage, config),
    null,
    'the licence page itself stays open'
  );

  const claim = new URL('https://hudalibrary.com/api/ai-license/claim');
  assert.strictEqual(
    await aiGate(new Request(claim, { method: 'POST', headers: { 'user-agent': 'GPTBot/1.1' } }), claim, config),
    null,
    'the claim endpoint stays open'
  );

  const userFetch = new Request(url, { headers: { 'user-agent': 'ChatGPT-User/1.0' } });
  assert.ok(await aiGate(userFetch, url, config), 'a user fetch is refused by default');
  assert.strictEqual(
    await aiGate(userFetch, url, { ...config, allowUserFetch: '1' }),
    null,
    'AI_GATE_ALLOW_USER_FETCH=1 lets it through'
  );

  const noSecret = await aiGate(
    new Request(url, { headers: { 'user-agent': 'GPTBot/1.1', 'x-ai-license': licence } }),
    url,
    { ...config, secret: undefined }
  );
  assert.ok(noSecret, 'without a secret nothing is licensed, and the gate still refuses');
  console.log('gate: 13 cases ok');
}

async function main() {
  await testClassify();
  await testLicence();
  await testTransfers();
  await testVerifyAgainstFakeRpc();
  await testGate();
  console.log('all ai-gate tests passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
