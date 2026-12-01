// The catalog contract (portfolio-site plan §3.7a, spec 60 amendment 2026-11-30
// item 8). Component names and fields only: no record content, so it is safe in
// this public repo (a test checks every string literal here is a contract name).
//
// levibahn-api is the producer; the Next.js site and the Flutter rebuild are the
// renderers. Each renderer keeps a generated copy of CATALOG_FIELDS and a test
// that fails when its copy differs (learning #245). Adding a component, or a
// field to one, is a logged decision.
//
// Wire shape (Arm P, plain NDJSON, chosen by the step 6 trial, portfolio-site
// PR 272): one JSON object per line, `t` naming the event.

/** The five components a rich answer may hold. MoreControl has no payload. */
export const CATALOG = ['ProjectCard', 'MediaFrame', 'LockedCard', 'InlineLink', 'MoreControl'] as const;
export type ComponentName = (typeof CATALOG)[number];

/** Media frame: always 2.39:1. `src` is a public delivery URL, or a signed one after the gate check. */
export interface MediaFrame {
  kind: 'media';
  src: string;
  alt: string;
  width: number;
  height: number;
  caption?: string;
  /** Delivery URLs at 640 and 1280 with width descriptors (Evaluator E-16). */
  srcSet?: string;
}

/** A public record, or an after-unlock record for an unlocked visitor. */
export interface ProjectCard {
  kind: 'project';
  id: string;
  title: string;
  employer: string;
  years: string;
  role: string;
  line: string;
  caseStudyPath?: string;
  thumb?: MediaFrame;
}

/** An after-unlock record for a locked visitor: neutral names, the study hero only. */
export interface LockedCard {
  kind: 'locked';
  id: string;
  neutralTitle: string;
  neutralEmployer: string;
  years: string;
  role: string;
  lockedLine: string;
  media: MediaFrame;
  unlockPath: string;
}

export type Card = ProjectCard | LockedCard;

export type LinkKey = 'textme' | 'linkedin' | 'page';

/** Inside the summary text. The renderer takes `href` from its own allowlist table (spec 60 §10). */
export interface InlineLink {
  key: LinkKey;
  words: string;
  href: string;
}

/** Every field each component may carry. Anything else fails the server's tests and is dropped by a renderer. */
export const CATALOG_FIELDS: Record<Card['kind'] | MediaFrame['kind'], readonly string[]> = {
  project: ['kind', 'id', 'title', 'employer', 'years', 'role', 'line', 'caseStudyPath', 'thumb'],
  locked: ['kind', 'id', 'neutralTitle', 'neutralEmployer', 'years', 'role', 'lockedLine', 'media', 'unlockPath'],
  media: ['kind', 'src', 'alt', 'width', 'height', 'caption', 'srcSet'],
};

export const LINK_FIELDS: readonly string[] = ['key', 'words', 'href'];
export const LINK_KEYS: readonly LinkKey[] = ['textme', 'linkedin', 'page'];

/** The four events of a rich answer, in order: text and link while streaming, one cards after the text, then end. */
export type RichEvent =
  | { t: 'text'; v: string }
  | ({ t: 'link' } & InlineLink)
  | { t: 'cards'; v: Card[] }
  | { t: 'end'; remaining: number };
