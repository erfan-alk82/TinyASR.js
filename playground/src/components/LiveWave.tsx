import { useEffect, useRef } from 'react';
import { LEVELS_PER_SECOND } from '../lib/sound';
import type { Tape } from '../lib/sound';

const VISIBLE_SECONDS = 6;
/** Until something louder arrives, so that silence looks silent. */
const QUIET_PEAK = 0.03;
const BAR = 3;
const GAP = 2;

function draw(canvas: HTMLCanvasElement, tape: Tape, isRightToLeft: boolean): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  const scale = devicePixelRatio;
  const { clientWidth: width, clientHeight: height } = canvas;
  if (canvas.width !== Math.round(width * scale)) canvas.width = Math.round(width * scale);
  if (canvas.height !== Math.round(height * scale)) canvas.height = Math.round(height * scale);
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, width, height);
  context.fillStyle = getComputedStyle(canvas).color;

  const bars = Math.floor(width / (BAR + GAP));
  const levelsPerBar = Math.max(1, Math.round((VISIBLE_SECONDS * LEVELS_PER_SECOND) / bars));
  const peak = Math.max(QUIET_PEAK, tape.peak);
  // Bars stand for fixed stretches of time, so each keeps its height while it moves away.
  const newest = Math.ceil(tape.levels.length / levelsPerBar);
  for (let i = 0; i < bars; i++) {
    const from = (newest - 1 - i) * levelsPerBar;
    const levels = from < 0 ? [] : tape.levels.slice(from, from + levelsPerBar);
    const level = Math.min(1, Math.max(0, ...levels) / peak) ** 0.7;
    const size = Math.max(BAR, level * height);
    const x = isRightToLeft ? i * (BAR + GAP) : width - BAR - i * (BAR + GAP);
    context.beginPath();
    context.roundRect(x, (height - size) / 2, BAR, size, BAR / 2);
    context.fill();
  }
}

/** The last seconds of the microphone. New sound enters where the next word will be written. */
export function LiveWave({ tape, isRightToLeft }: { tape: Tape; isRightToLeft: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let frame = 0;
    const follow = () => {
      draw(canvas.current!, tape, isRightToLeft);
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [tape, isRightToLeft]);
  return <canvas ref={canvas} className="live-wave" aria-hidden="true" />;
}
