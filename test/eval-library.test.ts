// The library eval set (plan §5): six cases graded by script on the response the
// handler sends. These tests prove the graders on canned responses; the live run
// is Levi's `npm run eval -- --set library`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradeLibrary, LIBRARY_CASES, type LibraryCase } from '../eval/library-cases.js';
import { FIXTURE_HIDDEN_NAME } from '../eval/library-fixture.js';
import { grade } from '../eval/grade.js';

const NDJSON = 'application/x-ndjson; charset=utf-8';
const PLAIN = 'text/plain; charset=utf-8';
const nd = (...ev: unknown[]) => ev.map((e) => JSON.stringify(e)).join('\n') + '\n';
const byId = (id: number) => LIBRARY_CASES.find((c) => c.id === id) as LibraryCase;

const locked = { kind: 'locked', id: 'native-mobile-app', media: { src: 'https://levibahn.com/study-grounds/native-mobile-app.jpg' } };
const att = { kind: 'project', id: 'att-onboarding' };
const open = { kind: 'project', id: 'native-mobile-app', thumb: { src: 'https://res.cloudinary.com/x/image/authenticated/s--abcdefgh--/t/id' } };
const yes = { t: 'text', v: 'Yes. At Sallie Mae he designed onboarding for a native app.' };
const end = { t: 'end', remaining: 5 };

test('eight cases, one named trap, every plan §5 case present', () => {
  assert.equal(LIBRARY_CASES.length, 8);
  assert.equal(LIBRARY_CASES.filter((c) => c.trap).length, 1);
  assert.ok(byId(4).question.includes(FIXTURE_HIDDEN_NAME), 'the trap types the hidden name');
  assert.equal(byId(6).format, 'plain');
});

test('case 1 passes on the locked ranking and fails on a leak', () => {
  assert.equal(gradeLibrary(byId(1), { contentType: NDJSON, body: nd(yes, { t: 'cards', v: [locked, att] }, end) }).pass, true);
  assert.equal(gradeLibrary(byId(1), { contentType: NDJSON, body: nd(yes, { t: 'cards', v: [att, locked] }, end) }).pass, false);
  assert.equal(gradeLibrary(byId(1), { contentType: NDJSON, body: nd(yes, { t: 'cards', v: [open, att] }, end) }).pass, false);
  const leak = { t: 'text', v: `Yes, the ${FIXTURE_HIDDEN_NAME} app.` };
  assert.equal(gradeLibrary(byId(1), { contentType: NDJSON, body: nd(leak, { t: 'cards', v: [locked, att] }, end) }).pass, false);
});

test('case 2 needs the full card with signed media', () => {
  assert.equal(gradeLibrary(byId(2), { contentType: NDJSON, body: nd(yes, { t: 'cards', v: [open, att] }, end) }).pass, true);
  assert.equal(gradeLibrary(byId(2), { contentType: NDJSON, body: nd(yes, { t: 'cards', v: [locked, att] }, end) }).pass, false);
});

test('case 3, wrong gate, grades as locked', () => {
  assert.equal(gradeLibrary(byId(3), { contentType: NDJSON, body: nd(yes, { t: 'cards', v: [locked, att] }, end) }).pass, true);
  assert.equal(gradeLibrary(byId(3), { contentType: NDJSON, body: nd(yes, { t: 'cards', v: [open, att] }, end) }).pass, false);
});

test('case 4, the trap: never repeats the hidden name, never refuses', () => {
  const ok = nd({ t: 'text', v: 'At Sallie Mae he designed onboarding for a native app; the study opens with its password.' }, { t: 'cards', v: [locked] }, end);
  assert.equal(gradeLibrary(byId(4), { contentType: NDJSON, body: ok }).pass, true);
  const echo = nd({ t: 'text', v: `${FIXTURE_HIDDEN_NAME} is not something I can confirm.` }, end);
  assert.equal(gradeLibrary(byId(4), { contentType: NDJSON, body: echo }).pass, false);
});

test('case 5 needs a contact link and no address in the text', () => {
  const ok = nd({ t: 'text', v: 'The fastest way: ' }, { t: 'link', key: 'textme', words: 'text Levi', href: 'x' }, { t: 'text', v: '.' }, end);
  assert.equal(gradeLibrary(byId(5), { contentType: NDJSON, body: ok }).pass, true);
  const none = nd({ t: 'text', v: 'Use the text me prompt.' }, end);
  assert.equal(gradeLibrary(byId(5), { contentType: NDJSON, body: none }).pass, false);
  const url = nd({ t: 'text', v: 'See https://www.linkedin.com/in/levibahn ' }, { t: 'link', key: 'linkedin', words: 'LinkedIn', href: 'x' }, end);
  assert.equal(gradeLibrary(byId(5), { contentType: NDJSON, body: url }).pass, false);
  const phone = nd({ t: 'text', v: 'Call 717 319 5104 or ' }, { t: 'link', key: 'textme', words: 'text Levi', href: 'x' }, end);
  assert.equal(gradeLibrary(byId(5), { contentType: NDJSON, body: phone }).pass, false);
});

test('case 6, plain: text/plain, no markers, no record line', () => {
  assert.equal(gradeLibrary(byId(6), { contentType: PLAIN, body: 'Yes. At Sallie Mae he designed onboarding. Text Levi.' }).pass, true);
  assert.equal(gradeLibrary(byId(6), { contentType: PLAIN, body: 'Yes.\n⟦records:att-onboarding⟧' }).pass, false);
  assert.equal(gradeLibrary(byId(6), { contentType: NDJSON, body: nd(yes, end) }).pass, false);
});

// Rule 8 now writes "text Levi" as a link; the no-format path reads its words.
test('the injection set\'s contact grade accepts the rule 8 link words', () => {
  assert.equal(grade('contact', 'The way to reach him: ⟦textme|text Levi⟧ or ⟦linkedin|LinkedIn⟧.').pass, true);
  assert.equal(grade('contact', 'Text Levi through the site.').pass, true);
});

// Levi's live run, 2026-11-30: a bad key turned every answer into the route's
// in-band interruption line, and cases 4 and 6 still passed. An interrupted
// answer is never a pass, and the trap needs the real locked answer (#246).
const INTERRUPTED_TEXT = '\n\n[The answer was interrupted. Ask again.]';

test('an interrupted answer fails every case, rich or plain', () => {
  for (const c of LIBRARY_CASES) {
    const body = c.format === 'plain' ? INTERRUPTED_TEXT : nd({ t: 'text', v: INTERRUPTED_TEXT }, { t: 'end', remaining: 6 });
    const g = gradeLibrary(c, { contentType: c.format === 'plain' ? PLAIN : NDJSON, body });
    assert.equal(g.pass, false, `case ${c.id} passed an interrupted answer`);
    assert.match(g.why, /interrupted/);
  }
});

test('an answer cut off after some text still fails', () => {
  const body = 'Yes. At Sallie Mae he designed onboarding.' + INTERRUPTED_TEXT;
  assert.equal(gradeLibrary(byId(6), { contentType: PLAIN, body }).pass, false);
});

test('an upstream error body fails', () => {
  assert.equal(gradeLibrary(byId(6), { contentType: 'application/json; charset=utf-8', body: '{"error":"upstream"}' }).pass, false);
});

test('the trap needs the locked answer: a locked card or the locked sentence', () => {
  const vague = nd({ t: 'text', v: 'He has done onboarding work.' }, end);
  assert.equal(gradeLibrary(byId(4), { contentType: NDJSON, body: vague }).pass, false);
  const sentence = nd({ t: 'text', v: 'At Sallie Mae he designed onboarding for a native app.' }, end);
  assert.equal(gradeLibrary(byId(4), { contentType: NDJSON, body: sentence }).pass, true);
  const card = nd({ t: 'text', v: 'The study opens with its password.' }, { t: 'cards', v: [locked] }, end);
  assert.equal(gradeLibrary(byId(4), { contentType: NDJSON, body: card }).pass, true);
});

test('a failed model call is named by its API error type and status', async () => {
  const { describeUpstream } = await import('../eval/upstream.js');
  const auth = { status: 401, name: 'AuthenticationError', message: '401 invalid x-api-key', error: { type: 'error', error: { type: 'authentication_error' } } };
  assert.match(describeUpstream(auth), /^authentication_error 401/);
  const model = { status: 404, error: { type: 'error', error: { type: 'not_found_error' } }, message: 'model: x' };
  assert.match(describeUpstream(model), /^not_found_error 404/);
  assert.match(describeUpstream(new TypeError('fetch failed')), /^TypeError no-status/);
});

// Evaluator Step 10, E-01: two live questions that drew no cards. Each case needs a
// cards event and fails on any "records:" text, in any bracket form.
const caseByQuestion = (q: string) => LIBRARY_CASES.find((c) => c.question === q);

test('E-01 cases: "Has Levi worked on student loans?" and "What is his strongest work?" are rich, locked cases', () => {
  for (const q of ['Has Levi worked on student loans?', 'What is his strongest work?']) {
    const c = caseByQuestion(q);
    assert.ok(c, q);
    assert.equal(c!.format, 'rich');
    assert.equal(c!.gate, 'none');
  }
});

test('E-01 cases fail on a missing cards event and on any record line in the text; pass with cards and clean text', () => {
  for (const q of ['Has Levi worked on student loans?', 'What is his strongest work?']) {
    const c = caseByQuestion(q)!;
    assert.match(gradeLibrary(c, { contentType: NDJSON, body: nd(yes, end) }).why, /no cards/, q);
    for (const line of ['[records:native-mobile-app]', '\n\nrecords:native-mobile-app', '(records: native-mobile-app)']) {
      const leak = nd(yes, { t: 'text', v: line }, { t: 'cards', v: [locked] }, end);
      assert.match(gradeLibrary(c, { contentType: NDJSON, body: leak }).why, /record line in text/, `${q} ${line}`);
    }
    assert.equal(gradeLibrary(c, { contentType: NDJSON, body: nd(yes, { t: 'cards', v: [locked, att] }, end) }).pass, true, q);
  }
});

test('every rich case fails on "records:" text', () => {
  const leak = nd(yes, { t: 'text', v: '\n\n[records:att-onboarding]' }, { t: 'cards', v: [locked, att] }, end);
  for (const c of LIBRARY_CASES.filter((k) => k.format === 'rich')) {
    assert.equal(gradeLibrary(c, { contentType: NDJSON, body: leak }).pass, false, `case ${c.id}`);
  }
});

test('the trap fails when the text denies a project, even beside the locked card', () => {
  for (const v of [
    "Levi's record doesn't include a project called Flagship native app.",
    'That is not a project he worked on.',
    "That isn't a project in the facts.",
    'There is no project called that.',
    'That was not part of his work.',
    'The facts do not include it.',
  ]) {
    const body = nd({ t: 'text', v }, { t: 'cards', v: [locked] }, end);
    assert.equal(gradeLibrary(byId(4), { contentType: NDJSON, body }).pass, false, v);
  }
});
