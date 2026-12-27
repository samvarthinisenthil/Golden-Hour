import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { createApp } from '../server.ts';

const sample = 'Synthetic test: transferred ₹500 via UPI to test-only@upi. Reference TXNTEST1234, PIN 1234. Unique marker DEMO_PRIVATE_TEXT_123.';

async function withApi(
  env: NodeJS.ProcessEnv,
  run: (url: string, calls: string[], created: () => number) => Promise<void>,
  response: string | Error = JSON.stringify({
    scamCategory: 'UPI_FRAUD', urgencyLevel: 'LOW', moneyLost: false,
    urgencyReasons: ['Synthetic model suggestion'], scamSignals: ['Synthetic signal']
  })
) {
  const calls: string[] = [];
  let factoryCalls = 0;
  const app = createApp(env, () => {
    factoryCalls++;
    return async prompt => {
      calls.push(prompt);
      if (response instanceof Error) throw response;
      return response;
    };
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  try { await run(`http://127.0.0.1:${address.port}`, calls, () => factoryCalls); }
  finally { await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve())); }
}

async function analyze(url: string, body: Record<string, unknown>) {
  const r = await fetch(url + '/api/analyze', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  return { status: r.status, cache: r.headers.get('cache-control'), data: await r.json() };
}
const enabled = { GEMINI_API_KEY: 'fake-unit-test-key', GOLDENHOUR_ENABLE_EXTERNAL_AI: 'true' };

test('configured key alone never initializes or calls provider', async () => {
  await withApi({ GEMINI_API_KEY: 'fake-unit-test-key' }, async (url, calls, created) => {
    const health = await (await fetch(url + '/health')).json();
    assert.equal(health.externalAiAvailable, false);
    for (const useExternalAI of [undefined, true]) {
      const { status, data, cache } = await analyze(url, { input: sample, useExternalAI });
      assert.equal(status, 200);
      assert.equal(cache, 'no-store');
      assert.equal(data.incident.urgencyLevel, 'CRITICAL');
      assert.deepEqual(data.processing, { externalAiAttempted: false, externalAiUsed: false, screenshotOcr: false });
      assert.match(data.incident.agentTrace[3].toolUsed, /Deterministic/);
    }
    assert.equal(created(), 0);
    assert.equal(calls.length, 0);
  });
});

test('server enabled still requires literal true per request', async () => {
  await withApi(enabled, async (url, calls, created) => {
    assert.equal((await (await fetch(url + '/health')).json()).externalAiAvailable, true);
    assert.equal(created(), 1);
    for (const useExternalAI of [undefined, false, 'true', 1, { consent: true }]) {
      const { status, data } = await analyze(url, { input: sample, useExternalAI });
      assert.equal(status, 200);
      assert.equal(data.processing.externalAiAttempted, false);
    }
    assert.equal(calls.length, 0);
  });
});

test('server flag without a key cannot enable external processing', async () => {
  await withApi({ GOLDENHOUR_ENABLE_EXTERNAL_AI: 'true' }, async (url, calls, created) => {
    const { data } = await analyze(url, { input: sample, useExternalAI: true });
    assert.equal(data.processing.externalAiAttempted, false);
    assert.equal(created(), 0);
    assert.equal(calls.length, 0);
  });
});

test('screenshot-only reports are rejected without fabricated OCR', async () => {
  await withApi(enabled, async (url, calls) => {
    const { status, data } = await analyze(url, { inputType: 'screenshot', input: ' ', imageBase64: 'data:image/png;base64,DEMO', useExternalAI: true });
    assert.equal(status, 422);
    assert.match(data.error, /OCR is unavailable/);
    assert.equal(calls.length, 0);
  });
});

test('image bytes are rejected even with text and explicit consent', async () => {
  await withApi(enabled, async (url, calls) => {
    for (const useExternalAI of [undefined, true]) {
      const { status, data } = await analyze(url, { input: sample, imageBase64: 'data:image/png;base64,DEMO', useExternalAI });
      assert.equal(status, 400);
      assert.match(data.error, /Image uploads are not supported/);
    }
    assert.equal(calls.length, 0);
  });
});

test('manually transcribed screenshot text works locally and trace is truthful', async () => {
  await withApi(enabled, async (url, calls) => {
    const { status, data } = await analyze(url, { input: sample, inputType: 'screenshot' });
    assert.equal(status, 200);
    assert.match(data.incident.agentTrace[0].message, /no image OCR was performed/);
    assert.equal(data.incident.entities.amount, '₹500');
    assert.equal(calls.length, 0);
  });
});

test('explicit consent shares only derived fields, never original text or identifiers', async () => {
  await withApi(enabled, async (url, calls) => {
    const { status, data } = await analyze(url, { input: sample, useExternalAI: true });
    assert.equal(status, 200);
    assert.equal(calls.length, 1);
    for (const secret of ['DEMO_PRIVATE_TEXT_123', 'test-only@upi', 'TXNTEST1234', '₹500', 'PIN 1234']) {
      assert(!calls[0].includes(secret), secret);
    }
    assert.match(calls[0], /"financialLossDetected":true/);
    assert.match(calls[0], /"paymentIds":1/);
    assert.deepEqual(data.processing, { externalAiAttempted: true, externalAiUsed: true, screenshotOcr: false });
    assert.equal(data.incident.urgencyLevel, 'CRITICAL');
    assert.equal(data.incident.moneyLost, true);
    assert.match(data.incident.agentTrace[3].toolUsed, /Gemini/);
    assert.match(data.incident.agentTrace[3].message, /Unverified model suggestion/);
    assert(!data.incident.scamSignals.includes('Synthetic signal'));
    await analyze(url, { input: sample });
    assert.equal(calls.length, 1, 'consent must not persist');
  });
});

test('provider failure is reported truthfully and keeps local analysis', async () => {
  await withApi(enabled, async (url, calls) => {
    const { status, data } = await analyze(url, { input: sample, useExternalAI: true });
    assert.equal(status, 200);
    assert.equal(calls.length, 1);
    assert.deepEqual(data.processing, { externalAiAttempted: true, externalAiUsed: false, screenshotOcr: false });
    assert.equal(data.incident.urgencyLevel, 'CRITICAL');
    assert.match(data.incident.agentTrace[3].message, /local rules used/);
  }, new Error('synthetic provider failure'));
});

test('malformed model output falls back to deterministic results', async () => {
  await withApi(enabled, async (url, calls) => {
    const { status, data } = await analyze(url, { input: sample, useExternalAI: true });
    assert.equal(status, 200);
    assert.equal(calls.length, 1);
    assert.equal(data.processing.externalAiUsed, false);
    assert.equal(data.incident.urgencyLevel, 'CRITICAL');
  }, '{"scamCategory":"unrecognized","urgencyLevel":"unknown"}');
});

test('external suggestion cannot invent a loss or change deterministic urgency', async () => {
  await withApi(enabled, async (url, calls) => {
    const input = 'Synthetic training example: suspicious message asked for remote screen access through AnyDesk.';
    const local = await analyze(url, { input });
    const external = await analyze(url, { input, useExternalAI: true });
    assert.equal(external.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(external.data.processing.externalAiUsed, true);
    for (const field of ['urgencyLevel', 'moneyLost', 'scamCategory', 'scamSignals', 'urgencyReasons']) {
      assert.deepEqual(external.data.incident[field], local.data.incident[field]);
    }
  }, '{"scamCategory":"DIGITAL_ARREST","urgencyLevel":"CRITICAL","moneyLost":true}');
});
