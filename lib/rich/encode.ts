// The rich answer's wire shape: the NDJSON events of plan §3.7 (Arm P, which won
// the card-format trial; Arm A, A2UI, was deleted after the trial, decisions.md).

import type { Card, InlineLink } from './contract.js';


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
