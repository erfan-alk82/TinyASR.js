import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, Ref } from 'react';
import { formatClock } from '../format';
import { directionOf } from '../lib/languages';
import { outline } from '../lib/sound';
import type { Loudness } from '../lib/sound';
import { PauseIcon, PlayIcon } from './icons';

const OVERVIEW_POINTS = 240;
const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const KEY_STEP_SECONDS = 1;

export interface PlayerHandle {
  playFrom(seconds: number): void;
}

interface Props {
  audio: Blob;
  loudness: Loudness;
  duration: number;
  language: string;
  /** Called on every frame while playing, and after a jump. Undefined at the end. */
  onTime: (seconds: number | undefined) => void;
  ref?: Ref<PlayerHandle>;
}

export function Player({ audio: blob, loudness, duration, language, onTime, ref }: Props) {
  const audio = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const direction = directionOf(language);
  const shape = useMemo(
    () => outline(loudness, 0, duration, OVERVIEW_POINTS),
    [loudness, duration],
  );

  useEffect(() => {
    const element = audio.current!;
    const url = URL.createObjectURL(blob);
    element.src = url;
    return () => {
      element.removeAttribute('src');
      URL.revokeObjectURL(url);
    };
  }, [blob]);

  useEffect(() => {
    if (!isPlaying) return;
    let frame = 0;
    const follow = () => {
      const now = audio.current!.currentTime;
      setTime(now);
      onTime(now);
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [isPlaying, onTime]);

  const jump = (seconds: number) => {
    const target = Math.max(0, Math.min(duration, seconds));
    audio.current!.currentTime = target;
    setTime(target);
    onTime(target);
  };
  // A jump can interrupt a play request, which then rejects without meaning a failure.
  const play = () => void audio.current!.play().catch(() => undefined);
  useImperativeHandle(ref, () => ({
    playFrom: (seconds) => {
      jump(seconds);
      play();
    },
  }));

  const onKeyDown = (event: KeyboardEvent) => {
    const forward = direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    jump(time + (event.key === forward ? KEY_STEP_SECONDS : -KEY_STEP_SECONDS));
  };

  return (
    <div className="player">
      <audio
        ref={audio}
        preload="auto"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setTime(0);
          onTime(undefined);
        }}
      />
      <button
        type="button"
        className="play"
        aria-label={isPlaying ? 'Pause' : 'Play'}
        onClick={() => (isPlaying ? audio.current!.pause() : play())}
      >
        {isPlaying ? <PauseIcon /> : <PlayIcon />}
      </button>
      <div
        className="scrubber"
        dir={direction}
        style={{ '--played': duration ? time / duration : 0 } as React.CSSProperties}
      >
        {['rest', 'played'].map((part) => (
          <svg
            key={part}
            className={part}
            viewBox={`0 0 ${shape.width} 2`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d={shape.path} />
          </svg>
        ))}
        <input
          type="range"
          aria-label="Position"
          aria-valuetext={`${formatClock(time)} of ${formatClock(duration)}`}
          min={0}
          max={duration}
          step={0.01}
          value={time}
          onKeyDown={onKeyDown}
          onChange={(event) => jump(Number(event.target.value))}
        />
      </div>
      <span className="clock">
        {formatClock(time)} / {formatClock(duration)}
      </span>
      <select
        aria-label="Speed"
        defaultValue={1}
        onChange={(event) => (audio.current!.playbackRate = Number(event.target.value))}
      >
        {SPEEDS.map((speed) => (
          <option key={speed} value={speed}>
            {speed}×
          </option>
        ))}
      </select>
    </div>
  );
}
