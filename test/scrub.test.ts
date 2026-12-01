// The hidden-name scrub (Levi, 2026-12-01, "A. Code guards"): for a locked visitor,
// every whole-word, case-insensitive hidden name in the answer becomes the record's
// neutral title, or "that project". Names split across deltas are still caught.
// The only name here is the fixture's invented "Lumen".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HiddenScrubber, scrubAll } from '../lib/rich/scrub.js';

const NAMES = [{ name: 'Lumen', replacement: 'Flagship native app' }, { name: 'Orchard Pay', replacement: 'that project' }];
const run = (chunks: string[]) => {
  const s = new HiddenScrubber(NAMES);
  return chunks.map((c) => s.push(c)).join('') + s.end();
};

test('a whole-word name is replaced, whatever its case', () => {
  assert.equal(run(['Tell me about LUMEN onboarding and lumen.']), 'Tell me about Flagship native app onboarding and Flagship native app.');
});

test('a name split across deltas is still caught', () => {
  assert.equal(run(['About Lu', 'm', 'en onboarding']), 'About Flagship native app onboarding');
  assert.equal(run(['Orchard ', 'Pay launched']), 'that project launched');
});

test('a name inside a longer word is left alone', () => {
  assert.equal(run(['Luminous and Lumens, not ', 'xLumen']), 'Luminous and Lumens, not xLumen');
});

test('a name at the very end of the stream is caught', () => {
  assert.equal(run(['It was Lum', 'en']), 'It was Flagship native app');
});

test('text is held back by no more than the longest name', () => {
  const s = new HiddenScrubber(NAMES);
  const out = s.push('a'.repeat(50));
  assert.ok(out.length >= 50 - 'Orchard Pay'.length);
});

test('no names: text passes through untouched and at once', () => {
  const s = new HiddenScrubber([]);
  assert.equal(s.push('Lumen '), 'Lumen ');
  assert.equal(s.end(), '');
});

test('scrubAll does a whole string, for link words', () => {
  assert.equal(scrubAll('the Lumen study', NAMES), 'the Flagship native app study');
});
