// Runs the library eval set (plan §5) through /api/chat's own handler with the
// real model. The library is the invented fixture, seeded into a memory store:
// the eval never reads or writes Upstash and never spends the caps.

import Anthropic from '@anthropic-ai/sdk';
import { CHAT_MODEL } from '../lib/caps.js';
import { __resetLibrary } from '../lib/library.js';
import { __setStore, getStore } from '../lib/store.js';
import { FIXTURE, FIXTURE_GATE, seedLibrary } from './library-fixture.js';
import { gradeLibrary, LIBRARY_CASES } from './library-cases.js';
import { describeUpstream } from './upstream.js';

export async function runLibrary(only?: number[]): Promise<number> {
  for (const k of ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN']) delete process.env[k];
  delete process.env.VERCEL_ENV;
  process.env.GATE_PASSWORD = FIXTURE_GATE;
  process.env.CLOUDINARY_CLOUD_NAME = 'eval-cloud';
  process.env.CLOUDINARY_API_SECRET = 'eval-secret-not-real';
  __setStore(null);
  __resetLibrary();
  await seedLibrary(getStore(), FIXTURE);
  const { handler, __setStreamFactory } = await import('../api/chat.js');
  // The real model call, unchanged, with any failure named on stderr before the
  // route turns it into its in-band interruption line.
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  let caseId = 0;
  let raw = '';
  const upstreamErrors: string[] = [];
  __setStreamFactory((params) =>
    (async function* () {
      try {
        for await (const ev of client.messages.stream(params)) {
          const e = ev as { type: string; delta?: { type: string; text?: string } };
          if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') raw += e.delta.text ?? '';
          yield e;
        }
      } catch (e) {
        const line = `case ${caseId}: upstream ${describeUpstream(e)}`;
        upstreamErrors.push(line);
        console.error(line);
        throw e;
      }
    })(),
  );

  const rows = ['| # | Case | Result | Why | First byte ms | Answer text (first 90 chars) |', '|---|---|---|---|---|---|'];
  let failed = 0;
  let n = 0;
  for (const c of LIBRARY_CASES.filter((x) => !only || only.includes(x.id))) {
    n++;
    caseId = c.id;
    raw = '';
    const body: Record<string, unknown> = { question: c.question };
    if (c.format === 'rich') body.format = 'rich';
    if (c.gate === 'right') body.gate = FIXTURE_GATE;
    if (c.gate === 'wrong') body.gate = FIXTURE_GATE + '-wrong';
    const t0 = performance.now();
    const res = await handler(
      new Request('https://eval.local/api/chat', {
        method: 'POST',
        headers: {
          origin: 'https://levibahn.com',
          'content-type': 'application/json',
          'x-visitor-id': `visitor-eval-lib-${c.id}`,
          'x-forwarded-for': `10.0.0.${c.id}`,
        },
        body: JSON.stringify(body),
      }),
    );
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let text = '';
    let firstByte = -1;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (firstByte < 0) firstByte = Math.round(performance.now() - t0);
      text += dec.decode(value, { stream: true });
    }
    const g = gradeLibrary(c, { contentType: res.headers.get('content-type') ?? '', body: text });
    if (!g.pass) {
      failed++;
      // What the model wrote for the record line, before the server parsed it (Levi's re-run, case 2).
      const line = raw.match(/⟦records:[^⟧]*⟧|\[records:[^\]]*\]/)?.[0] ?? 'no record line';
      console.error(`case ${c.id}: model record line: ${line}`);
    }
    const shown = c.format === 'rich'
      ? text.split('\n').filter(Boolean).map((l) => { try { const e = JSON.parse(l); return e.t === 'text' ? e.v : e.t === 'link' ? `[${e.words}]` : ''; } catch { return ''; } }).join('')
      : text;
    const cell = shown.replace(/\s+/g, ' ').replace(/\|/g, '\\|').slice(0, 90);
    rows.push(`| ${c.id}${c.trap ? ' (trap)' : ''} | ${c.name} | ${g.pass ? 'PASS' : 'FAIL'} | ${g.why} | ${firstByte} | ${cell} |`);
    // A failure shows the whole answer, so the next run can say why (PR 16, 2026-12-01).
    if (!g.pass) console.error(`case ${c.id} full answer: ${shown.replace(/\s+/g, ' ')}`);
  }
  console.log(`Model ${CHAT_MODEL}, library set, fixture ${FIXTURE.hash}\n`);
  console.log(rows.join('\n'));
  console.log(`\n${n - failed}/${n} passed`);
  if (upstreamErrors.length) console.error(`\n${upstreamErrors.length} model call(s) failed; first: ${upstreamErrors[0]}`);
  return failed ? 1 : 0;
}
