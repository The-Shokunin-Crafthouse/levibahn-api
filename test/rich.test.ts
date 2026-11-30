// The rich stream (plan §3.7): markers held back, cards built on the server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MarkerScanner } from '../lib/rich/markers.js';
import { richLines } from '../lib/rich/pipeline.js';

// The onboarding fixture answer: one project card with media, one locked card, one link.
const FIXTURE_CHUNKS = [
  'Yes. Onboarding is one of the strongest threads in his work. At Sallie Mae he designed persona-aware ',
  "onboarding for the flagship app, and the activation phase of AT&T's wireless journey. To talk it through, ⟦text",
  'me|text Levi⟧ or find him on ⟦linkedin|LinkedIn⟧.\n⟦records:native-mobile-app,att⟧',
];

async function* model(chunks: string[]) {
  for (const text of chunks) yield { type: 'content_block_delta', delta: { type: 'text_delta', text } };
}

async function collect() {
  const out: unknown[] = [];
  for await (const l of richLines(model(FIXTURE_CHUNKS), { unlocked: false, remaining: 5 })) out.push(JSON.parse(l));
  return out as Array<{ t: string; v?: unknown }>;
}

test('scanner holds a split marker and drops an unclosed one', () => {
  const s = new MarkerScanner();
  assert.deepEqual(s.push('a ⟦text'), [{ t: 'text', v: 'a ' }]);
  assert.deepEqual(s.push('me|text Levi⟧ b'), [{ t: 'link', key: 'textme', words: 'text Levi' }, { t: 'text', v: ' b' }]);
  assert.deepEqual(s.push('⟦records:x'), []);
  assert.deepEqual(s.end(), []);
});


test('link, link, cards (locked first, then project with media), end', async () => {
  const ev = await collect();
  assert.deepEqual(ev.map((e) => e.t).filter((t) => t !== 'text'), ['link', 'link', 'cards', 'end']);
  const cards = ev.find((e) => e.t === 'cards')!.v as Array<{ kind: string; thumb?: unknown }>;
  assert.deepEqual(cards.map((c) => c.kind), ['locked', 'project']);
  assert.ok(cards[1].thumb);
  assert.ok(!JSON.stringify(cards[0]).includes('Sallie Mae'), 'a locked card never names the employer');
});



