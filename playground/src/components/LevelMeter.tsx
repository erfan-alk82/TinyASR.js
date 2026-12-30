import { useImperativeHandle, useRef } from 'react';
import type { Ref } from 'react';

export interface LevelMeterHandle {
  push: (level: number) => void;
}

const BARS = 64;
/** Speech is rarely louder than this (RMS), so it fills the meter. */
const FULL_SCALE = 0.25;

/** Recent loudness, newest at the right. Drawn directly, because levels arrive 23 times a second. */
export function LevelMeter({ ref }: { ref: Ref<LevelMeterHandle> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const levels = useRef<number[]>([]);

  useImperativeHandle(ref, () => ({
    push(level) {
      levels.current = [...levels.current, Math.min(1, level / FULL_SCALE)].slice(-BARS);
      const element = canvas.current;
      const context = element?.getContext('2d');
      if (!element || !context) return;
      const { width, height } = element;
      const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const shown = isStill ? Array<number>(BARS).fill(levels.current.at(-1) ?? 0) : levels.current;
      const step = width / BARS;
      context.clearRect(0, 0, width, height);
      context.fillStyle = getComputedStyle(element).color;
      shown.forEach((value, i) => {
        const bar = Math.max(4, Math.sqrt(value) * height);
        const x = width - (shown.length - i) * step;
        context.fillRect(x, (height - bar) / 2, step * 0.55, bar);
      });
    },
  }));

  return <canvas ref={canvas} className="meter" width={768} height={96} aria-hidden="true" />;
}
