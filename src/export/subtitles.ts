import { TinyASRError } from '../errors.js';
import { joinWords } from '../text.js';
import type { Segment, Transcript, Word } from '../types.js';

export interface SubtitleOptions {
  /** Longest text of one cue. Default: 84, two lines of 42. */
  maxCharacters?: number;
  /** Longest time one cue stays, in seconds. Default: 6. */
  maxSeconds?: number;
}

interface Cue {
  start: number;
  end: number;
  text: string;
}

const SENTENCE_END = /[.!?؟。！？।…]["'”»)\]]*$/u;

function toCue(segment: Segment): Cue {
  const { start, end, text } = segment;
  if (start === undefined || end === undefined || !(start >= 0) || !(end >= start)) {
    throw new TinyASRError('INVALID_ARGUMENT', `Segment ${segment.id} has no valid timestamps`);
  }
  return { start, end, text };
}

/** Splits a segment at sentence ends and where a cue would get too long to read. */
function splitSegment(segment: Segment, options: Required<SubtitleOptions>): Cue[] {
  const { words } = segment;
  if (!words?.length) return [toCue(segment)];
  const groups: Word[][] = [];
  for (const word of words) {
    const group = groups.at(-1);
    const fits =
      group !== undefined &&
      !SENTENCE_END.test(group.at(-1)!.text) &&
      joinWords([...group, word]).length <= options.maxCharacters &&
      word.end - group[0]!.start <= options.maxSeconds;
    if (fits) group.push(word);
    else groups.push([word]);
  }
  return groups.map((group) =>
    toCue({
      id: segment.id,
      text: joinWords(group),
      start: group[0]!.start,
      end: group.at(-1)!.end,
    }),
  );
}

function toCues(transcript: Transcript, options: SubtitleOptions): Cue[] {
  const { maxCharacters = 84, maxSeconds = 6 } = options;
  return transcript.segments
    .filter(({ text }) => text.trim())
    .flatMap((segment) => splitSegment(segment, { maxCharacters, maxSeconds }));
}

function formatTime(seconds: number, separator: ',' | '.'): string {
  const total = Math.round(seconds * 1_000);
  const pad = (value: number, length = 2) => String(value).padStart(length, '0');
  const [hours, minutes] = [Math.floor(total / 3_600_000), Math.floor(total / 60_000) % 60];
  const rest = `${pad(Math.floor(total / 1_000) % 60)}${separator}${pad(total % 1_000, 3)}`;
  return `${pad(hours)}:${pad(minutes)}:${rest}`;
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** SubRip subtitles. Throws INVALID_ARGUMENT when a segment has no timestamps. */
export function toSRT(transcript: Transcript, options: SubtitleOptions = {}): string {
  return toCues(transcript, options)
    .map(({ start, end, text }, i) => {
      const time = `${formatTime(start, ',')} --> ${formatTime(end, ',')}`;
      return `${i + 1}\n${time}\n${oneLine(text)}\n`;
    })
    .join('\n');
}

/** WebVTT subtitles. Throws INVALID_ARGUMENT when a segment has no timestamps. */
export function toVTT(transcript: Transcript, options: SubtitleOptions = {}): string {
  const escape = (text: string) =>
    text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const cues = toCues(transcript, options).map(({ start, end, text }) => {
    const time = `${formatTime(start, '.')} --> ${formatTime(end, '.')}`;
    return `${time}\n${escape(oneLine(text))}\n`;
  });
  return ['WEBVTT\n', ...cues].join('\n');
}
