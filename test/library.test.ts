// The library read, the card builder and the catalog contract (plan §3.5, §3.7, §3.7a, §3.9).
// Every record here is the eval fixture: invented text, no real gated content.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { __resetLibrary, hiddenReplacements, LIBRARY_KEYS, LIBRARY_RULES, libraryBlocks, loadLibrary } from '../lib/library.js';
import { buildCards, buildLink, deliveryUrl, endYear, signedUrl, type MediaSigner } from '../lib/rich/build.js';
import { CATALOG, CATALOG_FIELDS, LINK_FIELDS } from '../lib/rich/contract.js';
import { FIXTURE, FIXTURE_HIDDEN_NAME, seedLibrary } from '../eval/library-fixture.js';
import { __setStore, getStore } from '../lib/store.js';

process.env.CLOUDINARY_CLOUD_NAME = 'demo-cloud';

let signed: string[] = [];
const signer: MediaSigner = {
  public: (id) => deliveryUrl('demo-cloud', id),
  signed: (id) => {
    signed.push(id);
    return signedUrl('demo-cloud', 'not-a-real-secret', id);
  },
};

beforeEach(async () => {
  __setStore(null);
  __resetLibrary();
  signed = [];
  await seedLibrary(getStore(), FIXTURE);
});

const lib = async () => {
  const l = await loadLibrary(getStore());
  assert.ok(l, 'library loads');
  return l;
};

test('no library in the store reads as null, so the prompt is today\'s', async () => {
  __setStore(null);
  __resetLibrary();
  assert.equal(await loadLibrary(getStore()), null);
});

test('the library loads through library:current and its three blobs', async () => {
  const l = await lib();
  assert.equal(l.hash, FIXTURE.hash);
  assert.equal(await getStore().getString(LIBRARY_KEYS.current), FIXTURE.hash);
  assert.ok(l.records['native-mobile-app']);
});

test('a locked visitor gets the public block only; the gated block comes last, after unlock', async () => {
  const l = await lib();
  const locked = libraryBlocks(l, false);
  const open = libraryBlocks(l, true);
  assert.equal(locked.length, 1);
  assert.equal(open.length, 2);
  assert.equal(open[0], locked[0], 'the shared prefix is byte-identical, so the cache holds');
  assert.ok(!locked.join('').includes(FIXTURE_HIDDEN_NAME));
  assert.ok(open[1].includes(FIXTURE_HIDDEN_NAME));
});

test('cards follow the ranked ids; unknown ids are dropped', async () => {
  const cards = buildCards(['native-mobile-app', 'nope', 'att-onboarding'], await lib(), { unlocked: false, signer });
  assert.deepEqual(cards.map((c) => c.id), ['native-mobile-app', 'att-onboarding']);
});

test('a locked visitor gets a locked card: neutral names, the study hero only, no employer', async () => {
  const [c] = buildCards(['native-mobile-app'], await lib(), { unlocked: false, signer });
  assert.equal(c.kind, 'locked');
  const s = JSON.stringify(c);
  // The employer field stays neutral; the locked sentence may name the employer (Levi, 2026-11-30, "B").
  assert.ok(!('employer' in c) && !('title' in c));
  assert.equal(c.kind === 'locked' && c.neutralEmployer, 'A national student lender');
  assert.ok(!s.includes(FIXTURE_HIDDEN_NAME));
  assert.ok(c.kind === 'locked' && c.media.src.endsWith('/study-grounds/native-mobile-app.jpg'));
  assert.equal(c.kind === 'locked' && c.unlockPath, '/work/native-mobile-app/');
});

test('an unlocked visitor gets the full project card with its media signed', async () => {
  const [c] = buildCards(['native-mobile-app'], await lib(), { unlocked: true, signer });
  assert.equal(c.kind, 'project');
  assert.equal(c.kind === 'project' && c.employer, 'Sallie Mae');
  assert.match(c.kind === 'project' ? c.thumb?.src ?? '' : '', /\/image\/authenticated\/s--[A-Za-z0-9_-]{8}--\//);
  // One signature per delivered width (960 and the 640 and 1280 srcSet, Evaluator E-16), one record only.
  assert.deepEqual([...new Set(signed)], ['fixtures/lumen-onboarding']);
});

test('signed media is never minted for a locked visitor', async () => {
  const cards = buildCards(['native-mobile-app', 'att-onboarding', 'northwind-dashboard'], await lib(), { unlocked: false, signer });
  assert.deepEqual(signed, []);
  assert.ok(!JSON.stringify(cards).includes('/authenticated/'));
});

test('a public record keeps after-unlock media out of a locked visitor\'s card', async () => {
  const [c] = buildCards(['northwind-dashboard'], await lib(), { unlocked: false, signer });
  assert.equal(c.kind, 'project');
  assert.equal(c.kind === 'project' ? c.thumb : 'x', undefined);
  assert.deepEqual(signed, []);
});

test('a public card uses public delivery at 2.39:1', async () => {
  const [c] = buildCards(['att-onboarding'], await lib(), { unlocked: false, signer });
  const thumb = c.kind === 'project' ? c.thumb : undefined;
  assert.ok(thumb);
  assert.match(thumb.src, /^https:\/\/res\.cloudinary\.com\/demo-cloud\/image\/upload\/c_fill,ar_2\.39,g_auto,w_960,f_auto,q_auto\/fixtures\/att-journey$/);
  assert.equal(Math.round((thumb.width / thumb.height) * 100) / 100, 2.39);
});

test('a never record, even if one reached the store, is dropped', async () => {
  const l = await lib();
  l.records['quarry'] = { ...l.records['att-onboarding'], id: 'quarry', privacy: 'never' as never };
  assert.deepEqual(buildCards(['quarry'], l, { unlocked: true, signer }), []);
});

test('the signature is Cloudinary\'s: sha1 of transform/id plus secret, base64url, 8 chars', () => {
  // Reference computed outside the code under test:
  // printf '%s' 'c_fill,ar_2.39,g_auto,w_960,f_auto,q_auto/sampleabcd' | openssl dgst -sha1 -binary | openssl base64 | tr '+/' '-_' | cut -c1-8
  assert.equal(
    signedUrl('demo', 'abcd', 'sample'),
    'https://res.cloudinary.com/demo/image/authenticated/s--LxRa1E96--/c_fill,ar_2.39,g_auto,w_960,f_auto,q_auto/sample',
  );
});

test('link keys outside the allowlist are dropped; page paths must be on the site map', () => {
  assert.deepEqual(buildLink('linkedin', 'LinkedIn')?.href, 'https://www.linkedin.com/in/levibahn/');
  assert.equal(buildLink('textme', 'text Levi')?.key, 'textme');
  assert.deepEqual(buildLink('page:/work/att/', 'the AT&T study'), { key: 'page', words: 'the AT&T study', href: '/work/att/' });
  assert.equal(buildLink('page:/work/not-a-page/', 'x'), null);
  assert.equal(buildLink('page:https://evil.example/', 'x'), null);
  assert.equal(buildLink('javascript', 'x'), null);
  assert.equal(buildLink('email', 'x'), null);
});

test('every built object holds only catalog fields', async () => {
  const l = await lib();
  for (const unlocked of [false, true]) {
    for (const c of buildCards(['native-mobile-app', 'att-onboarding', 'northwind-dashboard'], l, { unlocked, signer })) {
      for (const k of Object.keys(c)) assert.ok(CATALOG_FIELDS[c.kind].includes(k), `${c.kind}.${k}`);
      const media = c.kind === 'project' ? c.thumb : c.media;
      if (media) for (const k of Object.keys(media)) assert.ok(CATALOG_FIELDS.media.includes(k), `media.${k}`);
    }
  }
  for (const k of Object.keys(buildLink('textme', 'text Levi')!)) assert.ok(LINK_FIELDS.includes(k));
});

test('the catalog names the five components', () => {
  assert.deepEqual([...CATALOG], ['ProjectCard', 'MediaFrame', 'LockedCard', 'InlineLink', 'MoreControl']);
});

test('the contract file holds no record content: every string in it is a name from the contract', () => {
  const src = readFileSync(new URL('../lib/rich/contract.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const strings = [...src.matchAll(/'([^']*)'/g)].map((m) => m[1]);
  const allowed = new Set<string>([
    ...CATALOG,
    ...Object.keys(CATALOG_FIELDS),
    ...Object.values(CATALOG_FIELDS).flat(),
    ...LINK_FIELDS,
    'textme', 'linkedin', 'page', 'text', 'link', 'cards', 'end', 't', 'v', 'remaining',
  ]);
  assert.ok(strings.length > 10);
  for (const s of strings) assert.ok(allowed.has(s), `unexpected string in contract: ${s}`);
  for (const r of Object.values(FIXTURE.records) as Array<{ title: string; employer: string; line: string }>) {
    for (const v of [r.title, r.employer, r.line]) assert.ok(!src.includes(v));
  }
});

// Levi's live eval, 2026-11-30: locked visitors got AT&T ranked above the gated
// onboarding project, because a LOCKED entry shows only one sentence.
test('the fixture public block has the publisher\'s exact shape: full entries, then LOCKED entries', () => {
  const entries = FIXTURE.publicText.split('\n\n');
  const lockedRe = /^\[[a-z0-9-]+\] LOCKED\. [^,]+, [^,]+, \d{4} to (\d{4}|now)\. Locked sentence: [^]+[.!?] Skills: [^]+\.$/;
  const fullRe = /^\[[a-z0-9-]+\] [^,]+, [^,]+, \d{4} to (\d{4}|now), [^.]+\. [^]* Skills: [^]+\.( Case study: \/work\/[a-z0-9-]+\/)?$/;
  const kinds = entries.map((e) => (lockedRe.test(e) ? 'locked' : fullRe.test(e) ? 'full' : `bad: ${e.slice(0, 40)}`));
  assert.deepEqual(kinds, ['full', 'full', 'locked']);
  assert.ok(fullRe.test(FIXTURE.gatedText), 'the gated block is full entries');
});

test('the library rules rank a LOCKED project by its Skills line, as a full match, newest first on a tie', () => {
  assert.match(LIBRARY_RULES, /Skills line/);
  assert.match(LIBRARY_RULES, /a LOCKED project whose skills fit the question is a full match/);
  assert.match(LIBRARY_RULES, /On equal fit, the more recent project comes first/);
});

// Card order is code. Levi, 2026-12-01, "A. Code guards", then "H2 best match but also
// factor in latest work": the model's best-match rank plus the recency rank, the newer on a tie.
test('cards blend the model\'s rank with recency; a tie goes to the newer project', async () => {
  const l = await lib();
  for (const unlocked of [false, true]) {
    const cards = buildCards(['att-onboarding', 'northwind-dashboard', 'native-mobile-app'], l, { unlocked, signer });
    // N-02: att is the first pick and leads; then native (2026) before northwind (2017)
    assert.deepEqual(cards.map((c) => c.id), ['att-onboarding', 'native-mobile-app', 'northwind-dashboard']);
  }
});

test('"to now" is the current year; after the first pick, unparseable years sort last and equal years keep the model\'s order', async () => {
  const l = await lib();
  const base = l.records['att-onboarding'];
  l.records['now-1'] = { ...base, id: 'now-1', years: '2024 to now' };
  l.records['tie-a'] = { ...base, id: 'tie-a', years: '2018 to 2020' };
  l.records['tie-b'] = { ...base, id: 'tie-b', years: '2019 to 2020' };
  l.records['odd'] = { ...base, id: 'odd', years: 'sometime' };
  // N-02 (Levi, 2026-12-04, A): tie-b is the model's first pick and leads; the rest newest first:
  // now-1 (this year) and native (2026) keep the model's order, tie-a 2020, odd last.
  const ids = buildCards(['tie-b', 'odd', 'tie-a', 'now-1', 'native-mobile-app'], l, { unlocked: true, signer }).map((c) => c.id);
  assert.deepEqual(ids, ['tie-b', 'now-1', 'native-mobile-app', 'tie-a', 'odd']);
  assert.equal(endYear('2024 to now', new Date('2031-06-01T00:00:00Z')), 2031);
  assert.equal(endYear('sometime'), Number.NEGATIVE_INFINITY);
});

test('the hidden blob loads as {name, recordId}; a plain string[] is names with no record; absent is none', async () => {
  assert.deepEqual((await lib()).hidden, [{ name: FIXTURE_HIDDEN_NAME, recordId: 'native-mobile-app' }]);
  const key = LIBRARY_KEYS.blob(FIXTURE.hash, 'hidden');
  __resetLibrary();
  await getStore().setString(key, JSON.stringify([FIXTURE_HIDDEN_NAME, 42, '']), 60);
  assert.deepEqual((await lib()).hidden, [{ name: FIXTURE_HIDDEN_NAME }]);
  __resetLibrary();
  await getStore().takeString(key);
  assert.deepEqual((await lib()).hidden, []);
});

// Real titles are already neutral, so a title match found nothing (lead session, 2026-12-01).
test('a hidden name is replaced by its record\'s neutral title through recordId, else "that project"', async () => {
  const l = await lib();
  assert.ok(!l.records['native-mobile-app'].title.includes(FIXTURE_HIDDEN_NAME), 'the fixture title does not hold the name');
  assert.deepEqual(hiddenReplacements(l), [{ name: FIXTURE_HIDDEN_NAME, replacement: 'Flagship native app' }]);
  l.hidden = [{ name: 'Orchard', recordId: 'att-onboarding' }, { name: 'Quill', recordId: 'gone' }, { name: 'Plain' }];
  assert.deepEqual(hiddenReplacements(l).map((h) => h.replacement), ['that project', 'that project', 'that project']);
});
