// TRIAL (plan §3.7b): the two wire shapes for one rich answer.
// Arm P: NDJSON events of §3.7. Arm A: the same NDJSON text lines, with each link
// and the card list sent as A2UI v1.0 createSurface messages from the custom
// catalog in catalog.json. Text stays a plain line in both arms, so time to first
// word cannot differ by encoding.

import type { Card, InlineLink } from './contract.js';

export type Arm = 'P' | 'A';
export const CATALOG_ID = 'levibahn.com:smartypants-proof/1';

export interface Encoder {
  text(v: string): string;
  link(l: InlineLink): string;
  cards(cards: Card[]): string;
  end(remaining: number): string;
}

const line = (o: unknown) => JSON.stringify(o) + '\n';

export const plain: Encoder = {
  text: (v) => line({ t: 'text', v }),
  link: (l) => line({ t: 'link', ...l }),
  cards: (cards) => line({ t: 'cards', v: cards }),
  end: (remaining) => line({ t: 'end', remaining }),
};

type A2uiComponent = Record<string, unknown> & { id: string; component: string };

export function a2uiLink(l: InlineLink, n: number) {
  return [
    {
      version: '1.0',
      createSurface: {
        surfaceId: `link-${n}`,
        catalogId: CATALOG_ID,
        components: [{ id: 'root', component: 'InlineLink', key: l.key, words: l.words, href: l.href }],
      },
    },
  ];
}

export function a2uiCards(cards: Card[], n: number) {
  const components: A2uiComponent[] = [];
  const children: string[] = [];
  // Component ids must be UAX #31 identifiers, so record slugs travel as recordId.
  cards.forEach((c, i) => {
    const cardId = `card_${i}`;
    const media = c.kind === 'project' ? c.thumb : c.media;
    const mediaId = media ? `media_${i}` : undefined;
    if (c.kind === 'project') {
      const { kind: _k, id, thumb: _t, ...rest } = c;
      components.push({ id: cardId, component: 'ProjectCard', recordId: id, ...rest, ...(mediaId ? { thumb: mediaId } : {}) });
    } else {
      const { kind: _k, id, media: _m, ...rest } = c;
      components.push({ id: cardId, component: 'LockedCard', recordId: id, ...rest, media: mediaId! });
    }
    if (media && mediaId) {
      const { kind: _k, ...m } = media;
      components.push({ id: mediaId, component: 'MediaFrame', ...m });
    }
    children.push(cardId);
  });
  components.unshift({ id: 'root', component: 'Proof', children });
  return [{ version: '1.0', createSurface: { surfaceId: `proof-${n}`, catalogId: CATALOG_ID, components } }];
}

export function a2uiEncoder(): Encoder {
  let n = 0;
  return {
    text: plain.text,
    link: (l) => line({ t: 'a2ui', v: a2uiLink(l, ++n) }),
    cards: (cards) => line({ t: 'a2ui', v: a2uiCards(cards, ++n) }),
    end: plain.end,
  };
}

export const encoderFor = (arm: Arm): Encoder => (arm === 'A' ? a2uiEncoder() : plain);
