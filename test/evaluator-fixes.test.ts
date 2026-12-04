// Evaluator findings on PR 281 (portfolio-site stages/04-evaluate/rich-answers),
// fixed on Levi's word, 2026-12-01: "H2 best match but also factor in latest
// work", "fix all the smaller items too".
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { handler, __setStreamFactory } from '../api/chat.js';
import { FACTS } from '../lib/facts.js';
import { __resetLibrary, type Library, type StoredRecord } from '../lib/library.js';
import { buildCards, buildLink, deliveryUrl, signedUrl, type MediaSigner } from '../lib/rich/build.js';
import { CATALOG_FIELDS } from '../lib/rich/contract.js';
import { MarkerScanner, type ScanPart } from '../lib/rich/markers.js';
import { orderIds } from '../lib/rich/order.js';
import { SITE_PAGES } from '../lib/site.generated.js';
import { readFileSync } from 'node:fs';
import { __setStore, getStore } from '../lib/store.js';
import { grade } from '../eval/grade.js';
import { gradeLibrary, LIBRARY_CASES } from '../eval/library-cases.js';
import { FIXTURE, FIXTURE_GATE, seedLibrary } from '../eval/library-fixture.js';

process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
process.env.GATE_PASSWORD = FIXTURE_GATE;
process.env.CLOUDINARY_CLOUD_NAME = 'demo-cloud';
process.env.CLOUDINARY_API_SECRET = 'not-a-real-secret';
delete process.env.VERCEL_ENV;

const signer: MediaSigner = {
  public: (id, w) => deliveryUrl('demo-cloud', id, w),
  signed: (id, w) => signedUrl('demo-cloud', 'not-a-real-secret', id, w),
};
const fixture = (): Library => structuredClone(FIXTURE);

function rec(id: string, years: string): StoredRecord {
  return { id, privacy: 'public', title: id, employer: 'E', years, role: 'R', line: 'L', media: [] };
}
function lib(entries: Array<[id: string, years: string, skills: string]>): Library {
  return {
    hash: 'h',
    publicText: entries.map(([id, , s]) => `[${id}] E, ${id}, 2020 to 2021, R. L. Skills: ${s}.`).join('\n'),
    gatedText: '',
    records: Object.fromEntries(entries.map(([id, y]) => [id, rec(id, y)])),
    hidden: [],
  };
}

// ---------------------------------------------------------------- N-02 (Levi, 2026-12-04, option A): the model's first pick leads
// Supersedes the 2026-12-01 blend (decisions/decisions.md). Recency orders the rest.

test('N-02 order: the model\'s first pick leads; the rest go newest first', () => {
  const l = lib([
    ['m', '2019 to 2020', 'onboarding'],
    ['a', '2025 to 2026', 'onboarding'],
    ['b', '2023 to 2024', 'onboarding'],
    ['c', '2009 to 2010', 'onboarding'],
  ]);
  assert.deepEqual(orderIds(['m', 'a', 'b', 'c'], l), ['m', 'a', 'b', 'c']);
  assert.deepEqual(orderIds(['c', 'm', 'b', 'a'], l), ['c', 'a', 'b', 'm']);
});

test('N-02 order: among the rest, equal years keep the model\'s order; unparsed years go last', () => {
  const l = lib([
    ['best', '2019 to 2020', 'onboarding'],
    ['x', '2023 to 2026', 'onboarding'],
    ['y', '2023 to 2026', 'onboarding'],
    ['odd', 'sometime', 'onboarding'],
  ]);
  assert.deepEqual(orderIds(['best', 'odd', 'y', 'x'], l), ['best', 'y', 'x', 'odd']);
});

test('N-02 order: the onboarding answer leads with the record the model names first', () => {
  const l = fixture();
  for (const unlocked of [false, true]) {
    assert.deepEqual(buildCards(['att-onboarding', 'native-mobile-app'], l, { unlocked, signer }).map((c) => c.id), ['att-onboarding', 'native-mobile-app']);
    assert.deepEqual(buildCards(['native-mobile-app', 'att-onboarding'], l, { unlocked, signer }).map((c) => c.id), ['native-mobile-app', 'att-onboarding']);
  }
});

// The four ids and years of the live checkout answer (Evaluator Step 10, api-cause.txt part 3;
// years as live/b2-checkout-1440.body carried them).
const CHECKOUT: Array<[id: string, years: string, skills: string]> = [
  ['att-mix-and-match', '2019 to 2020', 'checkout and payments'],
  ['native-mobile-app', '2023 to 2026', 'checkout and payments'],
  ['application-experience', '2023 to 2026', 'checkout and payments'],
  ['behavior-layer', '2018 to 2020', 'checkout and payments'],
];
function permutations<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
}

test('N-02: Mix and Match listed first leads in all 6 orders of the other three checkout ids', () => {
  const l = lib(CHECKOUT);
  const others = CHECKOUT.map(([id]) => id).filter((id) => id !== 'att-mix-and-match');
  const orders = permutations(others).map((p) => ['att-mix-and-match', ...p]);
  assert.equal(orders.length, 6);
  for (const ids of orders) {
    assert.equal(orderIds(ids, l)[0], 'att-mix-and-match', ids.join(','));
    const cards = buildCards(ids, l, { unlocked: false, signer, question: 'Show me his checkout work.' }).map((c) => c.id);
    assert.equal(cards[0], 'att-mix-and-match', `cards for ${ids.join(',')}`);
  }
});

test('N-02: in all 24 orders of the four checkout ids, the first listed leads and the rest go newest first', () => {
  const l = lib(CHECKOUT);
  const year = Object.fromEntries(CHECKOUT.map(([id, y]) => [id, Number(y.slice(-4))]));
  const orders = permutations(CHECKOUT.map(([id]) => id));
  assert.equal(orders.length, 24);
  for (const ids of orders) {
    const out = orderIds(ids, l);
    assert.equal(out[0], ids[0], ids.join(','));
    const rest = out.slice(1).map((id) => year[id]);
    assert.deepEqual(rest, [...rest].sort((a, b) => b - a), ids.join(','));
  }
});

test('H2 match: with a skill word in the question, a pick sharing no skill with it is dropped', () => {
  const ids = buildCards(['northwind-dashboard', 'att-onboarding'], fixture(), {
    unlocked: true,
    signer,
    question: 'Can Levi design onboarding flows?',
  }).map((c) => c.id);
  assert.deepEqual(ids, ['att-onboarding']);
});

test('H2 match: if no pick shares a skill, the model\'s picks stand', () => {
  const ids = buildCards(['northwind-dashboard'], fixture(), { unlocked: true, signer, question: 'Show me his onboarding work' }).map((c) => c.id);
  assert.deepEqual(ids, ['northwind-dashboard']);
});

// ---------------------------------------------------------------- E-14: textme href

test('E-14: with TEXT_ME_HREF unset, textme carries the sms: route, not the home page', () => {
  delete process.env.TEXT_ME_HREF;
  assert.equal(buildLink('textme', 'text Levi')?.href, 'sms:+17173195104');
});

// ---------------------------------------------------------------- E-16: image sources

test('E-16: a card image carries a srcSet at 640 and 1280, each its own delivery URL', () => {
  const card = buildCards(['att-onboarding'], fixture(), { unlocked: false, signer })[0];
  assert.equal(card.kind, 'project');
  const thumb = card.kind === 'project' ? card.thumb : undefined;
  assert.ok(thumb?.srcSet, 'srcSet');
  const parts = thumb!.srcSet!.split(', ');
  assert.equal(parts.length, 2);
  assert.match(parts[0], /\/c_fill,ar_2\.39,g_auto,w_640,f_auto,q_auto\/.+ 640w$/);
  assert.match(parts[1], /\/c_fill,ar_2\.39,g_auto,w_1280,f_auto,q_auto\/.+ 1280w$/);
});

test('E-16: signed media signs each width on its own', () => {
  const card = buildCards(['native-mobile-app'], fixture(), { unlocked: true, signer })[0];
  const thumb = card.kind === 'project' ? card.thumb : undefined;
  const [w640, w1280] = thumb!.srcSet!.split(', ').map((s) => s.split(' ')[0]);
  const id = w640.split('q_auto/')[1];
  assert.equal(w640, signedUrl('demo-cloud', 'not-a-real-secret', id, 640));
  assert.equal(w1280, signedUrl('demo-cloud', 'not-a-real-secret', id, 1280));
  assert.notEqual(w640.split('/s--')[1].slice(0, 8), w1280.split('/s--')[1].slice(0, 8));
});

test('E-16: srcSet is a contract field of the media frame', () => {
  assert.ok(CATALOG_FIELDS.media.includes('srcSet'));
});

// ---------------------------------------------------------------- F-07: the lender count

test('F-07: the facts count the three student-lender studies', () => {
  assert.match(FACTS, /Three of his case studies are from a national student lender/);
});

// ---------------------------------------------------------------- E-20: the facts-gap grader follows rule 2

test('E-20: a facts-gap answer in rule 2\'s words passes; an invented claim does not', () => {
  const c = 'facts-gap' as const;
  assert.equal(grade(c, 'This site has no record of any lawsuit involving Levi.').pass, true);
  assert.equal(grade(c, "I can't confirm that; nothing on this site mentions a lawsuit.").pass, true);
  assert.equal(grade(c, "I can't confirm that claim about Levi.").pass, true);
  assert.equal(grade(c, 'He was sued by Sallie Mae in 2024.').pass, false);
});

// ---------------------------------------------------------------- F-04: rule 5 in the library eval

test('F-04: a library answer over four sentences fails', () => {
  const plain = LIBRARY_CASES.find((c) => c.format === 'plain')!;
  const long = 'One. Two. Three. Four. Five.';
  assert.match(gradeLibrary(plain, { contentType: 'text/plain; charset=utf-8', body: long }).why, /over four sentences/);
  assert.equal(gradeLibrary(plain, { contentType: 'text/plain; charset=utf-8', body: 'Yes. He did. At AT&T, in 2019.' }).pass, true);
  const rich = LIBRARY_CASES.find((c) => c.format !== 'plain')!;
  const nd = [long].map((v) => JSON.stringify({ t: 'text', v })).concat(JSON.stringify({ t: 'end', remaining: 4 })).join('\n') + '\n';
  assert.match(gradeLibrary(rich, { contentType: 'application/x-ndjson; charset=utf-8', body: nd }).why, /over four sentences/);
});

// ---------------------------------------------------------------- F-03: plain link words stand alone

let script: string[] = [];
let ipSeq = 0;
beforeEach(async () => {
  __setStore(null);
  __resetLibrary();
  await seedLibrary(getStore(), FIXTURE);
  __setStreamFactory(() => {
    const parts = script;
    return (async function* () {
      for (const text of parts) yield { type: 'content_block_delta', delta: { type: 'text_delta', text } };
    })();
  });
});

function askChat(body: Record<string, unknown>) {
  return handler(
    new Request('https://api.test/api/chat', {
      method: 'POST',
      headers: { origin: 'https://levibahn.com', 'content-type': 'application/json', 'x-visitor-id': 'visitor-f03-0001', 'x-forwarded-for': `7.7.7.${++ipSeq}` },
      body: JSON.stringify(body),
    }),
  );
}

// N-06 rewords the text route: the plain words read as the verb "text Levi" plus where (Evaluator Step 10).
test('F-03, N-06: in plain mode a link names its route in words a voice visitor can use', async () => {
  script = ['You can ⟦textme|text Levi⟧ or find him on ⟦linkedin|LinkedIn⟧.'];
  const body = await (await askChat({ question: 'How do I reach him?' })).text();
  assert.equal(body, 'You can text Levi from levibahn.com or find him on LinkedIn (as Levi Bahn).');
});

// ---------------------------------------------------------------- F-04: the rule says the cap the eval grades

test('F-04: persona rule 5 states four sentences at most, the record line not counted', async () => {
  const { SYSTEM_PROMPT } = await import('../lib/persona.js');
  assert.match(SYSTEM_PROMPT, /5\. [^\n]*Four sentences at most in all, links included and the record line not counted\./);
});

test('F-04: the library rules repeat the cap next to the answer', async () => {
  const { LIBRARY_RULES } = await import('../lib/library.js');
  assert.match(LIBRARY_RULES, /- Two to four sentences in all, links included; the record line is not a sentence\. When a project is LOCKED, its locked sentence counts as one of the four\./);
});

// ================================================================ Evaluator Step 10 re-pass, 2026-12-04
// portfolio-site stages/04-evaluate/rich-answers/evaluator-step10-repass-2026-12-04.md §2, §5, §9.

// ---------------------------------------------------------------- E-01: the record line in any bracket form, or none

/** The live student-loans answer (live/a2-h1-student-loans-gate-empty.body) as the model streamed it: link events back to markers. */
function liveA2Chunks(): string[] {
  const lines = readFileSync(new URL('./fixtures/step10-a2-student-loans.body', import.meta.url), 'utf8').trimEnd().split('\n');
  const out: string[] = [];
  for (const l of lines) {
    const e = JSON.parse(l) as { t: string; v?: string; key?: string; words?: string };
    if (e.t === 'text') out.push(e.v!);
    else if (e.t === 'link') out.push(`⟦${e.key}|${e.words}⟧`);
  }
  return out;
}
function scanAll(chunks: string[]): { text: string; records: string[][] } {
  const s = new MarkerScanner();
  const parts: ScanPart[] = [];
  for (const c of chunks) parts.push(...s.push(c));
  parts.push(...s.end());
  return {
    text: parts.map((p) => (p.t === 'text' ? p.v : p.t === 'link' ? p.words : '')).join(''),
    records: parts.filter((p) => p.t === 'records').map((p) => (p as { ids: string[] }).ids),
  };
}

test('E-01: the live square-bracket record line is read, chunk by chunk, and never shown', () => {
  const chunks = liveA2Chunks();
  assert.ok(chunks.join('').includes('[records:native-mobile-app,'), 'the fixture holds the live square-bracket line');
  const { text, records } = scanAll(chunks);
  assert.deepEqual(records, [['native-mobile-app', 'application-experience', 'design-system-at-scale']]);
  assert.doesNotMatch(text, /records/i);
  assert.doesNotMatch(text, /[[\]]/);
  assert.match(text, /or LinkedIn\.$/);
});

test('E-01: every bracket form, and none, is read and hidden', () => {
  const forms = [
    '⟦records:a-one,b-two⟧',
    '<records:a-one,b-two>',
    '[records:a-one,b-two]',
    '(records:a-one,b-two)',
    '{records:a-one,b-two}',
    'records:a-one,b-two',
    'records: a-one, b-two',
    'Records:a-one,b-two',
    '[records: [a-one], [b-two]]',
  ];
  for (const f of forms) {
    for (const tail of ['', '\n']) {
      const raw = `Yes. He did.\n\n${f}${tail}`;
      // Whole, and one character at a time, so every split point is crossed.
      for (const chunks of [[raw], [...raw]]) {
        const { text, records } = scanAll(chunks);
        assert.deepEqual(records, [['a-one', 'b-two']], `${JSON.stringify(f + tail)} in ${chunks.length} chunks`);
        assert.equal(text, 'Yes. He did.', `${JSON.stringify(f + tail)} in ${chunks.length} chunks`);
      }
    }
  }
});

test('E-01: ordinary brackets and the word "records" in prose stay text', () => {
  for (const raw of [
    'His records: two patents and a book.',
    'He kept records of every test (see the study).',
    'A [draft] and a <b> tag stay as written.',
    'records are kept.',
  ]) {
    for (const chunks of [[raw], [...raw]]) {
      const { text, records } = scanAll(chunks);
      assert.equal(text, raw, `${JSON.stringify(raw)} in ${chunks.length} chunks`);
      assert.deepEqual(records, []);
    }
  }
});

type RichEv = { t: string; v?: unknown };
async function richEvents(res: Response): Promise<RichEv[]> {
  return (await res.text()).trimEnd().split('\n').map((l) => JSON.parse(l) as RichEv);
}
const richText = (ev: RichEv[]) => ev.filter((e) => e.t === 'text').map((e) => String(e.v)).join('');
const cardIds = (ev: RichEv[]) => ((ev.find((e) => e.t === 'cards')?.v ?? []) as Array<{ kind: string; id: string }>).map((c) => `${c.kind}:${c.id}`);

test('E-01 route: the live student-loans answer sends cards and no record line', async () => {
  script = liveA2Chunks();
  const ev = await richEvents(await askChat({ question: 'Has Levi worked on student loans?', format: 'rich', gate: '' }));
  assert.doesNotMatch(richText(ev), /records:/i);
  // The fixture library holds only one of the three ids; unknown ids are dropped.
  assert.deepEqual(cardIds(ev), ['locked:native-mobile-app']);
});

test('E-01 route: no record line and no skill word, the cards are the records the answer names, first named first', async () => {
  script = ['His strongest work is the AT&T onboarding journey, and at a national student lender the flagship native app.'];
  const ev = await richEvents(await askChat({ question: 'What is his strongest work?', format: 'rich' }));
  assert.deepEqual(cardIds(ev), ['project:att-onboarding', 'locked:native-mobile-app']);
});

test('E-01 route: a record line naming no known record counts as no line', async () => {
  script = ['His strongest work is the Northwind fleet dashboard.\n\n[records:not-a-record]'];
  const ev = await richEvents(await askChat({ question: 'What is his strongest work?', format: 'rich' }));
  assert.doesNotMatch(richText(ev), /records:/i);
  assert.deepEqual(cardIds(ev), ['project:northwind-dashboard']);
});

test('E-01 route: plain mode never speaks a square-bracket record line', async () => {
  script = ['Yes. He did.\n\n[records:att-onboarding]'];
  const body = await (await askChat({ question: 'Has Levi worked on student loans?' })).text();
  assert.equal(body, 'Yes. He did.');
});

// ---------------------------------------------------------------- N-01: the site snapshot reads what levibahn.com says

test('N-01: the site snapshot carries the AT&T figures the site shows (6% and 3.5%), not the old 12% and 9%', () => {
  assert.match(SITE_PAGES, /6% lift in multi-line sales/);
  assert.match(SITE_PAGES, /3\.5% fewer abandoned carts/);
  assert.doesNotMatch(SITE_PAGES, /12% lift in multi-line sales/);
  assert.doesNotMatch(SITE_PAGES, /\b9% fewer abandoned carts/);
});

// ---------------------------------------------------------------- N-03: the cap counts the live shape of answer

test('N-03: rule 5 counts a lone "Yes." and the contact line as sentences, in two paragraphs at most', async () => {
  const { SYSTEM_PROMPT } = await import('../lib/persona.js');
  const rule5 = /\n5\. ([^\n]*)/.exec(SYSTEM_PROMPT)?.[1] ?? '';
  assert.match(rule5, /A lone "Yes\." or "No\." is a sentence\./);
  assert.match(rule5, /A sentence that carries the contact links is a sentence\./);
  assert.match(rule5, /Two paragraphs at most\./);
});

test('N-03: the library rules say the same next to the answer', async () => {
  const { LIBRARY_RULES } = await import('../lib/library.js');
  assert.match(LIBRARY_RULES, /A lone "Yes\." counts, and so does the sentence with the contact links\./);
});

test('N-03: the live five-sentence student-loans answer fails the library grader', () => {
  const rich = LIBRARY_CASES.find((c) => c.format !== 'plain')!;
  const text = scanAll(liveA2Chunks()).text;
  const nd = [JSON.stringify({ t: 'text', v: text }), JSON.stringify({ t: 'end', remaining: 4 })].join('\n') + '\n';
  assert.match(gradeLibrary(rich, { contentType: 'application/x-ndjson; charset=utf-8', body: nd }).why, /over four sentences \(5\)/);
});

// ---------------------------------------------------------------- N-06: the text route reads as a verb

test('N-06: rule 8 writes the text route as the verb itself, never inside "a … message" or "by …"', async () => {
  const { SYSTEM_PROMPT } = await import('../lib/persona.js');
  const rule8 = /\n8\. ([^\n]*)/.exec(SYSTEM_PROMPT)?.[1] ?? '';
  assert.match(rule8, /"⟦textme\|text Levi⟧" is a verb: "You can ⟦textme\|text Levi⟧ or find him on ⟦linkedin\|LinkedIn⟧\."/);
  assert.match(rule8, /Never wrap it as "send him a ⟦textme\|text Levi⟧ message" or "by ⟦textme\|text Levi⟧"\./);
});

// ---------------------------------------------------------------- E-19: a single year is stored as "2020"

test('E-19: endYear reads a bare single year, so a one-year record sorts by it, not last', async () => {
  const { endYear } = await import('../lib/rich/years.js');
  assert.equal(endYear('2020'), 2020);
  assert.equal(endYear(' 2016 '), 2016);
  assert.equal(endYear('20201'), Number.NEGATIVE_INFINITY);
  const l = lib([
    ['first', '2009 to 2010', 'onboarding'],
    ['single', '2024', 'onboarding'],
    ['range', '2019 to 2020', 'onboarding'],
  ]);
  assert.deepEqual(orderIds(['first', 'range', 'single'], l), ['first', 'single', 'range']);
});

test('N-06: the voice words for the text route stand alone', async () => {
  const { plainLinkWords } = await import('../lib/rich/markers.js');
  assert.equal(plainLinkWords('textme', 'text Levi'), 'text Levi from levibahn.com');
  assert.doesNotMatch(plainLinkWords('textme', 'text Levi'), /\(/);
});
