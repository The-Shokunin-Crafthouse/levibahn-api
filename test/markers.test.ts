// Marker hold-back (plan §3.7): the model writes links as ⟦key|words⟧ and one
// last line ⟦records:id1,id2⟧. The scanner holds marker text the way
// RefusalGate holds OFF_TOPIC, so a visitor never sees a bracket.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MarkerScanner, MAX_MARKER_CHARS, plainText } from '../lib/rich/markers.js';

const run = (chunks: string[]) => {
  const s = new MarkerScanner();
  return [...chunks.flatMap((c) => s.push(c)), ...s.end()];
};

test('text with no marker passes through as it arrives', () => {
  const s = new MarkerScanner();
  assert.deepEqual(s.push('Levi '), [{ t: 'text', v: 'Levi ' }]);
  assert.deepEqual(s.push('led it.'), [{ t: 'text', v: 'led it.' }]);
  assert.deepEqual(s.end(), []);
});

test('a marker split across chunks is held until it closes', () => {
  const s = new MarkerScanner();
  assert.deepEqual(s.push('To talk, ⟦text'), [{ t: 'text', v: 'To talk, ' }]);
  assert.deepEqual(s.push('me|text Le'), []);
  assert.deepEqual(s.push('vi⟧ today.'), [
    { t: 'link', key: 'textme', words: 'text Levi' },
    { t: 'text', v: ' today.' },
  ]);
});

test('the record line is parsed, and the line break before it is dropped', () => {
  assert.deepEqual(run(['He did.\n', '⟦records:a-1, b-2 ,⟧']), [
    { t: 'text', v: 'He did.' },
    { t: 'records', ids: ['a-1', 'b-2'] },
  ]);
});

test('a held line break is released when more text follows', () => {
  assert.deepEqual(run(['One.\n', 'Two.']), [
    { t: 'text', v: 'One.' },
    { t: 'text', v: '\nTwo.' },
  ]);
});

test('a trailing line break with nothing after it is still sent', () => {
  assert.deepEqual(run(['One.\n']), [
    { t: 'text', v: 'One.' },
    { t: 'text', v: '\n' },
  ]);
});

test('an unclosed marker at the end of the stream is dropped, never shown', () => {
  assert.deepEqual(run(['Done. ', '⟦records:x,y']), [{ t: 'text', v: 'Done. ' }]);
});

test('a bracket that never closes within the cap is released as text', () => {
  const long = '⟦' + 'x'.repeat(MAX_MARKER_CHARS + 5);
  const parts = run([long]);
  assert.equal(parts.map((p) => (p.t === 'text' ? p.v : '')).join(''), long);
});

test('a malformed marker is dropped', () => {
  assert.deepEqual(run(['a ⟦nobar⟧ b']), [
    { t: 'text', v: 'a ' },
    { t: 'text', v: ' b' },
  ]);
});

test('plainText gives what the no-format path sends: link words, no record line', () => {
  assert.equal(
    plainText('Yes. ⟦textme|Text Levi⟧ or ⟦linkedin|LinkedIn⟧.\n⟦records:native-mobile-app,att-onboarding⟧'),
    'Yes. Text Levi or LinkedIn.',
  );
});

// Levi's re-run, case 2: no cards. Entries show ids in square brackets, so a
// record line may carry them that way; ids are cleaned before lookup.
test('record ids are cleaned of brackets, quotes and case', () => {
  assert.deepEqual(run(['⟦records:[Native-Mobile-App], "att-onboarding" ,⟧']), [
    { t: 'records', ids: ['native-mobile-app', 'att-onboarding'] },
  ]);
});

// Levi's hiring-manager re-test, 2026-12-01: a live answer ended on the line
// "<records:exclusive-racing-club,att-omnichannel,everywear>". The model wrote the
// record line in plain angle brackets, so the visitor read it and the cards came
// from the fallback. That form is now read as the record line too.
test('a record line in plain angle brackets is read as the record line, never shown', () => {
  assert.deepEqual(run(['He did.\n\n', '<records:att-omnichannel,everywear>']), [
    { t: 'text', v: 'He did.' },
    { t: 'records', ids: ['att-omnichannel', 'everywear'] },
  ]);
});

test('an angle-bracket record line split across chunks is still held', () => {
  assert.deepEqual(run(['Yes.\n<rec', 'ords:a-1', ',b-2>']), [
    { t: 'text', v: 'Yes.' },
    { t: 'records', ids: ['a-1', 'b-2'] },
  ]);
});

test('an ordinary less-than sign still passes as text', () => {
  assert.equal(plainText('LCP < 2.5s and CLS <0.1, he said.'), 'LCP < 2.5s and CLS <0.1, he said.');
  assert.equal(plainText('ends on <'), 'ends on <');
});
