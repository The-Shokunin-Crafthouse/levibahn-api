import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { handler, __setMint, VOICE_BLOCKED_MESSAGE } from '../api/voice-token.js';
import { VOICE } from '../lib/voice.js';
import { __setStore } from '../lib/store.js';

process.env.XAI_API_KEY = 'test-key-not-real';
delete process.env.VERCEL_ENV;

let ipSeq = 0;
let ip = '';
let minted: number[] = [];

beforeEach(() => {
  __setStore(null);
  ip = `8.8.8.${++ipSeq}`;
  minted = [];
  __setMint(async (seconds) => {
    minted.push(seconds);
    return { value: 'secret-test', expires_at: 1_900_000_000 };
  });
});

function mint(opts: { origin?: string | null; vid?: string; method?: string } = {}) {
  const headers: Record<string, string> = {
    'x-visitor-id': opts.vid ?? 'visitor-voice0001',
    'x-forwarded-for': ip,
  };
  if (opts.origin !== null) headers.origin = opts.origin ?? 'https://levibahn.com';
  return handler(new Request('https://api.test/api/voice-token', { method: opts.method ?? 'POST', headers }));
}

test('a good request returns the secret, the session limit and the voice', async () => {
  const res = await mint();
  assert.equal(res.status, 200);
  const body = (await res.json()) as Record<string, unknown>;
  assert.equal(body.secret, 'secret-test');
  assert.equal(body.maxSeconds, VOICE.maxSeconds);
  assert.equal(typeof body.voice, 'string');
  assert.deepEqual(minted, [VOICE.maxSeconds + VOICE.tokenGraceSeconds]);
});

test('the xAI key never appears in the reply', async () => {
  const res = await mint();
  assert.doesNotMatch(await res.text(), /test-key-not-real/);
});

test('an Origin outside the allowlist is refused and mints nothing', async () => {
  const res = await mint({ origin: 'https://evil.example' });
  assert.equal(res.status, 403);
  assert.equal(minted.length, 0);
});

test('a missing Origin is refused', async () => {
  const res = await mint({ origin: null });
  assert.equal(res.status, 403);
});

test('GET is refused', async () => {
  const res = await mint({ method: 'GET' });
  assert.equal(res.status, 405);
});

test('a malformed visitor id is refused', async () => {
  const res = await mint({ vid: 'x' });
  assert.equal(res.status, 400);
});

test('the per-visitor daily cap stops minting', async () => {
  for (let i = 0; i < VOICE.perVisitorPerDay; i++) {
    ip = `7.7.${ipSeq}.${i}`; // fresh IP each time, so only the visitor cap can bite
    assert.equal((await mint()).status, 200);
  }
  ip = `7.7.${ipSeq}.99`;
  const res = await mint();
  assert.equal(res.status, 429);
  assert.equal(((await res.json()) as { reason: string }).reason, 'visitor');
  assert.equal(minted.length, VOICE.perVisitorPerDay);
});

test('the monthly ceiling stops minting before the money is spent', async () => {
  const perSession = VOICE.maxSeconds + VOICE.tokenGraceSeconds;
  const sessions = Math.floor(VOICE.monthlyCeilingSeconds / perSession);
  let blocked: string | null = null;
  for (let i = 0; i < sessions + 1; i++) {
    ip = `6.${i}.${ipSeq}.1`;
    const res = await mint({ vid: `visitor-ceiling${String(i).padStart(4, '0')}` });
    if (res.status === 429) {
      blocked = ((await res.json()) as { reason: string }).reason;
      break;
    }
  }
  assert.ok(minted.reduce((a, b) => a + b, 0) <= VOICE.monthlyCeilingSeconds);
  assert.ok(blocked === 'ceiling' || blocked === 'site', `expected a ceiling or site stop, got ${blocked}`);
});

test('a failed mint gives the session back', async () => {
  __setMint(async () => {
    throw new Error('upstream down');
  });
  const res = await mint();
  assert.equal(res.status, 502);
  __setMint(async (s) => {
    minted.push(s);
    return { value: 'secret-test', expires_at: 1 };
  });
  for (let i = 0; i < VOICE.perVisitorPerDay; i++) {
    ip = `5.5.${ipSeq}.${i}`;
    assert.equal((await mint()).status, 200);
  }
});

test('every refusal reason has a message', () => {
  for (const r of ['visitor', 'ip', 'site', 'ceiling', 'burst'] as const) assert.ok(VOICE_BLOCKED_MESSAGE[r]);
});
