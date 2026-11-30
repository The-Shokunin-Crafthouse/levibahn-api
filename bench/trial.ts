// TRIAL (plan §3.7b) bench. Usage:
//   npx tsx bench/trial.ts live     (needs ANTHROPIC_API_KEY injected at runtime; 1 warm-up + 10 runs per arm, interleaved)
//   npx tsx bench/trial.ts replay   (no key: replays the fixture stream with fixed delays; measures each arm's own overhead)
// Writes bench/results-<mode>.json. Medians, never one run (learning #371).

import Anthropic from '@anthropic-ai/sdk';
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import type { Arm } from '../lib/rich/encode.js';
import { richLines, richParams } from '../lib/rich/pipeline.js';

const QUESTION = 'Can Levi design onboarding flows?';
const RUNS = 10;
const mode = process.argv[2] ?? 'replay';

type Ev = { type: string; delta?: { type: string; text?: string }; message?: { usage?: Usage }; usage?: Usage };
type Usage = { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };

const FIXTURE = [
  'Yes. Onboarding is one of the strongest threads in his work. ', 'At Sallie Mae he designed persona-aware ',
  'onboarding for the flagship app, ', "and the activation phase of AT&T's wireless journey. ", 'To talk it through, ⟦text',
  'me|text Levi⟧ or find him on ⟦linkedin|LinkedIn⟧.\n⟦records:native-mobile-app,att⟧',
];

async function* replay(): AsyncGenerator<Ev> {
  await new Promise((r) => setTimeout(r, 400)); // a fixed stand-in for model latency, the same for both arms
  for (const text of FIXTURE) {
    yield { type: 'content_block_delta', delta: { type: 'text_delta', text } };
    await new Promise((r) => setTimeout(r, 15));
  }
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

async function run(arm: Arm, client: Anthropic | null) {
  const usage: Usage = {};
  const t0 = performance.now();
  const source: AsyncIterable<Ev> = client
    ? (async function* () {
        for await (const ev of client.messages.stream(richParams(QUESTION)) as AsyncIterable<Ev>) {
          if (ev.type === 'message_start') Object.assign(usage, ev.message?.usage);
          if (ev.type === 'message_delta') Object.assign(usage, ev.usage);
          yield ev;
        }
      })()
    : replay();
  let ttfw = -1;
  let bytes = 0;
  for await (const line of richLines(source, arm, { unlocked: false, remaining: 5 })) {
    if (ttfw < 0 && line.startsWith('{"t":"text"')) ttfw = performance.now() - t0;
    bytes += Buffer.byteLength(line);
  }
  const tokens =
    (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.output_tokens ?? 0);
  return { arm, ttfw, bytes, usage, tokens };
}

/** Pure encoder cost: the whole fixture through each arm, no waits, 2,000 times. */
async function microbench(arm: Arm) {
  const N = 2000;
  const t0 = performance.now();
  for (let i = 0; i < N; i++) {
    const src = (async function* () {
      for (const text of FIXTURE) yield { type: 'content_block_delta', delta: { type: 'text_delta', text } };
    })();
    for await (const _ of richLines(src, arm, { unlocked: false, remaining: 5 }));
  }
  return ((performance.now() - t0) / N) * 1000; // microseconds per answer
}

if (mode === 'live' && !process.env.ANTHROPIC_API_KEY) {
  console.error('BLOCKED: ANTHROPIC_API_KEY is not in this process. Inject it at runtime; never write it to a file.');
  process.exit(2);
}
const client = mode === 'live' ? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }) : null;

await run('P', client); // warm-up: fills the prompt cache and the connection
await run('A', client);
const rows: Awaited<ReturnType<typeof run>>[] = [];
for (let i = 0; i < RUNS; i++) for (const arm of (i % 2 ? ['A', 'P'] : ['P', 'A']) as Arm[]) rows.push(await run(arm, client));

const summary = Object.fromEntries(
  (['P', 'A'] as Arm[]).map((arm) => {
    const r = rows.filter((x) => x.arm === arm);
    return [arm, {
      ttfwMedianMs: +median(r.map((x) => x.ttfw)).toFixed(1),
      ttfwRunsMs: r.map((x) => +x.ttfw.toFixed(1)),
      tokensMedian: median(r.map((x) => x.tokens)),
      tokensRuns: r.map((x) => x.tokens),
      wireBytes: median(r.map((x) => x.bytes)),
      encoderMicrosPerAnswer: 0,
    }];
  }),
);
for (const arm of ['P', 'A'] as Arm[]) summary[arm].encoderMicrosPerAnswer = +(await microbench(arm)).toFixed(1);
const out = { mode, date: new Date().toISOString(), runsPerArm: RUNS, model: richParams(QUESTION).model, summary };
writeFileSync(new URL(`./results-${mode}.json`, import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out, null, 2));
