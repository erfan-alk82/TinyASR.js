import { useCallback, useEffect, useRef } from 'react';
import type { Transcript } from 'tinyasr-react';
import type { Loudness } from '../lib/sound';
import { Player } from './Player';
import type { PlayerHandle } from './Player';
import { SoundWords } from './SoundWords';

interface Props {
  transcript: Transcript;
  language: string;
  loudness: Loudness | undefined;
  audio: Blob | undefined;
}

/** The last word that has begun, unless its sound is over. */
function findWord(words: readonly HTMLElement[], seconds: number): HTMLElement | undefined {
  let low = 0;
  let high = words.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (Number(words[middle]!.dataset.start) <= seconds) low = middle + 1;
    else high = middle;
  }
  const word = words[low - 1];
  return word && seconds < Number(word.dataset.end) ? word : undefined;
}

/** A transcript whose words can be heard, and light up while they play. */
export function PlayableWords({ transcript, language, loudness, audio }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const player = useRef<PlayerHandle>(null);
  const words = useRef<readonly HTMLElement[]>([]);
  const lit = useRef<HTMLElement>(undefined);

  useEffect(() => {
    words.current = [...(container.current?.querySelectorAll<HTMLElement>('.word') ?? [])];
    lit.current = undefined;
  }, [transcript, loudness]);

  // Straight to the page, because React would compare every word on every frame.
  const light = useCallback((seconds: number | undefined) => {
    const word = seconds === undefined ? undefined : findWord(words.current, seconds);
    if (word === lit.current) return;
    lit.current?.removeAttribute('data-now');
    word?.setAttribute('data-now', '');
    lit.current = word;
    word?.scrollIntoView({ block: 'nearest' });
  }, []);
  const seek = useCallback((seconds: number) => player.current?.playFrom(seconds), []);

  return (
    <>
      <SoundWords
        ref={container}
        segments={transcript.segments}
        language={language}
        loudness={loudness}
        onSeek={audio && seek}
      />
      {audio && loudness && (
        <Player
          ref={player}
          audio={audio}
          loudness={loudness}
          duration={transcript.duration}
          language={language}
          onTime={light}
        />
      )}
    </>
  );
}
