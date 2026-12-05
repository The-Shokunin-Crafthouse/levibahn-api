// Card order is code (Levi, 2026-12-01, "A. Code guards"). Levi, 2026-12-04,
// option A (Evaluator Step 10, N-02), superseding the 2026-12-01 blend: the
// model's first pick always leads, so the card under the answer is the one the
// answer talks about; recency orders the rest, newest first, the model's order
// on equal years, and a record whose years do not parse goes last.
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

/** The picks in card order: the model's first pick, then the rest newest first. */
export function orderIds(ids: string[], lib: Library): string[] {
  if (ids.length <= 1) return ids;
  const year = (id: string) => (Object.hasOwn(lib.records, id) ? endYear(lib.records[id].years) : Number.NaN);
  const rest = ids.slice(1).map((id, i) => ({ id, i, y: year(id) }));
  rest.sort((a, b) => {
    const ak = Number.isFinite(a.y);
    const bk = Number.isFinite(b.y);
    if (ak !== bk) return ak ? -1 : 1;
    if (ak && a.y !== b.y) return b.y - a.y;
    return a.i - b.i;
  });
  return [ids[0], ...rest.map((r) => r.id)];
}
