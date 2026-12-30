import { describe, expect, test } from 'vitest';
import { toSRT, toVTT } from '../../src/export/subtitles.js';
import { joinSegments, toSegment } from '../../src/text.js';
import type { Segment, Transcript, Word } from '../../src/types.js';

const word = (text: string, start: number, end: number, join?: boolean): Word => ({
  text,
  start,
  end,
  ...(join && { join }),
});
const transcript = (...segments: Segment[]): Transcript => ({
  text: joinSegments(segments),
  language: 'en',
  duration: 10,
  segments,
});

describe('text', () => {
  test('leaves out spaces where the engine says so', () => {
    const first = toSegment('0', [word('你', 0, 1), word('好', 1, 2, true)]);
    const second = toSegment('1', [word('吗', 2, 3, true)]);
    expect(joinSegments([first, second])).toBe('你好吗');
    expect(joinSegments([first, toSegment('1', [word('ok', 2, 3)])])).toBe('你好 ok');
  });

  test('omits times of an empty segment instead of inventing them', () => {
    expect(toSegment('0', [])).toEqual({ id: '0', text: '' });
  });
});

describe('subtitles', () => {
  test('writes SRT with one cue per sentence', () => {
    const words = [
      word('Hello', 0.5, 0.9),
      word('there.', 1, 1.4),
      word('Bye.', 3661.2, 3661.9996),
    ];
    expect(toSRT(transcript(toSegment('0', words)))).toBe(
      '1\n00:00:00,500 --> 00:00:01,400\nHello there.\n\n2\n01:01:01,200 --> 01:01:02,000\nBye.\n',
    );
  });

  test('writes VTT and escapes markup', () => {
    const segment = { id: '0', text: '<b>A & B</b>\n\n--> x', start: 0, end: 1 };
    expect(toVTT(transcript(segment))).toBe(
      'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n&lt;b&gt;A &amp; B&lt;/b&gt; --&gt; x\n',
    );
  });

  test('splits long cues by length and by time', () => {
    const words = Array.from({ length: 6 }, (_, i) => word('word', i * 2, i * 2 + 1));
    const cues = (options: object) =>
      toSRT(transcript(toSegment('0', words)), options).match(/-->/g)!.length;
    expect(cues({ maxSeconds: 100 })).toBe(1);
    expect(cues({ maxSeconds: 3 })).toBe(3);
    expect(cues({ maxSeconds: 100, maxCharacters: 9 })).toBe(3);
  });

  test.each([{}, { start: 2, end: 1 }, { start: -1, end: 1 }, { start: Number.NaN, end: 1 }])(
    'rejects a segment timed %o',
    (times) => {
      expect(() => toSRT(transcript({ id: '7', text: 'x', ...times }))).toThrow(/Segment 7/);
    },
  );

  test('writes an empty file for silence', () => {
    expect(toSRT(transcript())).toBe('');
    expect(toVTT(transcript())).toBe('WEBVTT\n');
  });
});
