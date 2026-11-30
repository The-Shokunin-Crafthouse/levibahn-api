// TRIAL FIXTURE (plan §3.7b): the onboarding answer's records, copied from the
// Gate 2 comp (portfolio-site PR 266, frames.html CARDS). The library on main has
// no records yet, so the trial's store is this file. Builds every component on
// the server; the model only names ids and link keys.

import type { Card, InlineLink, MediaFrame } from './contract.js';

const SITE = 'https://levibahn.com';

interface FixtureRecord {
  id: string;
  privacy: 'public' | 'after-unlock';
  title: string;
  employer: string;
  neutralTitle?: string;
  neutralEmployer?: string;
  years: string;
  role: string;
  line: string;
  lockedLine?: string;
  caseStudy: string;
  media: { src: string; alt: string };
}

export const FIXTURE_RECORDS: Record<string, FixtureRecord> = {
  att: {
    id: 'att',
    privacy: 'public',
    title: 'Mix n Match',
    employer: 'AT&T',
    years: '2019 to 2020',
    role: 'Lead product designer',
    line: 'Designed the buy flow that lets every line choose its own plan: 12% more multi-line sales, 9% fewer abandoned carts.',
    caseStudy: '/work/att/',
    media: { src: `${SITE}/home/work/att-wide-screen@1x.webp`, alt: 'The plan picker, one plan chosen per line.' },
  },
  'native-mobile-app': {
    id: 'native-mobile-app',
    privacy: 'after-unlock',
    title: 'Sallie Mae app',
    employer: 'Sallie Mae',
    neutralTitle: 'Flagship native app',
    neutralEmployer: 'A national student lender',
    years: '2023 to 2026',
    role: 'Senior Director, Experience Design',
    line: 'Folded a set of separate apps into one native app, with onboarding forked by life stage.',
    lockedLine: 'The full story and the screens open with the study password.',
    caseStudy: '/work/native-mobile-app/',
    media: { src: `${SITE}/study-grounds/native-mobile-app.jpg`, alt: '' },
  },
};

const LINKS: Record<string, string> = {
  textme: 'sms:+10000000000', // placeholder in the trial; the real number lives in the server env
  linkedin: 'https://www.linkedin.com/in/levibahn/',
};

function frame(src: string, alt: string): MediaFrame {
  return { kind: 'media', src, alt, width: 960, height: 402 }; // 2.39:1
}

/** Drops any id outside the store. A locked visitor gets the locked card for after-unlock records. */
export function buildCards(ids: string[], unlocked: boolean): Card[] {
  const out: Card[] = [];
  for (const id of ids) {
    const r = FIXTURE_RECORDS[id];
    if (!r) continue;
    if (r.privacy === 'after-unlock' && !unlocked) {
      out.push({
        kind: 'locked',
        id: r.id,
        neutralTitle: r.neutralTitle!,
        neutralEmployer: r.neutralEmployer!,
        years: r.years,
        role: r.role,
        lockedLine: r.lockedLine!,
        media: frame(r.media.src, ''),
        unlockPath: r.caseStudy,
      });
    } else {
      out.push({
        kind: 'project',
        id: r.id,
        title: r.title,
        employer: r.employer,
        years: r.years,
        role: r.role,
        line: r.line,
        caseStudyPath: r.caseStudy,
        thumb: frame(r.media.src, r.media.alt),
      });
    }
  }
  return out;
}

/** Drops any key outside the allowlist. `page:` paths must be in the site map (trial: /work/ only). */
export function buildLink(key: string, words: string): InlineLink | null {
  if (key === 'textme' || key === 'linkedin') return { key, words, href: LINKS[key] };
  if (key.startsWith('page:')) {
    const path = key.slice(5);
    if (/^\/work\/[a-z0-9-]+\/$/.test(path)) return { key: 'page', words, href: path };
  }
  return null;
}
