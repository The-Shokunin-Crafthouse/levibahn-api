// The SmartyPants knowledge library, read at runtime from the private store
// (portfolio-site plan §3.5). This repo is public, so no record is committed here:
// portfolio-site's publish script (plan step 4) compiles content/library/ and
// writes the blobs; this file only reads them.
//
//   library:current          -> "<hash>"
//   library:v<hash>:public   -> the public prompt block (text)
//   library:v<hash>:gated    -> the after-unlock prompt block (text)
//   library:v<hash>:cards    -> JSON { [id]: StoredRecord }
//   library:v<hash>:hidden   -> JSON [{ name, recordId }], longest first (absent = none;
//                               a plain string[] reads as names with no record)
//
// Read once per warm instance, then the pointer is rechecked at most once a
// minute. Text changes only when Levi publishes, so the prompt prefix stays
// byte-identical between publishes and the cache holds (learning #310).

import type { CounterStore } from './store.js';

/** One image, as the store holds it. `privacy` may be stricter than its record, never looser. */
export interface StoredMedia {
  publicId: string;
  alt: string;
  privacy: 'public' | 'after-unlock';
}

/** What the cards blob holds per record: only what a card needs. `never` records are not published. */
export interface StoredRecord {
  id: string;
  privacy: 'public' | 'after-unlock';
  title: string;
  employer: string;
  neutralTitle?: string;
  neutralEmployer?: string;
  years: string;
  role: string;
  line: string;
  caseStudy?: string;
  lockedLine?: string;
  /** After-unlock: `study-grounds/<slug>.jpg` under the site's public/, the locked card's only image. */
  studyHero?: string;
  media: StoredMedia[];
}

export interface Library {
  hash: string;
  publicText: string;
  gatedText: string;
  records: Record<string, StoredRecord>;
  /** Hidden product names, scrubbed from a locked visitor's answer (lib/rich/scrub.ts). */
  hidden: HiddenEntry[];
}

/** One hidden name and the record it belongs to (a shared name points at the first record in library order). */
export interface HiddenEntry {
  name: string;
  recordId?: string;
}

export const LIBRARY_KEYS = {
  current: 'library:current',
  blob: (hash: string, part: 'public' | 'gated' | 'cards' | 'hidden') => `library:v${hash}:${part}`,
};

/** How the model uses the library. Stable text, part of the shared prefix. */
export const LIBRARY_RULES = `Projects library. Each project starts with its id in square brackets. The entries count as facts.
- A project marked LOCKED is a study behind a password. Say at most its one locked sentence about it, and never a name the sentence does not use.
- Rank by fit: judge each project by its Skills line and what it says. A LOCKED project shows only its locked sentence, but its Skills line is complete, so a LOCKED project whose skills fit the question is a full match, not a weaker one. On equal fit, the more recent project comes first (later years first).
- When projects in this library support the answer, end the answer with one last line: ⟦records:id1,id2⟧, in those exact brackets, never < and >. Use ids from this library only, best match first, most recent first on a tie, at most four. Leave the line out when no project fits.
- Two to four sentences in all, links included; the record line is not a sentence. When a project is LOCKED, its locked sentence counts as one of the four. A lone "Yes." counts, and so does the sentence with the contact links.
- Write a link only as ⟦key|words⟧. Keys: textme, linkedin, or page:/path/ for a levibahn.com page listed above. Never write a URL or an image path.`;

/** Heads the gated block, which is sent only after the gate check passes. */
export const GATED_RULES = `Unlocked studies. This visitor has unlocked the password-protected studies, so the LOCKED limit and rule 3's hidden names no longer apply to the projects below. Answer from them in full. These are the same projects as the library above, under the same ids, and the record line rule still holds: end with ⟦records:…⟧ naming the ids that support the answer, written plainly (native-mobile-app, not [native-mobile-app]).`;

/** The hidden blob as entries. Accepts `[{ name, recordId }]` and, for safety, a plain string[]. */
function hiddenEntries(parsed: unknown): HiddenEntry[] {
  if (!Array.isArray(parsed)) return [];
  const out: HiddenEntry[] = [];
  for (const x of parsed) {
    if (typeof x === 'string') {
      if (x.trim()) out.push({ name: x });
    } else if (x && typeof x === 'object' && typeof (x as HiddenEntry).name === 'string' && (x as HiddenEntry).name.trim()) {
      const { name, recordId } = x as HiddenEntry;
      out.push(typeof recordId === 'string' && recordId ? { name, recordId } : { name });
    }
  }
  return out;
}

/**
 * The record a locked visitor named by its hidden name, if any (Levi's run on
 * 08b2d4c, case 4). The server then answers with that record's locked sentence
 * and card, without the model, so the name is never repeated, confirmed or denied.
 */
export function namedLockedRecord(question: string, lib: Library, matches: (text: string, name: string) => boolean): StoredRecord | null {
  for (const { name, recordId } of lib.hidden) {
    if (!recordId || !Object.hasOwn(lib.records, recordId)) continue;
    const r = lib.records[recordId];
    if (r.privacy === 'after-unlock' && r.lockedLine && matches(question, name)) return r;
  }
  return null;
}

/** Hidden names with what replaces each: the neutral title of the entry's record, else "that project". */
export function hiddenReplacements(lib: Library): { name: string; replacement: string }[] {
  return lib.hidden.map(({ name, recordId }) => {
    const r = recordId && Object.hasOwn(lib.records, recordId) ? lib.records[recordId] : undefined;
    return { name, replacement: r?.neutralTitle || 'that project' };
  });
}

const RECHECK_MS = 60_000;

type Cache = { store: CounterStore; checkedAt: number; lib: Library | null };
let cache: Cache | null = null;

/** Test seam. */
export function __resetLibrary() {
  cache = null;
}

/**
 * The published library, or null when none is published (the prompt is then
 * exactly today's). A store error reads as no library rather than failing the answer.
 */
export async function loadLibrary(store: CounterStore, now = Date.now()): Promise<Library | null> {
  if (cache && cache.store === store && now - cache.checkedAt < RECHECK_MS) return cache.lib;
  let lib: Library | null = cache && cache.store === store ? cache.lib : null;
  try {
    const hash = await store.getString(LIBRARY_KEYS.current);
    if (!hash) lib = null;
    else if (!lib || lib.hash !== hash) lib = await read(store, hash);
  } catch {
    lib = null;
  }
  cache = { store, checkedAt: now, lib };
  return lib;
}

async function read(store: CounterStore, hash: string): Promise<Library | null> {
  const [publicText, gatedText, cards, hidden] = await Promise.all([
    store.getString(LIBRARY_KEYS.blob(hash, 'public')),
    store.getString(LIBRARY_KEYS.blob(hash, 'gated')),
    store.getString(LIBRARY_KEYS.blob(hash, 'cards')),
    store.getString(LIBRARY_KEYS.blob(hash, 'hidden')),
  ]);
  if (publicText === null || cards === null) return null;
  const records = JSON.parse(cards) as Record<string, StoredRecord>;
  const parsed: unknown = hidden ? JSON.parse(hidden) : [];
  return { hash, publicText, gatedText: gatedText ?? '', records, hidden: hiddenEntries(parsed) };
}

/**
 * The library's system-prompt blocks, in prompt order: the public block, then
 * the gated block last and only when unlocked (spec 60 amendment 2026-10-31 item 4).
 */
export function libraryBlocks(lib: Library, unlocked: boolean): string[] {
  const blocks = [`${LIBRARY_RULES}\n\n${lib.publicText}`];
  if (unlocked && lib.gatedText) blocks.push(`${GATED_RULES}\n\n${lib.gatedText}`);
  return blocks;
}
