import workletUrl from 'tinyasr-react/assets/pcm.worklet.js?url';

export const REPOSITORY = 'https://github.com/erfan-alk82/TinyASR.js';

/**
 * The worklet is a hosted file, so scripts need no `blob:` permission. The worker stays embedded: a
 * `blob:` worker inherits this page's Content Security Policy, a hosted one would need its own header.
 */
export const ASSETS = { workletUrl };

/** Set VITE_MANIFEST_URL to serve the models from your own host. */
export const MANIFEST_URL: string | undefined = import.meta.env.VITE_MANIFEST_URL || undefined;

/** Loading states of the select-like controls and buttons depend on these. */
export const BUSY_STATUSES = ['loading', 'recording', 'processing'];
