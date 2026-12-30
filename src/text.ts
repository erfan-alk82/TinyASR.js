import type { Segment, Word } from './types.js';

/** Writes words as text, with a space between them except where the language has none. */
export const joinWords = (words: readonly Word[]): string =>
  words.reduce((text, word) => text + (text && !word.join ? ' ' : '') + word.text, '');

export const joinSegments = (segments: readonly Segment[]): string =>
  segments.reduce(
    (text, segment) => text + (text && !segment.words?.[0]?.join ? ' ' : '') + segment.text,
    '',
  );

export function toSegment(id: string, words: Word[]): Segment {
  const first = words[0];
  const last = words.at(-1);
  return {
    id,
    text: joinWords(words),
    ...(first && last && { start: first.start, end: last.end, words }),
  };
}
