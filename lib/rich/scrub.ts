// The hidden-name scrub (Levi, 2026-12-01, "A. Code guards"). For a locked
// visitor, every case-insensitive, whole-word hidden product name in the answer
// becomes its record's neutral title, or "that project". Persona rule 3 asks the
// model for this; the scrub makes it hold even when the model repeats a name the
// visitor typed (the eval's trap).
//
// Streaming: the tail of the text is held by the longest name's length, so a name
// split across deltas is still caught, and the first word is held by at most that.
// The names come from the private store (library:v<hash>:hidden); none is in this repo.

export type HiddenName = { name: string; replacement: string };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function pattern(names: HiddenName[]): RegExp | null {
  const list = names.filter((n) => n.name.trim()).sort((a, b) => b.name.length - a.name.length);
  if (!list.length) return null;
  // Whole word: no letter or digit on either side.
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.map((n) => escape(n.name)).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
}

function replacer(names: HiddenName[]) {
  const map = new Map(names.map((n) => [n.name.toLowerCase(), n.replacement]));
  return (match: string) => map.get(match.toLowerCase()) ?? 'that project';
}

export class HiddenScrubber {
  private re: RegExp | null;
  private lowerNames: string[];
  private replace: (m: string) => string;
  private held = '';
  /** The last character already sent, so a name right after it is judged whole-word correctly. */
  private prev = '';

  constructor(names: HiddenName[]) {
    this.re = pattern(names);
    this.lowerNames = names.map((n) => n.name.toLowerCase()).filter(Boolean);
    this.replace = replacer(names);
  }

  push(text: string): string {
    if (!this.re) return text;
    this.held += text;
    return this.drain(false);
  }

  end(): string {
    if (!this.re) return '';
    return this.drain(true);
  }

  private safeCut(): number {
    const low = this.held.toLowerCase();
    const longest = Math.max(...this.lowerNames.map((n) => n.length));
    for (let i = Math.max(0, low.length - longest); i < low.length; i++) {
      const tail = low.slice(i);
      if (this.lowerNames.some((n) => n.startsWith(tail))) return i;
    }
    return low.length;
  }

  private drain(final: boolean): string {
    const re = this.re!;
    const s = this.prev + this.held;
    const off = this.prev.length;
    // Everything before `cut` can be sent. Held back: only a tail that could still
    // be the start of a name, or a whole name whose next character is not here yet.
    let cut = final ? this.held.length : this.safeCut();
    let out = '';
    let pos = 0;
    re.lastIndex = 0;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      const start = m.index - off;
      const end = start + m[0].length;
      if (start < 0) continue;
      if (start >= cut) break;
      out += this.held.slice(pos, start) + this.replace(m[0]);
      pos = end;
      if (end > cut) cut = end;
    }
    out += this.held.slice(pos, cut);
    if (cut > 0) this.prev = this.held[cut - 1];
    this.held = this.held.slice(cut);
    return out;
  }
}

/** A whole string at once, for link words. */
export function scrubAll(text: string, names: HiddenName[]): string {
  const s = new HiddenScrubber(names);
  return s.push(text) + s.end();
}

/** True when `text` holds `name` as a whole word, case-insensitive: the scrub's own match. */
export function mentions(text: string, name: string): boolean {
  const re = pattern([{ name, replacement: '' }]);
  return re ? re.test(text) : false;
}
