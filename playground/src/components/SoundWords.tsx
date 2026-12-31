import { memo } from 'react';
import type { MouseEvent, Ref } from 'react';
import type { Segment, Word } from 'tinyasr-react';
import { formatClock } from '../format';
import { directionOf } from '../lib/languages';
import { outline, soundEndOf } from '../lib/sound';
import type { Loudness } from '../lib/sound';

interface Props {
  segments: readonly Segment[];
  language: string;
  /** Without it the words stand alone. */
  loudness?: Loudness | undefined;
  /** Makes words and times play from there. */
  onSeek?: ((seconds: number) => void) | undefined;
  ref?: Ref<HTMLDivElement>;
}

const NO_WORDS: readonly Word[] = [];

const SoundWord = memo(function SoundWord({
  word,
  soundEnd,
  loudness,
}: {
  word: Word;
  soundEnd: number;
  loudness: Loudness | undefined;
}) {
  const shape = loudness && outline(loudness, word.start, soundEnd);
  return (
    <span className="word" data-start={word.start} data-end={soundEnd}>
      {shape && (
        <svg viewBox={`0 0 ${shape.width} 2`} preserveAspectRatio="none" aria-hidden="true">
          <path d={shape.path} />
        </svg>
      )}
      <span>{word.text}</span>
    </span>
  );
});

const Row = memo(function Row({
  words,
  nextStart,
  loudness,
  canSeek,
}: {
  words: readonly Word[];
  /** Of the next sentence. */
  nextStart: number;
  loudness: Loudness | undefined;
  canSeek: boolean;
}) {
  const start = words[0]?.start ?? 0;
  const clock = formatClock(start);
  return (
    <div className="row">
      {canSeek ? (
        <button type="button" className="time" data-start={start} aria-label={`Play from ${clock}`}>
          {clock}
        </button>
      ) : (
        <span className="time">{clock}</span>
      )}
      <p>
        {words.map((word, i) => (
          // Real spaces, so that selecting and copying gives normal text.
          <span key={word.start + word.text}>
            {i > 0 && !word.join && ' '}
            <SoundWord
              word={word}
              soundEnd={soundEndOf(word, words[i + 1]?.start ?? nextStart)}
              loudness={loudness}
            />
          </span>
        ))}
      </p>
    </div>
  );
});

/**
 * The transcript with the sound of every word drawn above it. A click anywhere on a word plays it;
 * with the keyboard, each sentence has its time as a button.
 */
export const SoundWords = memo(function SoundWords(props: Props) {
  const { segments, language, loudness, onSeek, ref } = props;
  const seek = (event: MouseEvent) => {
    const target = (event.target as Element).closest<HTMLElement>('[data-start]');
    // Dragging over words selects them.
    if (target && !getSelection()?.toString()) onSeek?.(Number(target.dataset.start));
  };
  return (
    <div
      className="sound-words"
      data-playable={onSeek ? '' : undefined}
      lang={language}
      dir={directionOf(language)}
      ref={ref}
      onClick={seek}
    >
      {segments.map(({ id, words }, i) => (
        <Row
          key={id}
          words={words ?? NO_WORDS}
          nextStart={segments[i + 1]?.start ?? Infinity}
          loudness={loudness}
          canSeek={!!onSeek}
        />
      ))}
    </div>
  );
});
