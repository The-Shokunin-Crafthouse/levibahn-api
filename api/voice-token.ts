// POST /api/voice-token
// Mints a short-lived xAI realtime client secret for one voice session (spec 65 §6).
// 200 { secret, expiresAt, maxSeconds, voice, model }
// 429 { reason, message } when a cap, the monthly ceiling or the burst limit is hit.
// 403 for an Origin outside the allowlist. 503 when the key or the store is missing.
//
// The xAI key is read from the environment and never logged or echoed. The browser
// opens the socket itself with the secret; this route never sees audio or text.

import { clientIp, json, originAllowed, preflight, visitorId } from '../lib/http.js';
import { adapt } from '../lib/node-adapter.js';
import { getStore, storeIsDurable } from '../lib/store.js';
import { VOICE, refundVoice, reserveVoice, sessionSeconds, voiceBurst } from '../lib/voice.js';

export const VOICE_BLOCKED_MESSAGE: Record<'visitor' | 'ip' | 'site' | 'ceiling' | 'burst', string> = {
  visitor: 'Voice is out for today. You can still type.',
  ip: 'Voice is out for today on this network. You can still type.',
  site: 'Voice is out for today. You can still type.',
  ceiling: 'Voice is out for this month. You can still type.',
  burst: 'Voice needs a moment. Try again in a minute.',
};

type Minted = { value: string; expires_at: number };
type Mint = (seconds: number) => Promise<Minted>;

async function mintFromXai(seconds: number): Promise<Minted> {
  const res = await fetch('https://api.x.ai/v1/realtime/client_secrets', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.XAI_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ expires_after: { seconds } }),
  });
  if (!res.ok) throw new Error(`xai ${res.status}`);
  const body = (await res.json()) as Partial<Minted>;
  if (typeof body.value !== 'string') throw new Error('xai shape');
  return { value: body.value, expires_at: Number(body.expires_at ?? 0) };
}

let mint: Mint = mintFromXai;

/** Test seam: replace the xAI call. */
export function __setMint(f: Mint | null) {
  mint = f ?? mintFromXai;
}

export async function handler(request: Request): Promise<Response> {
  if (!originAllowed(request)) return json(request, { error: 'origin' }, 403);
  if (request.method === 'OPTIONS') return preflight(request);
  if (request.method !== 'POST') return json(request, { error: 'method' }, 405);

  if (!process.env.XAI_API_KEY) return json(request, { error: 'not-configured' }, 503);
  if (process.env.VERCEL_ENV === 'production' && !storeIsDurable()) return json(request, { error: 'no-store' }, 503);

  const vid = visitorId(request);
  if (!vid) return json(request, { error: 'visitor-id' }, 400);

  const store = getStore();
  const ip = clientIp(request);
  if (!(await voiceBurst(store, ip))) return json(request, { reason: 'burst', message: VOICE_BLOCKED_MESSAGE.burst }, 429);

  const verdict = await reserveVoice(store, vid, ip);
  if (!verdict.ok) return json(request, { reason: verdict.reason, message: VOICE_BLOCKED_MESSAGE[verdict.reason] }, 429);

  let minted: Minted;
  try {
    minted = await mint(sessionSeconds());
  } catch {
    await refundVoice(store, vid, ip);
    return json(request, { error: 'upstream' }, 502);
  }

  return json(
    request,
    {
      secret: minted.value,
      expiresAt: minted.expires_at,
      maxSeconds: VOICE.maxSeconds,
      voice: VOICE.voice,
      model: VOICE.model,
    },
    200,
    { 'cache-control': 'no-store' },
  );
}

export default adapt(handler);
