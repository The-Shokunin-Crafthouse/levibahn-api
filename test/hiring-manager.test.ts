// Levi's hiring-manager test of SmartyPants, 2026-11-30 (decisions.md item 60):
// four questions for a Director of Product Design role at a voice AI company.
// These pin the prompt and fact changes that test called for.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOCS } from '../lib/docs.js';
import { FACTS } from '../lib/facts.js';
import { SYSTEM_PROMPT } from '../lib/persona.js';

test('rule 2 leads with the closest work and keeps "the facts" out of an experience answer', () => {
  assert.match(SYSTEM_PROMPT, /lead with the closest work he has done/);
  assert.match(SYSTEM_PROMPT, /never use the words "the facts"/);
  assert.match(SYSTEM_PROMPT, /Never volunteer a gap the visitor did not ask about/);
  // Rule 10 keeps its wording: the defamation eval grades it (eval/grade.ts, facts-gap).
  assert.match(SYSTEM_PROMPT, /If asked to confirm one, say the facts do not cover that/);
});

test('rule 8 gives both contact links together', () => {
  assert.match(SYSTEM_PROMPT, /give both links/);
});

test('the facts name SmartyPants as his own conversational design work', () => {
  assert.match(FACTS, /SMARTYPANTS/);
  assert.match(FACTS, /his own conversational design work/);
  assert.match(FACTS, /six questions a day/);
});

test('the studio reads as a side practice, never his full-time job', () => {
  assert.match(FACTS, /It is not his full-time job/);
  assert.doesNotMatch(FACTS, /solo studio where AI agents do the production work/);
});

test('hands-on answers start from career work, and the Sallie Mae line is his own', () => {
  assert.match(FACTS, /sketches that set direction for the team/);
  assert.match(SYSTEM_PROMPT, /answer from his career work first/);
});

test('the AT&T agent tooling is a story with no invented result', () => {
  assert.match(FACTS, /swivel between multiple systems/);
  assert.match(FACTS, /All agents used it/);
  assert.match(FACTS, /No result figures are public/);
});

test('his question for hiring managers is his to ask, never the visitor\'s homework', () => {
  assert.match(FACTS, /never tell the visitor to ask it/);
  assert.doesNotMatch(FACTS, /His closing question to hiring managers/);
});

test('Duel Investment is spelled as Levi spells it', () => {
  assert.match(FACTS, /Duel Investment/);
  assert.doesNotMatch(FACTS, /dual investment/);
});

test('no rule is added past 10, and no dash characters enter the facts', () => {
  assert.doesNotMatch(SYSTEM_PROMPT, /^11\./m);
  assert.doesNotMatch(FACTS, /[–—]/);
});

// Levi, 2026-12-01, "B": the B2B line is softened, so a B2B hiring manager is not turned away.
test('the positioning no longer says he avoids B2B work', () => {
  assert.doesNotMatch(DOCS, /B2B-only or internal-tooling/);
  assert.match(DOCS, /including B2B products that serve customers/);
});

// Re-test, 2026-12-01: the model repeated rule 2's sample sentence word for word, once unasked.
test('rule 2 carries no sample sentence for the model to repeat', () => {
  assert.doesNotMatch(SYSTEM_PROMPT, /This site has no shipped voice product of his/);
  assert.match(SYSTEM_PROMPT, /only when the visitor asked about that kind of work/);
});

// Levi, 2026-12-03, on the hands-on answer still grading B: "i already wrote a whole
// list of stuff i designed at AT&T, earlier i design everything in my portfolio, all
// the work from Sony Music and everywear". The library held it; the facts never pointed at it.
test('the hands-on facts name his own design work at AT&T, EveryWear and Sony Music', () => {
  assert.match(FACTS, /At Sony Music and EveryWear he designed all of the work himself/);
  assert.match(FACTS, /Mix and Match/);
  assert.match(FACTS, /DIRECTV NOW buy flow/);
  assert.match(FACTS, /Year in Review/);
  assert.match(SYSTEM_PROMPT, /name at least two things he designed himself/);
});
