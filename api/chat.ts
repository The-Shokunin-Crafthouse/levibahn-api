// POST /api/chat  { question: string, hp_7f?: string, previous?, gate?: string, format?: "rich", reanswer?: true }
// Streams the answer as plain text. With format "rich" it streams NDJSON events
// instead (lib/rich/contract.ts): text and link while the answer streams, one
// cards event after the text, then end. Header x-chat-remaining carries the visitor's
// remaining questions for the day. 429 with { reason, message } when a cap or the
// burst limit is hit. 403 for an Origin outside the allowlist.
//
// The Anthropic key is read from the environment and never logged or echoed.

import Anthropic from '@anthropic-ai/sdk';
import { cleanQuestion } from '../lib/clean.js';
import { clientIp, corsHeaders, json, originAllowed, preflight, visitorId } from '../lib/http.js';
import { gateOpen } from '../lib/gate.js';
import { hiddenReplacements, loadLibrary, namedLockedRecord } from '../lib/library.js';
import { burst, refund, refundFree, reserve, reserveFree } from '../lib/limits.js';
import { adapt } from '../lib/node-adapter.js';
import { chatParams, type Previous } from '../lib/params.js';
import { questionHash, recordLast, takeFree } from '../lib/reanswer.js';
import { RefusalGate } from '../lib/refusal.js';
import { buildCards, buildLink, envSigner } from '../lib/rich/build.js';
import { fallbackRecords, namedRecords } from '../lib/rich/fallback.js';
import { plainLinkWords } from '../lib/rich/markers.js';
import type { RichEvent } from '../lib/rich/contract.js';
import { MarkerScanner, type ScanPart } from '../lib/rich/markers.js';
import { HiddenScrubber, mentions, scrubAll } from '../lib/rich/scrub.js';
import { getStore, storeIsDurable } from '../lib/store.js';

export const config = { supportsResponseStreaming: true };

export const CAP_MESSAGE: Record<'visitor' | 'ip' | 'site', string> = {
  visitor: "That's the six questions this assistant answers per day. Levi would rather continue in person: use the link below.",
  ip: 'This network has used its questions for today. The link below reaches Levi directly.',
  site: "The site's question budget is spent for today. The link below reaches Levi directly.",
};

/** Too fast, or a filled honeypot. A bot sees the same answer as a fast human (spec 60 §10). */
export const BURST_BODY = { reason: 'burst', message: 'SmartyPants needs a moment. Try again in a minute.' } as const;

/** Sent in-band when the model call fails after the status line. The eval fails any answer holding it. */
export const INTERRUPTED = '\n\n[The answer was interrupted. Ask again.]';

type StreamEvent = { type: string; delta?: { type: string; text?: string } };
export type StreamParams = Anthropic.MessageStreamParams;
type StreamFactory = (params: StreamParams) => AsyncIterable<StreamEvent>;

let streamFactory: StreamFactory | null = null;

/** Test seam: replace the model call. */
export function __setStreamFactory(f: StreamFactory | null) {
  streamFactory = f;
}

function openStream(params: StreamParams): AsyncIterable<StreamEvent> {
  if (streamFactory) return streamFactory(params);
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  return client.messages.stream(params) as AsyncIterable<StreamEvent>;
}

export async function handler(request: Request): Promise<Response> {
  // A cheap exit for naive scripts; browsers on other sites are already stopped by CORS.
  if (!originAllowed(request)) return json(request, { error: 'origin' }, 403);
  if (request.method === 'OPTIONS') return preflight(request);
  if (request.method !== 'POST') return json(request, { error: 'method' }, 405);

  if (!process.env.ANTHROPIC_API_KEY) return json(request, { error: 'not-configured' }, 503);
  if (process.env.VERCEL_ENV === 'production' && !storeIsDurable()) {
    // Caps are the only thing standing between a visitor and the spend limit.
    return json(request, { error: 'no-store' }, 503);
  }

  const vid = visitorId(request);
  if (!vid) return json(request, { error: 'visitor-id' }, 400);

  let question = '';
  let honeypot = false;
  let previous: Previous | undefined;
  let gate: unknown;
  let rich = false;
  let reanswer = false;
  try {
    const body = (await request.json()) as {
      question?: unknown;
      hp_7f?: unknown;
      previous?: unknown;
      gate?: unknown;
      format?: unknown;
      reanswer?: unknown;
    };
    question = typeof body.question === 'string' ? cleanQuestion(body.question) : '';
    const p = body.previous as { question?: unknown; answer?: unknown } | null | undefined;
    if (p && typeof p.question === 'string' && typeof p.answer === 'string' && p.question.trim() && p.answer.trim()) {
      previous = { question: p.question, answer: p.answer };
    }
    honeypot = body.hp_7f !== undefined && body.hp_7f !== null && body.hp_7f !== '';
    gate = body.gate;
    // Opt-in only. Anything else is today's text/plain stream, which voice reads (plan §3.7).
    rich = body.format === 'rich';
    reanswer = body.reanswer === true;
  } catch {
    return json(request, { error: 'bad-json' }, 400);
  }
  if (honeypot) return json(request, BURST_BODY, 429);
  if (!question) return json(request, { error: 'empty' }, 400);

  const store = getStore();
  const ip = clientIp(request);
  if (!(await burst(store, ip))) return json(request, BURST_BODY, 429);
  const unlocked = gateOpen(gate);
  const qhash = questionHash(question);
  // A right password re-asking the question whose answer held a locked card: free, once (plan §3.7c).
  const free = reanswer && unlocked && (await takeFree(store, vid, qhash));
  const verdict = free ? await reserveFree(store, vid, ip) : await reserve(store, vid, ip);
  if (!verdict.ok) {
    // The free re-answer was not used, so it stays available.
    if (free) await recordLast(store, vid, qhash, true);
    return json(request, { reason: verdict.reason, message: CAP_MESSAGE[verdict.reason] }, 429, {
      'x-chat-remaining': '0',
    });
  }

  const giveBack = () => (free ? refundFree(store, vid, ip) : refund(store, vid, ip));

  const encoder = new TextEncoder();
  const library = await loadLibrary(store);
  const headers = {
    'content-type': rich ? 'application/x-ndjson; charset=utf-8' : 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'x-chat-remaining': String(verdict.remainingForVisitor),
    ...corsHeaders(request),
  };

  // A locked visitor who types a hidden name gets the record's locked answer, with
  // no model call: the name is never repeated, confirmed or denied. It still counts.
  const named = !unlocked && library ? namedLockedRecord(question, library, mentions) : null;
  if (named) {
    const cards = rich ? buildCards([named.id], library, { unlocked: false, signer: envSigner() }) : [];
    await recordLast(store, vid, qhash, cards.some((c) => c.kind === 'locked'));
    const line = (e: RichEvent) => JSON.stringify(e) + '\n';
    const text = rich
      ? line({ t: 'text', v: named.lockedLine! }) + (cards.length ? line({ t: 'cards', v: cards }) : '') + line({ t: 'end', remaining: verdict.remainingForVisitor })
      : named.lockedLine!;
    return new Response(encoder.encode(text), { status: 200, headers });
  }

  let stream: AsyncIterable<StreamEvent>;
  try {
    stream = openStream(chatParams(question, previous, { library, unlocked }));
  } catch {
    await giveBack();
    if (free) await recordLast(store, vid, qhash, true);
    return json(request, { error: 'upstream' }, 502);
  }

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let sent = false;
      let records: string[] = [];
      /** The answer as the model wrote it, before the scrub; read only to pick fallback cards. */
      let answer = '';
      const refusal = new RefusalGate();
      const markers = new MarkerScanner();
      const event = (e: RichEvent) => controller.enqueue(encoder.encode(JSON.stringify(e) + '\n'));
      // Locked visitors only: hidden product names become neutral titles (Levi, 2026-12-01).
      const names = !unlocked && library ? hiddenReplacements(library) : [];
      const scrub = new HiddenScrubber(names);
      const writeText = (text: string) => {
        if (!text) return;
        sent = true;
        if (rich) event({ t: 'text', v: text });
        else controller.enqueue(encoder.encode(text));
      };
      // Plain: link markers become their words and the record line is dropped (plan §3.7).
      // Rich: the same parts as events; a link key outside the allowlist is its words.
      const emit = (parts: ScanPart[]) => {
        for (const p of parts) {
          if (p.t === 'records') {
            records = p.ids;
            continue;
          }
          answer += p.t === 'text' ? p.v : p.words;
          if (p.t === 'text') {
            writeText(scrub.push(p.v));
            continue;
          }
          // A name never spans a marker: send what the scrub holds, then the link.
          writeText(scrub.end());
          const words = scrubAll(p.words, names);
          const link = rich ? buildLink(p.key, words) : null;
          if (link) {
            sent = true;
            event({ t: 'link', ...link });
          } else writeText(rich ? words : plainLinkWords(p.key, words));
        }
      };
      const send = (text: string) => {
        if (text) emit(markers.push(text));
      };
      let interrupted = false;
      try {
        for await (const ev of stream) {
          if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
            send(refusal.push(ev.delta.text));
            // Off topic: the canned line is out. Leaving the loop aborts the model call.
            if (refusal.closed) break;
          }
        }
        send(refusal.end());
      } catch {
        send(refusal.end());
        interrupted = true;
      }
      emit(markers.end());
      writeText(scrub.end());
      let lockedShown = false;
      if (interrupted) {
        // Reported in-band: the status line has already gone out.
        if (rich) event({ t: 'text', v: INTERRUPTED });
        else controller.enqueue(encoder.encode(INTERRUPTED));
      } else if (rich && sent && !refusal.closed) {
        // No usable records line from the model: the route picks them (Levi, 2026-12-01,
        // lib/rich/fallback.ts), from the question's skill words, else from the records
        // the answer names (Evaluator Step 10, E-01). A line of only unknown ids is no line.
        const usable = library ? records.filter((id) => Object.hasOwn(library.records, id)) : records;
        let ids = usable;
        if (!usable.length && library) {
          ids = fallbackRecords(question, library);
          if (!ids.length) ids = namedRecords(answer, library);
        }
        const cards = buildCards(ids, library, { unlocked, signer: envSigner(), question });
        lockedShown = cards.some((c) => c.kind === 'locked');
        if (cards.length) event({ t: 'cards', v: cards });
      }
      try {
        if (sent) await recordLast(store, vid, qhash, lockedShown);
        else {
          // No answer byte reached the visitor, so the question does not count (spec 60 §6, §9).
          // Once any text went out, it stays spent.
          await giveBack();
          if (free) await recordLast(store, vid, qhash, true);
        }
      } finally {
        if (rich) {
          const refunded = !sent && !free ? 1 : 0;
          event({ t: 'end', remaining: verdict.remainingForVisitor + refunded });
        }
        controller.close();
      }
    },
  });

  return new Response(body, { status: 200, headers });
}

export default adapt(handler);
