// The catalog contract (plan §3.7a): component names and fields only, no record
// content. TRIAL BRANCH (plan §3.7b): both arms carry these same objects; only the
// wire encoding differs.

export interface MediaFrame {
  kind: 'media';
  src: string;
  alt: string;
  width: number;
  height: number;
  caption?: string;
}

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

export interface InlineLink {
  key: 'textme' | 'linkedin' | 'page';
  words: string;
  href: string;
}

/** The More control has no payload in either arm: the renderer draws it from the card count. */
export const CATALOG = ['ProjectCard', 'MediaFrame', 'LockedCard', 'InlineLink', 'MoreControl'] as const;
