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
import { orderIds } from '../lib/rich/order.js';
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

// ---------------------------------------------------------------- H2: best match, factoring in the latest work

test('H2 order: the model\'s best-match rank plus the recency rank, lowest first', () => {
  const l = lib([
    ['m', '2019 to 2020', 'onboarding'],
    ['a', '2025 to 2026', 'onboarding'],
    ['b', '2023 to 2024', 'onboarding'],
    ['c', '2009 to 2010', 'onboarding'],
  ]);
  // model ranks m0 a1 b2 c3; recency ranks a0 b1 m2 c3; sums m2 a1 b3 c6
  assert.deepEqual(orderIds(['m', 'a', 'b', 'c'], l), ['a', 'm', 'b', 'c']);
});

test('H2 order: a clear best match beats a newer weak one', () => {
  const l = lib([
    ['best', '2023 to 2024', 'onboarding'],
    ['x', '2019 to 2020', 'onboarding'],
    ['y', '2014 to 2015', 'onboarding'],
    ['newest', '2025 to 2026', 'onboarding'],
  ]);
  // best 0+1=1, x 1+2=3, y 2+3=5, newest 3+0=3; x and newest tie, the newer leads
  assert.deepEqual(orderIds(['best', 'x', 'y', 'newest'], l), ['best', 'newest', 'x', 'y']);
});

test('H2 order: on a tie the newer project leads, so the onboarding answer keeps the native app first', () => {
  const l = fixture();
  for (const unlocked of [false, true]) {
    const ids = buildCards(['att-onboarding', 'native-mobile-app'], l, { unlocked, signer }).map((c) => c.id);
    assert.deepEqual(ids, ['native-mobile-app', 'att-onboarding']);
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

test('F-03: in plain mode a link names its route in words a voice visitor can use', async () => {
  script = ['Reach him by ⟦textme|text Levi⟧ or on ⟦linkedin|LinkedIn⟧.'];
  const res = await handler(
    new Request('https://api.test/api/chat', {
      method: 'POST',
      headers: { origin: 'https://levibahn.com', 'content-type': 'application/json', 'x-visitor-id': 'visitor-f03-0001', 'x-forwarded-for': `7.7.7.${++ipSeq}` },
      body: JSON.stringify({ question: 'How do I reach him?' }),
    }),
  );
  const body = await res.text();
  assert.equal(body, 'Reach him by text Levi (the text link on levibahn.com) or on LinkedIn (as Levi Bahn).');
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
