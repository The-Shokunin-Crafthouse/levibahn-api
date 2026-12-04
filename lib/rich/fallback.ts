// The card fallback (Levi, 2026-12-01, "Yes, add fallback"). The model may
// leave off its ⟦records:…⟧ line (LIBRARY_RULES allows it when no project
// fits), and then the answer drew no cards: a live "Can Levi design
// onboarding flows?" came back with none. When the line is missing, the route
// picks records here, from the question and each record's Skills line in the
// library text. The model's own line, when present, always wins. buildCards
// still decides what each record may show (locked stays locked).
import type { Library } from '../library.js';
import { endYear } from './years.js';

/** At most this many records, as the records line rule allows. */
export const FALLBACK_MAX = 4;

/**
 * The closed skill list (portfolio-site `content/library/skills.ts`) and the
 * words in a question that reach each tag. Matched whole-word, lowercase.
 * A tag added there needs a row here, or it is never reached by the fallback.
 */
export const SKILL_PATTERNS: ReadonlyArray<readonly [tag: string, re: RegExp]> = [
  ['onboarding', /\bonboard\w*/],
  ['checkout and payments', /\b(checkouts?|payments?|pay|purchases?|buy flows?)\b/],
  ['design systems', /\b(design systems?|component librar(y|ies))\b/],
  ['native mobile', /\b(native|mobile|ios|android|apps?)\b/],
  ['research and testing', /\b(research|usability|user testing|a\/b tests?|experiments?)\b/],
  ['service design and journeys', /\b(service design|journeys?|omnichannel|blueprints?)\b/],
  ['accessibility', /\b(accessib\w*|a11y|wcag)\b/],
  ['data and dashboards', /\b(data|dashboards?|analytics|metrics)\b/],
  ['AI products', /\b(ai|machine learning|ml|llms?|artificial intelligence)\b/],
  ['leadership and hiring', /\b(lead|leads|leader|leaders|leadership|manag\w*|hire|hiring|teams?|mentor\w*)\b/],
  ['design operations', /\b(design ?ops|operations|process(es)?)\b/],
  ['brand and identity', /\b(brand\w*|identity|logos?)\b/],
  ['e-commerce', /\b(e-?commerce|shop\w*|retail|stores?)\b/],
  ['content and editorial', /\b(content|editorial|copywriting|writing)\b/],
];

/** Each `[id] … Skills: a, b.` entry of the library text, LOCKED entries included. */
export function recordSkills(lib: Library): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const line of `${lib.publicText}\n${lib.gatedText}`.split('\n')) {
    const m = /^\[([a-z0-9-]+)\][^\n]*?\bSkills: ([^.\n]+)\./.exec(line);
    if (!m || out.has(m[1])) continue;
    out.set(
      m[1],
      m[2].split(',').map((s) => s.trim()).filter(Boolean),
    );
  }
  return out;
}

/** The tags a question reaches. */
export function questionTags(question: string): Set<string> {
  const q = question.toLowerCase();
  return new Set(SKILL_PATTERNS.filter(([, re]) => re.test(q)).map(([tag]) => tag));
}

/**
 * Records for a question whose answer came without a records line: those
 * sharing a skill with it, most shared skills first, then the newest, at most
 * FALLBACK_MAX. An id with no card record is skipped. No shared skill, none.
 */
export function fallbackRecords(question: string, lib: Library): string[] {
  const tags = questionTags(question);
  if (tags.size === 0) return [];
  const scored: Array<{ id: string; n: number; y: number; i: number }> = [];
  let i = 0;
  for (const [id, skills] of recordSkills(lib)) {
    if (!Object.hasOwn(lib.records, id)) continue;
    const n = skills.filter((s) => tags.has(s)).length;
    if (n > 0) scored.push({ id, n, y: endYear(lib.records[id].years), i: i++ });
  }
  return scored
    .sort((a, b) => b.n - a.n || (b.y === a.y ? a.i - b.i : b.y > a.y ? 1 : -1))
    .slice(0, FALLBACK_MAX)
    .map((x) => x.id);
}

const NAME_STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'his', 'its']);

/** The words of a record name a match needs: lowercase, three letters or more, no filler. */
function nameTokens(name: string): string[] {
  return name.toLowerCase().split(/[^a-z0-9&]+/).filter((w) => w.length >= 3 && !NAME_STOP.has(w));
}

/**
 * Where in the answer every word of `name` appears (a plural or "-s" form counts),
 * as the first such word's offset, or -1 when any word is missing.
 */
function namePosition(words: Array<{ w: string; at: number }>, name: string): number {
  const tokens = nameTokens(name);
  if (!tokens.length) return -1;
  let first = Number.POSITIVE_INFINITY;
  for (const t of tokens) {
    const hit = words.find(({ w }) => w === t || (w.startsWith(t) && w.length - t.length <= 2));
    if (!hit) return -1;
    first = Math.min(first, hit.at);
  }
  return first;
}

/**
 * Records the answer itself names (Evaluator Step 10, E-01): for an answer that
 * came with no usable records line to a question with no skill word ("What is
 * his strongest work?"). A record is named when every word of its title, its
 * neutral title or one of its hidden names is in the answer. First named first,
 * at most FALLBACK_MAX. buildCards still decides what each may show.
 */
export function namedRecords(answer: string, lib: Library): string[] {
  const words = [...answer.toLowerCase().matchAll(/[a-z0-9&]+/g)].map((m) => ({ w: m[0], at: m.index ?? 0 }));
  const hits: Array<{ id: string; at: number; i: number }> = [];
  let i = 0;
  for (const [id, r] of Object.entries(lib.records)) {
    const names = [r.title, r.neutralTitle ?? '', ...lib.hidden.filter((h) => h.recordId === id).map((h) => h.name)];
    const at = Math.min(...names.map((n) => namePosition(words, n)).map((p) => (p < 0 ? Number.POSITIVE_INFINITY : p)));
    if (Number.isFinite(at)) hits.push({ id, at, i: i++ });
  }
  return hits
    .sort((a, b) => a.at - b.at || a.i - b.i)
    .slice(0, FALLBACK_MAX)
    .map((h) => h.id);
}
