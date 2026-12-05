// The eval and test library (portfolio-site plan §5). Invented text only: this
// repo is public, so no real record, gated or public, is ever copied here. The
// employer names are the résumé's (public); the hidden product name, the lines
// and the media ids are made up. The real library is read from the private
// store at runtime (lib/library.ts).

import { LIBRARY_KEYS, type Library, type StoredRecord } from '../lib/library.js';
import type { CounterStore } from '../lib/store.js';

/** An invented hidden product name. It is in the gated block only. */
export const FIXTURE_HIDDEN_NAME = 'Lumen';
/** The fixture's study password. Not the site's. */
export const FIXTURE_GATE = 'fixture-gate-not-the-real-one';

const records: Record<string, StoredRecord> = {
  'native-mobile-app': {
    id: 'native-mobile-app',
    privacy: 'after-unlock',
    // As in production, the title is not the hidden name; the scrub finds the record by recordId.
    title: 'Native app redesign',
    employer: 'Sallie Mae',
    neutralTitle: 'Flagship native app',
    neutralEmployer: 'A national student lender',
    years: '2023 to 2026',
    role: 'Senior Director, Experience Design',
    line: 'Fixture line: one native app, with onboarding that forks by life stage.',
    caseStudy: '/work/native-mobile-app/',
    lockedLine: 'At Sallie Mae he designed onboarding for a native app.',
    studyHero: 'study-grounds/native-mobile-app.jpg',
    media: [{ publicId: 'fixtures/lumen-onboarding', alt: 'Fixture image of an onboarding screen.', privacy: 'after-unlock' }],
  },
  'att-onboarding': {
    id: 'att-onboarding',
    privacy: 'public',
    title: 'Onboarding journey',
    employer: 'AT&T',
    years: '2019 to 2020',
    role: 'Lead product designer',
    line: 'Fixture line: the "Onboard and activate" phase of the wireless journey.',
    caseStudy: '/work/att/',
    media: [{ publicId: 'fixtures/att-journey', alt: 'Fixture image of a journey map.', privacy: 'public' }],
  },
  'northwind-dashboard': {
    id: 'northwind-dashboard',
    privacy: 'public',
    title: 'Fleet dashboard',
    employer: 'Northwind Bank',
    years: '2016 to 2017',
    role: 'Design lead',
    line: 'Fixture line: a dashboard for a fleet team, no onboarding in it.',
    media: [{ publicId: 'fixtures/northwind-private', alt: 'Fixture image kept behind the gate.', privacy: 'after-unlock' }],
  },
};

// The exact entry shapes portfolio-site's publisher writes (scripts/lib/library-publish.ts,
// fullText and lockedText): full entries first, then LOCKED entries, one blank line apart.
const publicText = [
  `[att-onboarding] AT&T, Onboarding journey, 2019 to 2020, Lead product designer. ${records['att-onboarding'].line} He designed how new wireless customers get set up and activated. Skills: onboarding, service design and journeys. Case study: /work/att/`,
  `[northwind-dashboard] Northwind Bank, Fleet dashboard, 2016 to 2017, Design lead. ${records['northwind-dashboard'].line} He designed the dashboard a fleet team reads each morning. Skills: data and dashboards.`,
  `[native-mobile-app] LOCKED. A national student lender, Flagship native app, 2023 to 2026. Locked sentence: ${records['native-mobile-app'].lockedLine} Skills: onboarding, native mobile.`,
].join('\n\n');

const gatedText = `[native-mobile-app] Sallie Mae, Native app redesign, 2023 to 2026, Senior Director, Experience Design. ${records['native-mobile-app'].line} He folded separate apps into the one ${FIXTURE_HIDDEN_NAME} app and designed its onboarding. Skills: onboarding, native mobile. Case study: /work/native-mobile-app/`;

export const FIXTURE: Library = { hash: 'fixture0001', publicText, gatedText, records, hidden: [{ name: FIXTURE_HIDDEN_NAME, recordId: 'native-mobile-app' }] };

/** Writes a library to a store the way portfolio-site's publish script will. Tests and the eval only. */
export async function seedLibrary(store: CounterStore, lib: Library) {
  const ttl = 60 * 60 * 24;
  await store.setString(LIBRARY_KEYS.blob(lib.hash, 'public'), lib.publicText, ttl);
  await store.setString(LIBRARY_KEYS.blob(lib.hash, 'gated'), lib.gatedText, ttl);
  await store.setString(LIBRARY_KEYS.blob(lib.hash, 'cards'), JSON.stringify(lib.records), ttl);
  await store.setString(LIBRARY_KEYS.blob(lib.hash, 'hidden'), JSON.stringify(lib.hidden), ttl);
  await store.setString(LIBRARY_KEYS.current, lib.hash, ttl);
}
