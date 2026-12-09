import type { ReactNode } from 'react';

import { personaOf, type Summary } from '@/core';

import type { CardProps } from '../kit';
import { ArtistsCard } from './Artists';
import { ClockCard } from './Clock';
import { HighlightsCard, highlightsOf } from './Highlights';
import { IntroCard } from './Intro';
import { MinutesCard } from './Minutes';
import { SongsCard } from './Songs';
import { SummaryCard } from './Summary';
import { TopSongCard } from './TopSong';

export type CardSpec = {
  key: string;
  /** How long the card stays before the story moves on by itself. */
  ms: number;
  /** Has its own buttons (touches reach it instead of the tap zones). */
  interactive?: boolean;
  render: (p: CardProps) => ReactNode;
};

/** The story's cards for a summary, skipping the ones it has nothing for. The last is the shareable summary. */
export function buildCards(s: Summary): CardSpec[] {
  const summary: CardSpec = { key: 'summary', ms: 0, interactive: true, render: (p) => <SummaryCard {...p} /> };
  const cards: CardSpec[] = [{ key: 'intro', ms: 6_000, render: (p) => <IntroCard {...p} /> }];
  if (s.plays === 0 && s.ms < 60_000) return [...cards, summary];

  cards.push({ key: 'minutes', ms: 8_500, render: (p) => <MinutesCard {...p} /> });
  if (personaOf(s)) cards.push({ key: 'clock', ms: 8_500, render: (p) => <ClockCard {...p} /> });
  if (s.artists.length) cards.push({ key: 'artists', ms: 7_500, render: (p) => <ArtistsCard {...p} /> });
  if (s.tracks.length) cards.push({ key: 'top-song', ms: 11_500, render: (p) => <TopSongCard {...p} /> });
  if (s.tracks.length >= 3) cards.push({ key: 'songs', ms: 7_500, render: (p) => <SongsCard {...p} /> });
  if (highlightsOf(s).length) cards.push({ key: 'highlights', ms: 8_000, render: (p) => <HighlightsCard {...p} /> });
  cards.push(summary);
  return cards;
}
