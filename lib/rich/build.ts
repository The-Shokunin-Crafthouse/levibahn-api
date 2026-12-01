// Builds every catalog component on the server (plan §3.7, §3.7a). The model only
// names record ids and link keys; URLs and image links come only from here.

import { createHash } from 'node:crypto';
import { SITE_PAGES } from '../site.generated.js';
import type { Library } from '../library.js';
import type { Card, InlineLink, MediaFrame, ProjectCard } from './contract.js';

const SITE = 'https://levibahn.com';

/** Cinema frame, 2.39:1 (`media/cinema`), with format and quality chosen per browser (learning #343). */
export const MEDIA_TRANSFORM = 'c_fill,ar_2.39,g_auto,w_960,f_auto,q_auto';
const FRAME = { width: 960, height: 402 };

/** Public Cloudinary delivery. */
export function deliveryUrl(cloud: string, publicId: string): string {
  return `https://res.cloudinary.com/${cloud}/image/upload/${MEDIA_TRANSFORM}/${publicId}`;
}

/**
 * Signed delivery for a `type: authenticated` asset (plan §3.9, learning #79):
 * the first 8 characters of base64url(sha1("<transform>/<public id>" + secret)).
 */
export function signedUrl(cloud: string, secret: string, publicId: string): string {
  const toSign = `${MEDIA_TRANSFORM}/${publicId}`;
  const sig = createHash('sha1').update(toSign + secret).digest('base64url').slice(0, 8);
  return `https://res.cloudinary.com/${cloud}/image/authenticated/s--${sig}--/${toSign}`;
}

/** Mints media URLs. `signed` is called only for an unlocked visitor (learning #78). */
export interface MediaSigner {
  public(publicId: string): string | null;
  signed(publicId: string): string | null;
}

/** From the environment. Without a cloud name no media is sent; without the secret no gated media is. */
export function envSigner(): MediaSigner {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  const secret = process.env.CLOUDINARY_API_SECRET;
  return {
    public: (id) => (cloud ? deliveryUrl(cloud, id) : null),
    signed: (id) => (cloud && secret ? signedUrl(cloud, secret, id) : null),
  };
}

function frame(src: string, alt: string): MediaFrame {
  return { kind: 'media', src, alt, ...FRAME };
}

/**
 * Cards for the ranked ids, in order. Unknown ids and `never` records are
 * dropped; an after-unlock record becomes a locked card unless the visitor is
 * unlocked; after-unlock media is signed, and only for an unlocked visitor.
 */
export function buildCards(ids: string[], lib: Library | null, opts: { unlocked: boolean; signer: MediaSigner }): Card[] {
  if (!lib) return [];
  const out: Card[] = [];
  const seen = new Set<string>();
  for (const id of byEndYear(ids, lib)) {
    const r = Object.hasOwn(lib.records, id) ? lib.records[id] : undefined;
    if (!r || seen.has(id)) continue;
    seen.add(id);
    if (r.privacy === 'after-unlock' && !opts.unlocked) {
      if (!r.neutralTitle || !r.neutralEmployer || !r.lockedLine || !r.studyHero || !r.caseStudy) continue;
      out.push({
        kind: 'locked',
        id: r.id,
        neutralTitle: r.neutralTitle,
        neutralEmployer: r.neutralEmployer,
        years: r.years,
        role: r.role,
        lockedLine: r.lockedLine,
        media: frame(`${SITE}/${r.studyHero.replace(/^\/+/, '')}`, ''),
        unlockPath: r.caseStudy,
      });
      continue;
    }
    if (r.privacy !== 'public' && r.privacy !== 'after-unlock') continue;
    const card: ProjectCard = {
      kind: 'project',
      id: r.id,
      title: r.title,
      employer: r.employer,
      years: r.years,
      role: r.role,
      line: r.line,
    };
    if (r.caseStudy) card.caseStudyPath = r.caseStudy;
    const thumb = firstMedia(r.media, opts);
    if (thumb) card.thumb = thumb;
    out.push(card);
  }
  return out;
}

/** End year of "2023 to 2026" (2026) or "2024 to now" (this year); anything else sorts last. */
export function endYear(years: string, now = new Date()): number {
  const t = years.trim();
  if (/^\d{4} to now$/.test(t)) return now.getUTCFullYear();
  const m = /^\d{4} to (\d{4})$/.exec(t);
  return m ? Number(m[1]) : Number.NEGATIVE_INFINITY;
}

/**
 * Card order is code (Levi, 2026-12-01, "A. Code guards"): newest end year first.
 * The sort is stable, so equal years keep the model's order.
 */
function byEndYear(ids: string[], lib: Library): string[] {
  const year = (id: string) => (Object.hasOwn(lib.records, id) ? endYear(lib.records[id].years) : Number.NEGATIVE_INFINITY);
  return ids
    .map((id, i) => ({ id, i, y: year(id) }))
    .sort((a, b) => (b.y === a.y ? a.i - b.i : b.y > a.y ? 1 : -1))
    .map((x) => x.id);
}

function firstMedia(media: Library['records'][string]['media'], opts: { unlocked: boolean; signer: MediaSigner }) {
  for (const m of media) {
    let src: string | null = null;
    if (m.privacy === 'public') src = opts.signer.public(m.publicId);
    else if (m.privacy === 'after-unlock' && opts.unlocked) src = opts.signer.signed(m.publicId);
    if (src) return frame(src, m.alt);
  }
  return undefined;
}

/** Paths of levibahn.com as the site facts snapshot lists them: the site map the build ships. */
export const SITE_PATHS: ReadonlySet<string> = new Set(
  [...SITE_PAGES.matchAll(/^PAGE https:\/\/levibahn\.com(\/\S*)/gm)].map((m) => m[1]),
);

const LINKEDIN = 'https://www.linkedin.com/in/levibahn/';

/** Drops any key outside the allowlist: textme, linkedin, or page:<path> on the site map. */
export function buildLink(key: string, words: string): InlineLink | null {
  if (key === 'textme') return { key, words, href: process.env.TEXT_ME_HREF || `${SITE}/` };
  if (key === 'linkedin') return { key, words, href: LINKEDIN };
  if (key.startsWith('page:')) {
    const path = key.slice('page:'.length);
    if (SITE_PATHS.has(path)) return { key: 'page', words, href: path };
  }
  return null;
}
