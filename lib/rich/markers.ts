// Holds back marker text the way RefusalGate holds back OFF_TOPIC (plan §3.7).
// The model writes links as ⟦key|words⟧ and one last line ⟦records:id1,id2⟧.
// Text outside a marker passes through as soon as it cannot start one, so the
// first word is never delayed. A visitor never sees a bracket.
//
// One extra hold: a trailing run of whitespace that holds a line break waits for
// the next part. Before the record line it is dropped (so the plain answer does
// not end on a stray break); before anything else, or at the end, it is sent.

export type ScanPart =
  | { t: 'text'; v: string }
  | { t: 'link'; key: string; words: string }
  | { t: 'records'; ids: string[] };

const OPEN = '⟦';
const CLOSE = '⟧';
/**
 * The record line as the model sometimes writes it, in plain angle brackets
 * (live answer, 2026-12-01). Only this exact opening counts, so an ordinary
 * "<" is text.
 */
const ALT_OPEN = '<records:';
const ALT_CLOSE = '>';

/** How much of the end of `s` could be the start of ALT_OPEN (0 when none). */
function altPrefixTail(s: string): number {
  for (let k = Math.min(ALT_OPEN.length - 1, s.length); k > 0; k--) {
    if (s.endsWith(ALT_OPEN.slice(0, k))) return k;
  }
  return 0;
}

/** Longest marker body held. A bracket that does not close within it was never a marker. */
export const MAX_MARKER_CHARS = 400;

const TRAILING_BREAK = /\s*\n\s*$/;

export class MarkerScanner {
  private held = '';
  private pendingBreak = '';

  push(chunk: string): ScanPart[] {
    this.held += chunk;
    const out: ScanPart[] = [];
    for (;;) {
      const a = this.held.indexOf(OPEN);
      const b = this.held.indexOf(ALT_OPEN);
      const start = a === -1 ? b : b === -1 ? a : Math.min(a, b);
      if (start === -1) {
        // Hold only a tail that could still become "<records:".
        const keep = altPrefixTail(this.held);
        this.text(out, this.held.slice(0, this.held.length - keep));
        this.held = keep ? this.held.slice(-keep) : '';
        return out;
      }
      if (start > 0) this.text(out, this.held.slice(0, start));
      this.held = this.held.slice(start);
      const alt = this.held.startsWith(ALT_OPEN);
      const end = this.held.indexOf(alt ? ALT_CLOSE : CLOSE);
      if (end === -1) {
        if (this.held.length <= MAX_MARKER_CHARS) return out; // still inside a marker: hold it
        // Never a marker: release the bracket as text and scan on after it.
        this.text(out, this.held[0]);
        this.held = this.held.slice(1);
        continue;
      }
      const body = this.held.slice(1, end);
      this.held = this.held.slice(end + 1);
      const part = parseMarker(body);
      if (!part) continue;
      if (part.t === 'records') this.pendingBreak = '';
      else this.flushBreak(out);
      out.push(part);
    }
  }

  /** An unclosed marker at the end of the stream is dropped, never shown. A held break is sent. */
  end(): ScanPart[] {
    const out: ScanPart[] = [];
    // A held tail that only began to look like "<records:" was ordinary text.
    const tail = this.held && ALT_OPEN.startsWith(this.held) && this.held !== ALT_OPEN ? this.held : '';
    this.held = '';
    this.flushBreak(out, tail);
    return out;
  }

  private text(out: ScanPart[], v: string) {
    if (!v) return;
    const m = TRAILING_BREAK.exec(v);
    const body = m ? v.slice(0, m.index) : v;
    if (body) {
      this.flushBreak(out, body);
    }
    if (m) this.pendingBreak += m[0];
  }

  private flushBreak(out: ScanPart[], before = '') {
    const v = this.pendingBreak + before;
    this.pendingBreak = '';
    if (v) out.push({ t: 'text', v });
  }
}

function parseMarker(body: string): ScanPart | null {
  if (body.startsWith('records:')) {
    const ids = body
      .slice('records:'.length)
      .split(',')
      .map((s) => s.replace(/[[\]"'`]/g, '').trim().toLowerCase())
      .filter(Boolean);
    return { t: 'records', ids };
  }
  const bar = body.indexOf('|');
  if (bar <= 0) return null;
  const key = body.slice(0, bar).trim();
  const words = body.slice(bar + 1).trim();
  return words ? { t: 'link', key, words } : null;
}

/** A whole raw answer as the no-format path sends it: link words in place, no record line. */
export function plainText(raw: string): string {
  const s = new MarkerScanner();
  return [...s.push(raw), ...s.end()].map((p) => (p.t === 'text' ? p.v : p.t === 'link' ? p.words : '')).join('');
}

/**
 * Plain and voice answers have no link to press, so a link's words alone can
 * name nothing ("his LinkedIn profile is LinkedIn", Evaluator F-03). Each route
 * says where it is in words that stand alone.
 */
export function plainLinkWords(key: string, words: string): string {
  if (key === 'textme') return `${words} (the text link on levibahn.com)`;
  if (key === 'linkedin') return /levi bahn/i.test(words) ? words : `${words} (as Levi Bahn)`;
  return words;
}
