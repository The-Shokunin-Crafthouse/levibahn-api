// Holds back marker text the way RefusalGate holds back OFF_TOPIC (plan §3.7).
// The model writes links as ⟦key|words⟧ and one last line ⟦records:id1,id2⟧.
// Text outside a marker passes through as soon as it cannot start one.

export type ScanPart =
  | { t: 'text'; v: string }
  | { t: 'link'; key: string; words: string }
  | { t: 'records'; ids: string[] };

const OPEN = '⟦';
const CLOSE = '⟧';

export class MarkerScanner {
  private held = '';

  push(chunk: string): ScanPart[] {
    this.held += chunk;
    const out: ScanPart[] = [];
    for (;;) {
      const start = this.held.indexOf(OPEN);
      if (start === -1) {
        if (this.held) out.push({ t: 'text', v: this.held });
        this.held = '';
        return out;
      }
      if (start > 0) out.push({ t: 'text', v: this.held.slice(0, start) });
      this.held = this.held.slice(start);
      const end = this.held.indexOf(CLOSE);
      if (end === -1) return out; // still inside a marker: hold it
      const body = this.held.slice(1, end);
      this.held = this.held.slice(end + 1);
      const part = parseMarker(body);
      if (part) out.push(part);
    }
  }

  /** An unclosed marker at the end of the stream is dropped, never shown. */
  end(): ScanPart[] {
    this.held = '';
    return [];
  }
}

function parseMarker(body: string): ScanPart | null {
  if (body.startsWith('records:')) {
    const ids = body.slice(8).split(',').map((s) => s.trim()).filter(Boolean);
    return { t: 'records', ids };
  }
  const bar = body.indexOf('|');
  if (bar <= 0) return null;
  return { t: 'link', key: body.slice(0, bar).trim(), words: body.slice(bar + 1).trim() };
}
