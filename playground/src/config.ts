import workletUrl from 'tinyasr-react/assets/pcm.worklet.js?url';

export const REPOSITORY = 'https://github.com/erfan-alk82/TinyASR.js';
export const NPM_PAGE = 'https://www.npmjs.com/package/tinyasr-react';

/** The voice detector that every model needs. It downloads with the first model. */
export const VOICE_DETECTOR_BYTES = 1_936_861;

/** Recordings up to this long are kept in memory, to be played. It is also the limit for files. */
export const MAX_SECONDS = 600;

/**
 * The worklet is a hosted file, so scripts need no `blob:` permission. The worker stays embedded: a
 * `blob:` worker inherits this page's Content Security Policy, a hosted one would need its own header.
 */
export const ASSETS = { workletUrl };

/** Set VITE_MANIFEST_URL to serve the models from your own host. */
const MANIFEST_URL: string | undefined = import.meta.env.VITE_MANIFEST_URL || undefined;
export const MODEL_SOURCE = MANIFEST_URL ? { manifestUrl: MANIFEST_URL } : {};
