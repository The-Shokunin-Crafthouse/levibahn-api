// Card order is code (Levi, 2026-12-01). First "A. Code guards" (newest first),
// then "H2 best match but also factor in latest work": each card's place is its
// rank in the model's list (the model lists best match first) plus its recency
// rank among the picks; the lowest sum leads, the newer project wins a tie, and
// a record whose years do not parse goes last.
import type { Library } from '../library.js';
import { questionTags, recordSkills } from './fallback.js';
import { endYear } from './years.js';

/**
 * With a skill word in the question, a pick that shares no skill with it is
 * dropped (holdout H2: only records tagged for what was asked). If none
 * shares one, the picks stand.
 */
export function matchingIds(ids: string[], lib: Library, question: string | undefined): string[] {
  if (!question) return ids;
  const tags = questionTags(question);
  if (tags.size === 0) return ids;
  const skills = recordSkills(lib);
  const kept = ids.filter((id) => (skills.get(id) ?? []).some((s) => tags.has(s)));
  return kept.length ? kept : ids;
}

/** The picks in card order: best-match rank plus recency rank, the newer on a tie. */
export function orderIds(ids: string[], lib: Library): string[] {
  const year = (id: string) => (Object.hasOwn(lib.records, id) ? endYear(lib.records[id].years) : Number.NEGATIVE_INFINITY);
  const years = [...new Set(ids.map(year).filter(Number.isFinite))].sort((a, b) => b - a);
  const rows = ids.map((id, i) => {
    const y = year(id);
    return { id, i, y, known: Number.isFinite(y), key: i + (Number.isFinite(y) ? years.indexOf(y) : 0) };
  });
  return rows
    .sort((a, b) => {
      if (a.known !== b.known) return a.known ? -1 : 1;
      if (a.key !== b.key) return a.key - b.key;
      if (a.y !== b.y) return b.y - a.y;
      return a.i - b.i;
    })
    .map((r) => r.id);
}
