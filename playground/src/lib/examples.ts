import { decodeAudio } from 'tinyasr-react';
import type { Transcript } from 'tinyasr-react';
import enUrl from '../../../tests/fixtures/en.wav?url';
import faUrl from '../../../tests/fixtures/fa.wav?url';
import transcripts from '../examples.json';
import { measureLoudness } from './sound';
import type { Loudness } from './sound';

/** examples.json is what the engine returned for these files, so the page can start with a result. */
const EXAMPLES: Record<string, { url: string; transcript: Transcript }> = {
  en: { url: enUrl, transcript: transcripts.en },
  fa: { url: faUrl, transcript: transcripts.fa },
};

export interface Example {
  language: string;
  transcript: Transcript;
  audio: Blob | undefined;
  loudness: Loudness | undefined;
}

export const hasExample = (language: string): boolean => language in EXAMPLES;

export function exampleFor(language: string): Example {
  const code = hasExample(language) ? language : 'en';
  return {
    language: code,
    transcript: EXAMPLES[code]!.transcript,
    audio: undefined,
    loudness: undefined,
  };
}

/** Adds the sound. Without it, for example in a browser that cannot decode audio, the text stays. */
export async function loadExample(example: Example): Promise<Example> {
  const response = await fetch(EXAMPLES[example.language]!.url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const audio = new Blob([await response.arrayBuffer()], { type: 'audio/wav' });
  return { ...example, audio, loudness: measureLoudness(await decodeAudio(audio)) };
}
