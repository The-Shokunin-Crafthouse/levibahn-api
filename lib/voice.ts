// Voice caps and the monthly ceiling (spec 65 §6 and its 2026-11-14 b amendment).
// Counted at minting, from the worst case: every minted second is assumed spoken.

import type { CounterStore } from './store.js';
import { utcDayKey } from './limits.js';

function envInt(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isInteger(v) && v > 0 ? v : fallback;
}

export const VOICE = {
  /** Longest a session stays open. The browser closes it here; the token outlives it by the grace. */
  maxSeconds: 180,
  tokenGraceSeconds: 30,
  /** Sessions per visitor, IP and site per UTC day. Spec 65 §6, ASSUMED numbers, Levi's call. */
  perVisitorPerDay: envInt('VOICE_PER_VISITOR_PER_DAY', 2),
  perIpPerDay: envInt('VOICE_PER_IP_PER_DAY', 4),
  sitePerDay: envInt('VOICE_SITE_PER_DAY', 20),
  /** $10 a month at $0.08 a minute = 125 minutes. The xAI console's $10 limit is the second brake. */
  monthlyCeilingSeconds: envInt('VOICE_MONTHLY_CEILING_SECONDS', 7500),
  /** Built-in xAI voice. Spec 65 picked "Liora", which the realtime voice list does not carry. */
  voice: process.env.XAI_VOICE ?? 'eve',
  model: process.env.XAI_VOICE_MODEL ?? 'grok-voice-3.0',
} as const;

const DAY = 60 * 60 * 24;
const MONTH = DAY * 32;

export type VoiceVerdict = { ok: true } | { ok: false; reason: 'visitor' | 'ip' | 'site' | 'ceiling' };

export function voiceKeys(visitorId: string, ip: string, now = new Date()) {
  const day = utcDayKey(now);
  return {
    visitor: `voice:v:${day}:${visitorId}`,
    ip: `voice:ip:${day}:${ip}`,
    site: `voice:site:${day}`,
    month: `voice:seconds:${now.toISOString().slice(0, 7)}`,
  };
}

export const sessionSeconds = () => VOICE.maxSeconds + VOICE.tokenGraceSeconds;

/** Reserve one session. Every counter goes up, and all come back down if any limit is passed. */
export async function reserveVoice(store: CounterStore, visitorId: string, ip: string, now = new Date()): Promise<VoiceVerdict> {
  const k = voiceKeys(visitorId, ip, now);
  const [v, i, s] = await Promise.all([store.incr(k.visitor, DAY), store.incr(k.ip, DAY), store.incr(k.site, DAY)]);
  let over: 'visitor' | 'ip' | 'site' | 'ceiling' | null =
    v > VOICE.perVisitorPerDay ? 'visitor' : i > VOICE.perIpPerDay ? 'ip' : s > VOICE.sitePerDay ? 'site' : null;
  if (!over) {
    const spent = await store.get(k.month);
    if (spent + sessionSeconds() > VOICE.monthlyCeilingSeconds) over = 'ceiling';
  }
  if (over) {
    await Promise.all([store.decr(k.visitor), store.decr(k.ip), store.decr(k.site)]);
    return { ok: false, reason: over };
  }
  await store.incrBy(k.month, sessionSeconds(), MONTH);
  return { ok: true };
}

export async function refundVoice(store: CounterStore, visitorId: string, ip: string, now = new Date()) {
  const k = voiceKeys(visitorId, ip, now);
  await Promise.all([store.decr(k.visitor), store.decr(k.ip), store.decr(k.site)]);
  await store.incrBy(k.month, -sessionSeconds(), MONTH);
}

/** One session start per IP per minute. */
export async function voiceBurst(store: CounterStore, ip: string, now = new Date()): Promise<boolean> {
  return (await store.incr(`voice:burst:${now.toISOString().slice(0, 16)}:${ip}`, 60)) <= 1;
}
