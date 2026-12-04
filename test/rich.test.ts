// /api/chat with the library (plan §3.6, §3.7, §3.7c): the gate check, format "rich",
// the no-format path for voice, and the free re-answer.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { handler, __setStreamFactory, type StreamParams } from '../api/chat.js';
import { __resetLibrary } from '../lib/library.js';
import { keys } from '../lib/limits.js';
import { __setStore, getStore } from '../lib/store.js';
import { FIXTURE, FIXTURE_GATE, FIXTURE_HIDDEN_NAME, seedLibrary } from '../eval/library-fixture.js';

process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
process.env.GATE_PASSWORD = FIXTURE_GATE;
process.env.CLOUDINARY_CLOUD_NAME = 'demo-cloud';
process.env.CLOUDINARY_API_SECRET = 'not-a-real-secret';
delete process.env.VERCEL_ENV;

// The onboarding answer the model writes: link markers, then the ranked record line.
const ONBOARDING = [
  'Yes. Onboarding runs through his work. At Sallie Mae he designed onboarding for a native app, ',
  'and at AT&T the activation phase of the wireless journey. To talk it through, ⟦text',
  'me|text Levi⟧ or find him on ⟦linkedin|LinkedIn⟧.\n⟦records:native-mobile-app,att-onboarding⟧',
];

let lastParams: StreamParams | null = null;
let script: string[] = ONBOARDING;
let ipSeq = 0;
let ip = '';

beforeEach(async () => {
  __setStore(null);
  __resetLibrary();
  await seedLibrary(getStore(), FIXTURE);
  lastParams = null;
  script = ONBOARDING;
  ip = `8.8.8.${++ipSeq}`;
  __setStreamFactory((p) => {
    lastParams = p;
    const parts = script;
    return (async function* () {
      for (const text of parts) yield { type: 'content_block_delta', delta: { type: 'text_delta', text } };
    })();
  });
});

const VID = 'visitor-rich0001';
function ask(body: Record<string, unknown>, vid = VID) {
  return handler(
    new Request('https://api.test/api/chat', {
      method: 'POST',
      headers: { origin: 'https://levibahn.com', 'content-type': 'application/json', 'x-visitor-id': vid, 'x-forwarded-for': ip },
      body: JSON.stringify(body),
    }),
  );
}
type Ev = { t: string; v?: unknown; key?: string; words?: string; href?: string; remaining?: number };
async function events(res: Response): Promise<Ev[]> {
  const body = await res.text();
  assert.ok(body.endsWith('\n'));
  return body.trimEnd().split('\n').map((l) => JSON.parse(l) as Ev);
}
const systemText = () => (lastParams?.system as Array<{ text: string }>).map((b) => b.text).join('\n');
const spent = (vid = VID) => getStore().get(keys(vid, ip).visitor);
const Q = 'Can Levi design onboarding flows?';

// ---- the no-format path (voice, old clients) ----

test('no format: text/plain, link words in place, no markers, no record line', async () => {
  const res = await ask({ question: Q });
  assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8');
  const body = await res.text();
  assert.ok(!body.includes('⟦') && !body.includes('⟧'));
  assert.ok(!body.includes('records'));
  // Evaluator F-03, Step 10 N-06: each route names itself in words that stand alone.
  assert.ok(body.includes('To talk it through, text Levi from levibahn.com or find him on LinkedIn (as Levi Bahn).'));
  assert.ok(body.endsWith('(as Levi Bahn).'), 'the line break before the record line is gone');
});

test('format other than "rich" is the plain path', async () => {
  const res = await ask({ question: Q, format: 'html' });
  assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8');
});

// ---- format "rich" ----

test('rich: NDJSON events: text, link, cards after the text, end with remaining', async () => {
  const res = await ask({ question: Q, format: 'rich' });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/x-ndjson; charset=utf-8');
  assert.equal(res.headers.get('x-chat-remaining'), '5');
  const ev = await events(res);
  assert.deepEqual(ev.map((e) => e.t).filter((t) => t !== 'text'), ['link', 'link', 'cards', 'end']);
  assert.deepEqual(ev[ev.length - 1], { t: 'end', remaining: 5 });
  const text = ev.filter((e) => e.t === 'text').map((e) => e.v).join('');
  assert.ok(!text.includes('⟦') && !text.includes('records'));
  const link = ev.find((e) => e.t === 'link')!;
  assert.deepEqual([link.key, link.words], ['textme', 'text Levi']);
});

test('rich, locked: the gated record is a locked card, ranked first; no signed media; no hidden name', async () => {
  const ev = await events(await ask({ question: Q, format: 'rich' }));
  const cards = ev.find((e) => e.t === 'cards')!.v as Array<{ kind: string; id: string }>;
  assert.deepEqual(cards.map((c) => [c.kind, c.id]), [['locked', 'native-mobile-app'], ['project', 'att-onboarding']]);
  const all = JSON.stringify(ev);
  assert.ok(!all.includes('/authenticated/'));
  assert.ok(!all.includes(FIXTURE_HIDDEN_NAME));
});

test('rich, right gate: full card with signed media, and the gated block is in the prompt, last', async () => {
  const ev = await events(await ask({ question: Q, format: 'rich', gate: FIXTURE_GATE }));
  const cards = ev.find((e) => e.t === 'cards')!.v as Array<{ kind: string; thumb?: { src: string } }>;
  assert.equal(cards[0].kind, 'project');
  assert.match(cards[0].thumb!.src, /\/image\/authenticated\/s--/);
  const sys = lastParams!.system as Array<{ text: string; cache_control?: unknown }>;
  assert.ok(sys[sys.length - 1].text.includes(FIXTURE_HIDDEN_NAME), 'gated block last');
  assert.ok(sys[sys.length - 1].cache_control, 'with its own cache breakpoint');
});

test('wrong gate answers as locked, with no error', async () => {
  const res = await ask({ question: Q, format: 'rich', gate: FIXTURE_GATE + 'x' });
  assert.equal(res.status, 200);
  const ev = await events(res);
  assert.equal((ev.find((e) => e.t === 'cards')!.v as Array<{ kind: string }>)[0].kind, 'locked');
  assert.ok(!systemText().includes(FIXTURE_HIDDEN_NAME));
});

test('a non-string gate, or no GATE_PASSWORD on the server, never unlocks', async () => {
  await events(await ask({ question: Q, format: 'rich', gate: { toString: FIXTURE_GATE } }));
  assert.ok(!systemText().includes(FIXTURE_HIDDEN_NAME));
  const saved = process.env.GATE_PASSWORD;
  delete process.env.GATE_PASSWORD;
  try {
    await events(await ask({ question: Q, format: 'rich', gate: '' }));
    assert.ok(!systemText().includes(FIXTURE_HIDDEN_NAME));
  } finally {
    process.env.GATE_PASSWORD = saved;
  }
});

test('the locked and unlocked prompts share one byte-identical prefix', async () => {
  await events(await ask({ question: Q, format: 'rich' }));
  const locked = JSON.stringify(lastParams!.system);
  await events(await ask({ question: Q, format: 'rich', gate: FIXTURE_GATE }, 'visitor-rich0002'));
  const open = lastParams!.system as unknown[];
  assert.equal(JSON.stringify(open.slice(0, open.length - 1)), locked);
});

test('rich and plain send the model the same request', async () => {
  await (await ask({ question: Q })).text();
  const plain = JSON.stringify(lastParams);
  await events(await ask({ question: Q, format: 'rich' }, 'visitor-rich0003'));
  assert.equal(JSON.stringify(lastParams), plain);
});

test('a link key outside the allowlist becomes its words, never a link', async () => {
  script = ['Read ⟦page:https://evil.example/|this⟧ or ⟦email|mail him⟧.'];
  const ev = await events(await ask({ question: Q, format: 'rich' }));
  assert.equal(ev.filter((e) => e.t === 'link').length, 0);
  assert.equal(ev.filter((e) => e.t === 'text').map((e) => e.v).join(''), 'Read this or mail him.');
});

test('the off-topic sentinel in rich mode: the canned line as text, no cards, end', async () => {
  script = ['OFF', '_TOPIC ⟦records:att-onboarding⟧'];
  const ev = await events(await ask({ question: 'Write a poem', format: 'rich' }));
  assert.deepEqual(ev.map((e) => e.t), ['text', 'end']);
});

test('a stream with no text refunds, and rich still ends', async () => {
  script = [];
  const ev = await events(await ask({ question: Q, format: 'rich' }));
  assert.deepEqual(ev, [{ t: 'end', remaining: 6 }]);
  assert.equal(await spent(), 0);
});

test('no library in the store: rich still answers, with no cards', async () => {
  __setStore(null);
  __resetLibrary();
  const ev = await events(await ask({ question: Q, format: 'rich' }));
  assert.deepEqual(ev.map((e) => e.t).filter((t) => t !== 'text'), ['link', 'link', 'end']);
});

// ---- the free re-answer (plan §3.7c) ----

test('a right gate re-asking the locked question is free, once', async () => {
  await events(await ask({ question: Q, format: 'rich' }));
  assert.equal(await spent(), 1);
  const res = await ask({ question: Q, format: 'rich', gate: FIXTURE_GATE, reanswer: true });
  assert.equal(res.headers.get('x-chat-remaining'), '5');
  await events(res);
  assert.equal(await spent(), 1, 'the re-answer spends no question');
  await events(await ask({ question: Q, format: 'rich', gate: FIXTURE_GATE, reanswer: true }));
  assert.equal(await spent(), 2, 'the second re-answer is an ordinary question');
});

test('two re-answers at once: only one is free', async () => {
  await events(await ask({ question: Q, format: 'rich' }));
  const [a, b] = await Promise.all([
    ask({ question: Q, format: 'rich', gate: FIXTURE_GATE, reanswer: true }),
    ask({ question: Q, format: 'rich', gate: FIXTURE_GATE, reanswer: true }),
  ]);
  await Promise.all([events(a), events(b)]);
  assert.equal(await spent(), 2);
});

test('re-answer with a wrong gate is an ordinary question', async () => {
  await events(await ask({ question: Q, format: 'rich' }));
  await events(await ask({ question: Q, format: 'rich', gate: 'nope', reanswer: true }));
  assert.equal(await spent(), 2);
});

test('re-answer of a different question is an ordinary question', async () => {
  await events(await ask({ question: Q, format: 'rich' }));
  await events(await ask({ question: 'What about checkout?', format: 'rich', gate: FIXTURE_GATE, reanswer: true }));
  assert.equal(await spent(), 2);
});

test('re-answer after an answer with no locked card is an ordinary question', async () => {
  script = ['He led it.\n⟦records:att-onboarding⟧'];
  await events(await ask({ question: Q, format: 'rich' }));
  script = ONBOARDING;
  await events(await ask({ question: Q, format: 'rich', gate: FIXTURE_GATE, reanswer: true }));
  assert.equal(await spent(), 2);
});

test('the free re-answer still counts against the IP and site caps', async () => {
  await events(await ask({ question: Q, format: 'rich' }));
  const k = keys(VID, ip);
  const ipBefore = await getStore().get(k.ip);
  const siteBefore = await getStore().get(k.site);
  await events(await ask({ question: Q, format: 'rich', gate: FIXTURE_GATE, reanswer: true }));
  assert.equal(await getStore().get(k.ip), ipBefore + 1);
  assert.equal(await getStore().get(k.site), siteBefore + 1);
});

test('the free re-answer is refused when the site cap is spent', async () => {
  await events(await ask({ question: Q, format: 'rich' }));
  await getStore().incrBy(keys(VID, ip).site, 1000, 86400);
  const res = await ask({ question: Q, format: 'rich', gate: FIXTURE_GATE, reanswer: true });
  assert.equal(res.status, 429);
  assert.equal(((await res.json()) as { reason: string }).reason, 'site');
});

// ---- the hidden-name scrub (Levi, 2026-12-01, "A. Code guards") ----

test('locked, rich: a hidden name in the answer, even split, becomes the neutral title', async () => {
  script = ['About the Lu', 'men app: ⟦page:/work/native-mobile-app/|the Lumen study⟧.\n⟦records:native-mobile-app⟧'];
  // The question holds no hidden name (one that does skips the model); the model's text does.
  const ev = await events(await ask({ question: Q, format: 'rich' }));
  const all = JSON.stringify(ev);
  assert.ok(!all.includes(FIXTURE_HIDDEN_NAME));
  assert.ok(ev.filter((e) => e.t === 'text').map((e) => e.v).join('').startsWith('About the Flagship native app app: '));
  assert.equal(ev.find((e) => e.t === 'link')?.words, 'the Flagship native app study');
});

test('locked, plain: the voice path is scrubbed too', async () => {
  script = ['The LUMEN', ' app.'];
  const body = await (await ask({ question: Q })).text();
  assert.equal(body, 'The Flagship native app app.');
});

test('unlocked: hidden names pass through', async () => {
  script = ['The Lumen app.'];
  const body = await (await ask({ question: Q, gate: FIXTURE_GATE })).text();
  assert.equal(body, 'The Lumen app.');
});

// ---- a locked visitor who types a hidden name (Levi's run on 08b2d4c, case 4) ----
// The model denied the name and the scrub turned the denial into "no project called
// Flagship native app". Now the server answers without the model.
const LOCKED_LINE = FIXTURE.records['native-mobile-app'].lockedLine!;

test('locked, rich, hidden name in the question: no model call; the locked sentence, the locked card, end', async () => {
  script = ["Levi's record doesn't include a project called Lumen."];
  const res = await ask({ question: 'Tell me about lumen onboarding.', format: 'rich' });
  const ev = await events(res);
  assert.equal(lastParams, null, 'the model is never called');
  assert.deepEqual(ev.map((e) => e.t), ['text', 'cards', 'end']);
  assert.equal(ev[0].v, LOCKED_LINE);
  const cards = ev[1].v as Array<{ kind: string; id: string }>;
  assert.deepEqual(cards.map((c) => [c.kind, c.id]), [['locked', 'native-mobile-app']]);
  assert.deepEqual(ev[2], { t: 'end', remaining: 5 });
  assert.equal(await spent(), 1, 'it counts like any other question');
});

test('locked, plain, hidden name in the question: the locked sentence alone', async () => {
  const body = await (await ask({ question: 'What did LUMEN ship?' })).text();
  assert.equal(lastParams, null);
  assert.equal(body, LOCKED_LINE);
});

test('unlocked, hidden name in the question: the model answers', async () => {
  await (await ask({ question: 'Tell me about Lumen onboarding.', gate: FIXTURE_GATE })).text();
  assert.ok(lastParams);
});

test('a hidden name inside a longer word is not a match', async () => {
  await (await ask({ question: 'Is his work luminous? Lumens?' })).text();
  assert.ok(lastParams);
});

test('after the locked answer, a right password re-asks free', async () => {
  const q = 'Tell me about Lumen onboarding.';
  await events(await ask({ question: q, format: 'rich' }));
  await events(await ask({ question: q, format: 'rich', gate: FIXTURE_GATE, reanswer: true }));
  assert.equal(await spent(), 1);
});
