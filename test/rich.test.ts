// TRIAL (plan §3.7b). Both arms carry the same components from one model stream.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CatalogConfig, validatePayload } from '@a2ui/agent';
import { CATALOG_ID } from '../lib/rich/encode.js';
import { MarkerScanner } from '../lib/rich/markers.js';
import { richLines } from '../lib/rich/pipeline.js';

const catalog = CatalogConfig.fromPath(new URL('../lib/rich/catalog.json', import.meta.url).pathname).catalog;

// The onboarding fixture answer: one project card with media, one locked card, one link.
const FIXTURE_CHUNKS = [
  'Yes. Onboarding is one of the strongest threads in his work. At Sallie Mae he designed persona-aware ',
  "onboarding for the flagship app, and the activation phase of AT&T's wireless journey. To talk it through, ⟦text",
  'me|text Levi⟧ or find him on ⟦linkedin|LinkedIn⟧.\n⟦records:native-mobile-app,att⟧',
];

async function* model(chunks: string[]) {
  for (const text of chunks) yield { type: 'content_block_delta', delta: { type: 'text_delta', text } };
}

async function collect(arm: 'P' | 'A') {
  const out: unknown[] = [];
  for await (const l of richLines(model(FIXTURE_CHUNKS), arm, { unlocked: false, remaining: 5 })) out.push(JSON.parse(l));
  return out as Array<{ t: string; v?: unknown }>;
}

test('scanner holds a split marker and drops an unclosed one', () => {
  const s = new MarkerScanner();
  assert.deepEqual(s.push('a ⟦text'), [{ t: 'text', v: 'a ' }]);
  assert.deepEqual(s.push('me|text Levi⟧ b'), [{ t: 'link', key: 'textme', words: 'text Levi' }, { t: 'text', v: ' b' }]);
  assert.deepEqual(s.push('⟦records:x'), []);
  assert.deepEqual(s.end(), []);
});

test('both arms send the same text, byte for byte', async () => {
  const text = (ev: Array<{ t: string; v?: unknown }>) => ev.filter((e) => e.t === 'text').map((e) => e.v).join('');
  assert.equal(text(await collect('P')), text(await collect('A')));
});

test('arm P: link, cards (locked first, then project with media), end', async () => {
  const ev = await collect('P');
  assert.deepEqual(ev.map((e) => e.t).filter((t) => t !== 'text'), ['link', 'link', 'cards', 'end']);
  const cards = ev.find((e) => e.t === 'cards')!.v as Array<{ kind: string; thumb?: unknown }>;
  assert.deepEqual(cards.map((c) => c.kind), ['locked', 'project']);
  assert.ok(cards[1].thumb);
  assert.ok(!JSON.stringify(cards[0]).includes('Sallie Mae'), 'a locked card never names the employer');
});

test('arm A: every A2UI message validates against the custom catalog and never the basic one', async () => {
  const ev = await collect('A');
  const a2ui = ev.filter((e) => e.t === 'a2ui');
  assert.equal(a2ui.length, 3);
  for (const e of a2ui) {
    validatePayload([catalog], e.v);
    assert.ok(!JSON.stringify(e.v).includes('/basic/'));
    assert.equal((e.v as Array<{ createSurface: { catalogId: string } }>)[0].createSurface.catalogId, CATALOG_ID);
  }
  assert.ok(!JSON.stringify(a2ui).includes('Sallie Mae'));
});

test('a basic-catalog component is rejected', () => {
  assert.throws(() =>
    validatePayload([catalog], [{ version: '1.0', createSurface: { surfaceId: 's', catalogId: CATALOG_ID, components: [{ id: 'root', component: 'Column', children: [] }] } }]),
  );
});

