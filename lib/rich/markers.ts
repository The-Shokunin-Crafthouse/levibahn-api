// Holds back marker text the way RefusalGate holds back OFF_TOPIC (plan §3.7).
// The model writes links as ⟦key|words⟧ and one last line ⟦records:id1,id2⟧.
// Text outside a marker passes through as soon as it cannot start one, so the
// first word is never delayed. A visitor never sees a bracket.
//
// The record line in any other form is read too (Evaluator Step 10, E-01): in
// < >, [ ], ( ) or { }, or with no brackets at the start of a line. Such a line
// is held until its line break or the end of the stream, then read only when
// it is nothing but "records:" and a list of ids; anything else is released as
// the text it was. A record line is never sent as text.
//
// One extra hold: a trailing run of whitespace that holds a line break waits for
// the next part. Before the record line it is dropped (so the plain answer does
// not end on a stray break); before anything else it is sent. After the record
// line, a break with nothing following it is dropped.

export type ScanPart =
  | { t: 'text'; v: string }
  | { t: 'link'; key: string; words: string }
  | { t: 'records'; ids: string[] };

const OPEN = '⟦';
const CLOSE = '⟧';
const RECORDS = 'records:';
/** Brackets the model has put around the record line in place of ⟦ ⟧. */
const LINE_OPENERS = '[<({';
/** Every opening a held tail could still grow into. */
const RECORD_STARTS = [RECORDS, ...[...LINE_OPENERS].map((o) => o + RECORDS)];

/** How much of the end of `s` could be the start of a record line (0 when none). */
function recordPrefixTail(s: string): number {
  const low = s.toLowerCase();
  let best = 0;
  for (const start of RECORD_STARTS) {
    for (let k = Math.min(start.length - 1, low.length); k > best; k--) {
      if (low.endsWith(start.slice(0, k))) {
        best = k;
        break;
      }
    }
  }
  return best;
}

/** Longest marker body held. A bracket that does not close within it was never a marker. */
export const MAX_MARKER_CHARS = 400;

const TRAILING_BREAK = /\s*\n\s*$/;
const ID = /^[a-z0-9][a-z0-9-]*$/;

/** The ids of a record line written in any bracket form or none, or null when the line is not one. */
export function parseRecordLine(line: string): string[] | null {
  let s = line.trim();
  if (s && LINE_OPENERS.includes(s[0])) s = s.slice(1).trimStart();
  if (s.slice(0, RECORDS.length).toLowerCase() !== RECORDS) return null;
  s = s.slice(RECORDS.length).replace(/[\]>)}⟧]+\s*$/, '');
  const ids = s.split(',').map((x) => x.replace(/[[\]"'`]/g, '').trim().toLowerCase());
  return ids.length && ids.every((id) => ID.test(id)) ? ids : null;
}

export class MarkerScanner {
  private held = '';
  private pendingBreak = '';
  /** The last character passed on as text; '' before any. A bare record line counts only at a line start. */
  private last = '';
  private afterRecords = false;

  push(chunk: string): ScanPart[] {
    this.held += chunk;
    const out: ScanPart[] = [];
    for (;;) {
      const a = this.held.indexOf(OPEN);
      const r = this.recordStart(this.held);
      const start = a === -1 ? r : r === -1 ? a : Math.min(a, r);
      if (start === -1) {
        // Hold only a tail that could still become a record line's opening.
        const keep = recordPrefixTail(this.held);
        this.text(out, this.held.slice(0, this.held.length - keep));
        this.held = keep ? this.held.slice(-keep) : '';
        return out;
      }
      if (start > 0) this.text(out, this.held.slice(0, start));
      this.held = this.held.slice(start);
      if (this.held.startsWith(OPEN)) {
        const end = this.held.indexOf(CLOSE);
        if (end === -1) {
          if (this.held.length <= MAX_MARKER_CHARS) return out; // still inside a marker: hold it
          this.release(out);
          continue;
        }
        const body = this.held.slice(1, end);
        this.held = this.held.slice(end + 1);
        const part = parseMarker(body);
        if (!part) continue;
        if (part.t === 'records') this.records(out, part.ids);
        else {
          this.flushBreak(out);
          this.last = 'x';
          out.push(part);
        }
        continue;
      }
      // A record line in another form: wait for its line break.
      const nl = this.held.indexOf('\n');
      if (nl === -1) {
        if (this.held.length <= MAX_MARKER_CHARS) return out;
        this.release(out);
        continue;
      }
      const ids = parseRecordLine(this.held.slice(0, nl));
      if (!ids) {
        this.release(out);
        continue;
      }
      this.held = this.held.slice(nl + 1);
      this.records(out, ids);
    }
  }

  /** An unclosed ⟦ marker at the end of the stream is dropped, never shown. A held record line is read. */
  end(): ScanPart[] {
    const out: ScanPart[] = [];
    const h = this.held;
    this.held = '';
    if (h && !h.startsWith(OPEN)) {
      const ids = this.recordStart(h) === 0 ? parseRecordLine(h) : null;
      if (ids) this.records(out, ids);
      else this.text(out, h);
    }
    if (this.afterRecords && !this.pendingBreak.trim()) this.pendingBreak = '';
    this.flushBreak(out);
    return out;
  }

  /**
   * Where a record line in a non-⟦ form starts in `s`, or -1: "records:" after
   * one of LINE_OPENERS anywhere, or bare at the start of a line.
   */
  private recordStart(s: string): number {
    const low = s.toLowerCase();
    for (let m = low.indexOf(RECORDS); m !== -1; m = low.indexOf(RECORDS, m + 1)) {
      if (m > 0 && LINE_OPENERS.includes(s[m - 1])) return m - 1;
      const before = s.slice(0, m);
      const nl = before.lastIndexOf('\n');
      if (before.slice(nl + 1).trim()) continue;
      if (nl !== -1 || this.last === '' || this.last === '\n') return m;
    }
    return -1;
  }

  /** The held opening was not a marker: send its first character as text and scan on. */
  private release(out: ScanPart[]) {
    this.text(out, this.held[0]);
    this.held = this.held.slice(1);
  }

  private records(out: ScanPart[], ids: string[]) {
    this.pendingBreak = '';
    this.afterRecords = true;
    out.push({ t: 'records', ids });
  }

  private text(out: ScanPart[], v: string) {
    if (!v) return;
    this.last = v[v.length - 1];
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
  if (body.slice(0, RECORDS.length).toLowerCase() === RECORDS) {
    const ids = body
      .slice(RECORDS.length)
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
 * says where it is in words that stand alone. The text route reads as the verb
 * plus where (Evaluator Step 10, N-06): "text Levi from levibahn.com".
 */
export function plainLinkWords(key: string, words: string): string {
  if (key === 'textme') return `${words} from levibahn.com`;
  if (key === 'linkedin') return /levi bahn/i.test(words) ? words : `${words} (as Levi Bahn)`;
  return words;
}
