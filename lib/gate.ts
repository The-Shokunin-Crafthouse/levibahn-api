// The gate check (portfolio-site spec 60 amendment 2026-10-31 item 2, plan §3.6).
// `gate` is compared with GATE_PASSWORD in constant time. A wrong, missing or
// malformed gate answers as locked with no error, so an answer never confirms a
// password. GATE_PASSWORD is a Sensitive Vercel variable; it is never logged.

import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest();

export function gateOpen(gate: unknown): boolean {
  const secret = process.env.GATE_PASSWORD;
  if (!secret || typeof gate !== 'string' || !gate) return false;
  // Equal-length digests, so the comparison time says nothing about the length either.
  return timingSafeEqual(digest(gate), digest(secret));
}
