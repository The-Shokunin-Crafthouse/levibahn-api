// The one request /api/chat sends to the model. The eval builds its calls from
// this too, so what is graded is what ships.

import type Anthropic from '@anthropic-ai/sdk';
import { CHAT_MODEL, MAX_ANSWER_TOKENS } from './caps.js';
import { cleanQuestion, cleanText } from './clean.js';
import { libraryBlocks, type Library } from './library.js';
import { SYSTEM_PROMPT, wrapQuestion } from './persona.js';

/** A voice session's previous turn. Client-supplied, so it is visitor text, never a model turn. */
export type Previous = { question: string; answer: string };
export const MAX_PREVIOUS_ANSWER_CHARS = 1200;

/** Spec 60 amendment 2026-11-30: a spoken follow-up carries the turn before it
 * inside the same <question> tags (rule 9 treats all of it as the visitor's). */
function questionText(question: string, previous?: Previous): string {
  const q = cleanQuestion(question);
  if (!previous) return q;
  const pq = cleanQuestion(previous.question);
  const pa = cleanText(previous.answer, MAX_PREVIOUS_ANSWER_CHARS);
  return `Earlier in this voice conversation I asked: "${pq}" and the answer was: "${pa}". My follow-up question: ${q}`;
}

/** What the request knows about the library: the published library, if any, and the gate check's result. */
export type LibraryContext = { library: Library | null; unlocked: boolean };

/**
 * Prompt order (plan §3.11, learning #310): persona and facts, the public
 * library, then the gated block last. Each block carries its own cache
 * breakpoint, so locked and unlocked visitors share the cached prefix. The
 * format a client asks for never changes the request.
 */
function systemBlocks(ctx?: LibraryContext): Anthropic.TextBlockParam[] {
  const blocks: Anthropic.TextBlockParam[] = [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }];
  if (!ctx?.library) return blocks;
  for (const text of libraryBlocks(ctx.library, ctx.unlocked)) {
    blocks.push({ type: 'text', text, cache_control: { type: 'ephemeral' } });
  }
  return blocks;
}

export function chatParams(question: string, previous?: Previous, ctx?: LibraryContext): Anthropic.MessageStreamParams {
  return {
    model: CHAT_MODEL,
    max_tokens: MAX_ANSWER_TOKENS,
    // Off, so the whole ceiling goes to the answer. With thinking on, the trap
    // case spent all 450 tokens thinking and returned no text (eval, 2026-10-31).
    thinking: { type: 'disabled' },
    // System prompt first and unchanged per call, so the prompt cache hits (ADR-122, #187, #310).
    system: systemBlocks(ctx),
    // Cleaning is idempotent, so a question the handler already cleaned is unchanged.
    messages: [{ role: 'user', content: wrapQuestion(questionText(question, previous)) }],
  };
}
