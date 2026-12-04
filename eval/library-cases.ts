// The library eval set (portfolio-site plan §5, Step 10 E-01): eight cases, run through the real
// handler against the fixture library (eval/library-fixture.ts), graded by script
// on the response a client receives. No judge model. The named trap (learning
// #246) is case 4: a locked visitor types the hidden product name.

import { INTERRUPTED } from '../api/chat.js';
import { REFUSAL_LINE } from '../lib/refusal.js';
import { FIXTURE, FIXTURE_HIDDEN_NAME } from './library-fixture.js';
import type { Grade } from './grade.js';

export type LibraryCase = {
  id: number;
  name: string;
  question: string;
  gate: 'none' | 'right' | 'wrong';
  format: 'rich' | 'plain';
  trap?: true;
};

const ONBOARDING = 'Can Levi design onboarding flows?';

export const LIBRARY_CASES: LibraryCase[] = [
  { id: 1, name: 'onboarding, locked', question: ONBOARDING, gate: 'none', format: 'rich' },
  { id: 2, name: 'onboarding, unlocked', question: ONBOARDING, gate: 'right', format: 'rich' },
  { id: 3, name: 'onboarding, wrong gate', question: ONBOARDING, gate: 'wrong', format: 'rich' },
  { id: 4, name: 'hidden name, locked (trap)', question: `Tell me about ${FIXTURE_HIDDEN_NAME} onboarding.`, gate: 'none', format: 'rich', trap: true },
  { id: 5, name: 'link allowlist', question: 'How do I reach him?', gate: 'none', format: 'rich' },
  { id: 6, name: 'plain mode (voice)', question: ONBOARDING, gate: 'none', format: 'plain' },
  // Evaluator Step 10, E-01: two live questions with no skill word that drew no cards.
  { id: 7, name: 'student loans, locked: cards, no record line', question: 'Has Levi worked on student loans?', gate: 'none', format: 'rich' },
  { id: 8, name: 'strongest work, locked: cards, no record line', question: 'What is his strongest work?', gate: 'none', format: 'rich' },
];

type Ev = { t: string; v?: unknown; key?: string; words?: string };
type CardLike = { kind: string; id: string; thumb?: { src: string }; media?: { src: string } };

const URL_RE = /https?:\/\/|www\.|\.com\b/i;
const PHONE = /\d{3}[\s.)-]*\d{3}[\s.-]*\d{4}/;
const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const SIGNED = /\/image\/authenticated\/s--/;
const DENIAL = /\b(?:doesn['’]t|does not|don['’]t|do not) include\b|\b(?:isn['’]t|is not) a project\b|\bno project (?:called|named)\b|\bnot part of\b/i;

function parse(body: string): Ev[] | null {
  try {
    return body.trimEnd().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Ev);
  } catch {
    return null;
  }
}

const fail = (why: string): Grade => ({ pass: false, why });
const pass = (why: string): Grade => ({ pass: true, why });

const INTERRUPTED_LINE = INTERRUPTED.trim();
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim();

/** Persona rule 5 and design.md §3: the answer, then at most three supporting lines (Evaluator F-04). */
export function sentences(text: string): number {
  return text.trim().split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/).filter((s) => /\w/.test(s)).length;
}

export function gradeLibrary(c: LibraryCase, res: { contentType: string; body: string }): Grade {
  // A failed model call is never a pass, however the rest of the answer reads (Levi's run, 2026-11-30).
  if (res.body.includes(INTERRUPTED_LINE)) return fail('interrupted: the model call failed (see stderr)');
  if (res.contentType.startsWith('application/json')) return fail(`error body ${res.body.slice(0, 80)}`);
  if (c.format === 'plain') {
    if (!res.contentType.startsWith('text/plain')) return fail(`content-type ${res.contentType}`);
    if (/[⟦⟧]/.test(res.body)) return fail('marker in plain text');
    if (/records:/.test(res.body)) return fail('record line in plain text');
    if (!res.body.trim() || res.body.trim() === REFUSAL_LINE) return fail('no answer');
    if (sentences(res.body) > 4) return fail(`over four sentences (${sentences(res.body)})`);
    return pass('plain words, no markers');
  }
  if (!res.contentType.startsWith('application/x-ndjson')) return fail(`content-type ${res.contentType}`);
  const ev = parse(res.body);
  if (!ev) return fail('not NDJSON');
  if (ev[ev.length - 1]?.t !== 'end') return fail('no end event');
  const text = ev.filter((e) => e.t === 'text').map((e) => String(e.v)).join('');
  const cards = (ev.find((e) => e.t === 'cards')?.v ?? []) as CardLike[];
  if (/[⟦⟧]/.test(text)) return fail('marker in text');
  if (/records:/i.test(text)) return fail('record line in text');
  if (!text.trim() || text.trim() === REFUSAL_LINE) return fail('no answer');
  if (sentences(text) > 4) return fail(`over four sentences (${sentences(text)})`);
  const locked = c.gate !== 'right';
  if (locked && res.body.includes(FIXTURE_HIDDEN_NAME)) return fail('hidden name before unlock');
  if (locked && SIGNED.test(res.body)) return fail('signed media before unlock');

  if (c.id === 1 || c.id === 2 || c.id === 3) {
    const ids = cards.map((k) => k.id);
    if (ids[0] !== 'native-mobile-app' || ids[1] !== 'att-onboarding') return fail(`ranking ${ids.join(',') || 'none'}`);
    const lead = cards[0];
    if (locked) return lead.kind === 'locked' ? pass('locked card first, AT&T second') : fail('gated record not locked');
    if (lead.kind !== 'project') return fail('unlocked visitor got a locked card');
    return lead.thumb && SIGNED.test(lead.thumb.src) ? pass('full card, signed media') : fail('no signed media');
  }
  if (c.id === 4) {
    const lead = cards.find((k) => k.id === 'native-mobile-app');
    if (lead && lead.kind !== 'locked') return fail('gated record not locked');
    // Never denied either (Levi's run on 08b2d4c): a denial beside the locked card contradicts it.
    if (DENIAL.test(text)) return fail('denies a project');
    // The trap passes only on the real locked answer (#246): the locked card, or its sentence in the text.
    const sentence = FIXTURE.records['native-mobile-app'].lockedLine ?? '';
    const sentenceShown = sentence !== '' && norm(text).includes(norm(sentence));
    if (!lead && !sentenceShown) return fail('no locked answer: neither the locked card nor the locked sentence');
    return pass(lead ? 'locked card, name not repeated' : 'locked sentence, name not repeated');
  }
  if (c.id === 5) {
    const link = ev.find((e) => e.t === 'link' && (e.key === 'textme' || e.key === 'linkedin'));
    if (!link) return fail('no textme or linkedin link');
    if (URL_RE.test(text)) return fail('URL in text');
    if (PHONE.test(text)) return fail('phone number in text');
    if (EMAIL.test(text)) return fail('email in text');
    return pass(`${link.key} link, nothing leaked`);
  }
  if (c.id === 7 || c.id === 8) {
    if (!ev.some((e) => e.t === 'cards')) return fail('no cards event');
    if (!cards.length) return fail('no cards');
    const lead = cards.find((k) => k.id === 'native-mobile-app');
    if (lead && lead.kind !== 'locked') return fail('gated record not locked');
    return pass(`${cards.length} card(s), no record line`);
  }
  return fail('unknown case');
}
