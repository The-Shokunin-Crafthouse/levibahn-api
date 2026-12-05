// The free re-answer (portfolio-site plan §3.7c, Levi: "It's free"). Per visitor
// the server keeps a hash of the last question and whether its answer held a
// locked card, in the caps store with the same UTC-day expiry. A right gate,
// `reanswer: true`, the same question and a locked last answer spend no
// question, once: the record is taken with GETDEL, so two requests never both
// get it. Burst, the IP and site caps and the $20 stop still apply.

import { createHash } from 'node:crypto';
import { utcDayKey } from './limits.js';
import type { CounterStore } from './store.js';

const DAY_SECONDS = 60 * 60 * 24;

export function questionHash(question: string): string {
  return createHash('sha256').update(question, 'utf8').digest('hex').slice(0, 32);
}

export function lastKey(visitorId: string, now = new Date()): string {
  return `chat:last:${utcDayKey(now)}:${visitorId}`;
}

/** Remember the answer just sent. Called once per answered question. */
export async function recordLast(store: CounterStore, visitorId: string, qhash: string, locked: boolean, now = new Date()) {
  await store.setString(lastKey(visitorId, now), `${qhash}:${locked ? 'locked' : 'open'}`, DAY_SECONDS);
}

/** True, once, when the visitor's last answer was this question with a locked card. Consumes the record. */
export async function takeFree(store: CounterStore, visitorId: string, qhash: string, now = new Date()): Promise<boolean> {
  const last = await store.takeString(lastKey(visitorId, now));
  return last === `${qhash}:locked`;
}
