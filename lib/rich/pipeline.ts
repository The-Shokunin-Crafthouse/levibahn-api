// TRIAL (plan §3.7b): model stream -> RefusalGate -> MarkerScanner -> encoder.
// Everything before the encoder is shared, so the two arms differ only in the
// bytes each event becomes.

import Anthropic from '@anthropic-ai/sdk';
import { CHAT_MODEL, MAX_ANSWER_TOKENS } from '../caps.js';
import { SYSTEM_PROMPT, wrapQuestion } from '../persona.js';
import { RefusalGate } from '../refusal.js';
import { encoderFor, type Arm } from './encode.js';
import { buildCards, buildLink } from './fixture.js';
import { MarkerScanner } from './markers.js';

type StreamEvent = { type: string; delta?: { type: string; text?: string } };

/** The trial's one prompt addition, identical in both arms. */
export const RICH_RULES = `
RICH ANSWER FORMAT (trial)
- Write links as ⟦key|words⟧. Keys: textme, linkedin, or page:/work/<slug>/. Never write a URL.
- End with one last line ⟦records:id1,id2⟧ naming the projects that prove the answer, best match first.
- Record ids you may name: att (AT&T Mix n Match buy flow, public), native-mobile-app (a flagship native app at a national student lender, onboarding by life stage).`;

export function richParams(question: string): Anthropic.MessageStreamParams {
  return {
    model: CHAT_MODEL,
    max_tokens: MAX_ANSWER_TOKENS,
    thinking: { type: 'disabled' },
    system: [{ type: 'text', text: SYSTEM_PROMPT + '\n' + RICH_RULES, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: wrapQuestion(question) }],
  };
}

export async function* richLines(
  stream: AsyncIterable<StreamEvent>,
  arm: Arm,
  opts: { unlocked: boolean; remaining: number },
): AsyncGenerator<string> {
  const enc = encoderFor(arm);
  const gate = new RefusalGate();
  const scan = new MarkerScanner();
  let records: string[] = [];
  const emit = function* (text: string) {
    for (const p of scan.push(text)) {
      if (p.t === 'text') yield enc.text(p.v);
      else if (p.t === 'link') {
        const l = buildLink(p.key, p.words);
        yield l ? enc.link(l) : enc.text(p.words); // a key outside the allowlist becomes its words
      } else records = p.ids;
    }
  };
  for await (const ev of stream) {
    if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
      yield* emit(gate.push(ev.delta.text));
      if (gate.closed) break;
    }
  }
  yield* emit(gate.end());
  scan.end();
  const cards = buildCards(records, opts.unlocked);
  if (cards.length) yield enc.cards(cards);
  yield enc.end(opts.remaining);
}
