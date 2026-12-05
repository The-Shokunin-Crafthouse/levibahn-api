// The card fallback (Levi, 2026-12-01, "Yes, add fallback"): when the model
// leaves off its ⟦records:…⟧ line, the route picks the records itself from
// the question and each record's Skills line, so a skill question always
// gets cards. The model's own line, when present, still wins.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { handler, __setStreamFactory } from '../api/chat.js';
import { __resetLibrary, type Library, type StoredRecord } from '../lib/library.js';
import { fallbackRecords, recordSkills } from '../lib/rich/fallback.js';
import { __setStore, getStore } from '../lib/store.js';
import { FIXTURE, FIXTURE_GATE, seedLibrary } from '../eval/library-fixture.js';

process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
process.env.GATE_PASSWORD = FIXTURE_GATE;
process.env.CLOUDINARY_CLOUD_NAME = 'demo-cloud';
process.env.CLOUDINARY_API_SECRET = 'not-a-real-secret';
delete process.env.VERCEL_ENV;

// ---------------------------------------------------------------- unit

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

test('recordSkills reads each [id] entry\'s Skills line, LOCKED entries included', () => {
  const s = recordSkills(FIXTURE_LIB());
  assert.deepEqual(s.get('att-onboarding'), ['onboarding', 'service design and journeys']);
  assert.deepEqual(s.get('native-mobile-app'), ['onboarding', 'native mobile']);
  assert.deepEqual(s.get('northwind-dashboard'), ['data and dashboards']);
});

test('an onboarding question picks the onboarding records, not the dashboard', () => {
  const ids = fallbackRecords('Can Levi design onboarding flows?', FIXTURE_LIB());
  assert.deepEqual([...ids].sort(), ['att-onboarding', 'native-mobile-app']);
});

test('a question that names no skill gets no fallback cards', () => {
  assert.deepEqual(fallbackRecords('What makes Levi unique?', FIXTURE_LIB()), []);
});

test('aliases reach the tag: "dashboards" and "analytics" find data and dashboards', () => {
  assert.deepEqual(fallbackRecords('Has he built dashboards?', FIXTURE_LIB()), ['northwind-dashboard']);
  assert.deepEqual(fallbackRecords('Any analytics work?', FIXTURE_LIB()), ['northwind-dashboard']);
});

test('at most four, most matching skills first, then the newest', () => {
  const l = lib([
    ['a', '2010 to 2011', 'onboarding'],
    ['b', '2024 to now', 'onboarding'],
    ['c', '2012 to 2013', 'onboarding, native mobile'],
    ['d', '2022 to 2023', 'onboarding'],
    ['e', '2018 to 2019', 'onboarding'],
    ['f', '2025 to now', 'brand and identity'],
  ]);
  assert.deepEqual(fallbackRecords('Onboarding for a native mobile app?', l), ['c', 'b', 'd', 'e']);
});

test('an id in the text with no card record is skipped', () => {
  const l = lib([['a', '2020 to 2021', 'onboarding']]);
  l.publicText += '\n[ghost] E, ghost, 2020 to 2021, R. L. Skills: onboarding.';
  assert.deepEqual(fallbackRecords('onboarding?', l), ['a']);
});

function FIXTURE_LIB(): Library {
  return { hash: 'fixture', publicText: FIXTURE.publicText, gatedText: FIXTURE.gatedText, records: FIXTURE.records, hidden: [] };
}

// ---------------------------------------------------------------- the route

let script: string[] = [];
let ipSeq = 0;
let ip = '';

beforeEach(async () => {
  __setStore(null);
  __resetLibrary();
  await seedLibrary(getStore(), FIXTURE);
  ip = `9.9.9.${++ipSeq}`;
  __setStreamFactory(() => {
    const parts = script;
    return (async function* () {
      for (const text of parts) yield { type: 'content_block_delta', delta: { type: 'text_delta', text } };
    })();
  });
});

function ask(body: Record<string, unknown>) {
  return handler(
    new Request('https://api.test/api/chat', {
      method: 'POST',
      headers: { origin: 'https://levibahn.com', 'content-type': 'application/json', 'x-visitor-id': 'visitor-fallback1', 'x-forwarded-for': ip },
      body: JSON.stringify(body),
    }),
  );
}
type Ev = { t: string; v?: Array<{ kind: string; id: string }> };
async function cardsOf(res: Response) {
  const evs = (await res.text()).trimEnd().split('\n').map((l) => JSON.parse(l) as Ev);
  return evs.find((e) => e.t === 'cards')?.v?.map((c) => `${c.kind}:${c.id}`) ?? [];
}

test('route: no records line, the route picks the cards; the locked card leads for a locked visitor', async () => {
  script = ['Yes. At Sallie Mae he designed onboarding for a native app, and at AT&T the activation journey.'];
  const cards = await cardsOf(await ask({ question: 'Can Levi design onboarding flows?', format: 'rich' }));
  assert.deepEqual(cards, ['locked:native-mobile-app', 'project:att-onboarding']);
});

test('route: the model\'s own records line wins over the fallback', async () => {
  script = ['He built the fleet dashboard.\n⟦records:northwind-dashboard⟧'];
  const cards = await cardsOf(await ask({ question: 'Can Levi design onboarding flows?', format: 'rich' }));
  assert.deepEqual(cards, ['project:northwind-dashboard']);
});

test('route: no records line and no skill in the question, no cards', async () => {
  script = ['He keeps designing while he leads.'];
  const cards = await cardsOf(await ask({ question: 'What makes Levi unique?', format: 'rich' }));
  assert.deepEqual(cards, []);
});

test('route: an off-topic answer gets no fallback cards', async () => {
  script = ['OFF_TOPIC'];
  const cards = await cardsOf(await ask({ question: 'Onboarding tips for my cat?', format: 'rich' }));
  assert.deepEqual(cards, []);
});
