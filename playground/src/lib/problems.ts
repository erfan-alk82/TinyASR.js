import { TinyASRError } from 'tinyasr-react';
import type { ErrorCode } from 'tinyasr-react';

/** What the reader can do about it. */
const ADVICE: Partial<Record<ErrorCode, string>> = {
  UNSUPPORTED_BROWSER:
    'This browser lacks something the recognizer needs. Try a current version of Chrome, Edge, Firefox or Safari.',
  MODEL_DOWNLOAD_FAILED: 'The download failed. Check your connection, then try again.',
  MODEL_INTEGRITY_FAILED: 'The downloaded file is damaged, so it was not used. Try again.',
  MIC_PERMISSION_DENIED:
    'The microphone is blocked. Allow it for this page in your browser’s site settings, then start again.',
  MIC_UNAVAILABLE: 'No microphone was found. Connect one and start again, or open a file.',
  AUDIO_DECODE_FAILED:
    'This browser cannot read that file. Try an MP3, WAV, M4A or WebM recording.',
  AUDIO_TOO_LARGE: 'That recording is too long. The limit here is 10 minutes and 50 MB.',
  AUDIO_OVERRUN:
    'This device recognizes speech slower than you speak. Make the recording first, then open it as a file.',
  WORKER_FAILED: 'The recognizer stopped. Start again to reload it.',
};

export interface Problem {
  code: string;
  text: string;
}

export function describeProblem(error: unknown): Problem {
  if (error instanceof TinyASRError) {
    return { code: error.code, text: ADVICE[error.code] ?? `${error.message}.` };
  }
  return { code: 'UNKNOWN', text: error instanceof Error ? error.message : String(error) };
}
