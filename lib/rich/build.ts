// Builds every catalog component on the server (plan §3.7, §3.7a). The model only
// names record ids and link keys; URLs and image links come only from here.

import { createHash } from 'node:crypto';
import { SITE_PAGES } from '../site.generated.js';
import type { Library } from '../library.js';
import type { Card, InlineLink, MediaFrame, ProjectCard } from './contract.js';
import { matchingIds, orderIds } from './order.js';
export { endYear } from './years.js';

const SITE = 'https://levibahn.com';

/** Cinema frame, 2.39:1 (`media/cinema`), with format and quality chosen per browser (learning #343). */
export const mediaTransform = (width = 960) => `c_fill,ar_2.39,g_auto,w_${width},f_auto,q_auto`;
export const MEDIA_TRANSFORM = mediaTransform(960);
const FRAME = { width: 960, height: 402 };
/** The srcSet widths (portfolio-site design.md §15.1, Evaluator E-16): a 614 frame at 1x and 2x. */
export const SRCSET_WIDTHS = [640, 1280] as const;

/** Public Cloudinary delivery. */
export function deliveryUrl(cloud: string, publicId: string, width = 960): string {
  return `https://res.cloudinary.com/${cloud}/image/upload/${mediaTransform(width)}/${publicId}`;
}

/**
 * Signed delivery for a `type: authenticated` asset (plan §3.9, learning #79):
 * the first 8 characters of base64url(sha1("<transform>/<public id>" + secret)).
 */
export function signedUrl(cloud: string, secret: string, publicId: string, width = 960): string {
  const toSign = `${mediaTransform(width)}/${publicId}`;
  const sig = createHash('sha1').update(toSign + secret).digest('base64url').slice(0, 8);
  return `https://res.cloudinary.com/${cloud}/image/authenticated/s--${sig}--/${toSign}`;
}

/** Mints media URLs. `signed` is called only for an unlocked visitor (learning #78). */
export interface MediaSigner {
  public(publicId: string, width?: number): string | null;
  signed(publicId: string, width?: number): string | null;
}

/** From the environment. Without a cloud name no media is sent; without the secret no gated media is. */
export function envSigner(): MediaSigner {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  const secret = process.env.CLOUDINARY_API_SECRET;
  return {
    public: (id, w) => (cloud ? deliveryUrl(cloud, id, w) : null),
    signed: (id, w) => (cloud && secret ? signedUrl(cloud, secret, id, w) : null),
  };
}

function frame(src: string, alt: string, srcSet?: string): MediaFrame {
  return srcSet ? { kind: 'media', src, alt, ...FRAME, srcSet } : { kind: 'media', src, alt, ...FRAME };
}

/**
 * Cards for the ranked ids, in order. Unknown ids and `never` records are
 * dropped; an after-unlock record becomes a locked card unless the visitor is
 * unlocked; after-unlock media is signed, and only for an unlocked visitor.
 */
export function buildCards(ids: string[], lib: Library | null, opts: { unlocked: boolean; signer: MediaSigner; question?: string }): Card[] {
  if (!lib) return [];
  const out: Card[] = [];
  const seen = new Set<string>();
  for (const id of orderIds(matchingIds(ids, lib, opts.question), lib)) {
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


function firstMedia(media: Library['records'][string]['media'], opts: { unlocked: boolean; signer: MediaSigner }) {
  for (const m of media) {
    const mint =
      m.privacy === 'public'
        ? (w?: number) => opts.signer.public(m.publicId, w)
        : m.privacy === 'after-unlock' && opts.unlocked
          ? (w?: number) => opts.signer.signed(m.publicId, w)
          : null;
    const src = mint?.(960) ?? null;
    if (!src || !mint) continue;
    const set = SRCSET_WIDTHS.map((w) => mint(w)).filter((u): u is string => !!u);
    return frame(src, m.alt, set.length === SRCSET_WIDTHS.length ? set.map((u, i) => `${u} ${SRCSET_WIDTHS[i]}w`).join(', ') : undefined);
  }
  return undefined;
}

/** Paths of levibahn.com as the site facts snapshot lists them: the site map the build ships. */
export const SITE_PATHS: ReadonlySet<string> = new Set(
  [...SITE_PAGES.matchAll(/^PAGE https:\/\/levibahn\.com(\/\S*)/gm)].map((m) => m[1]),
);

const LINKEDIN = 'https://www.linkedin.com/in/levibahn/';
/** Evaluator E-14: the text route itself when TEXT_ME_HREF is unset, never the home page. */
const TEXT_ME = 'sms:+17173195104';

/** Drops any key outside the allowlist: textme, linkedin, or page:<path> on the site map. */
export function buildLink(key: string, words: string): InlineLink | null {
  if (key === 'textme') return { key, words, href: process.env.TEXT_ME_HREF || TEXT_ME };
  if (key === 'linkedin') return { key, words, href: LINKEDIN };
  if (key.startsWith('page:')) {
    const path = key.slice('page:'.length);
    if (SITE_PATHS.has(path)) return { key: 'page', words, href: path };
  }
  return null;
}
