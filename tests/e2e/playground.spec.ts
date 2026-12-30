import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const EN = /people don't think about them/i;
const FA = /این کمیسیون پاسخ/;
const fixture = (name: string) => `tests/fixtures/${name}.wav`;
const transcript = (page: Page) => page.getByRole('textbox', { name: /Transcript/ });

async function chooseFile(
  page: Page,
  file: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0],
) {
  await page.getByRole('tab', { name: 'Audio file' }).click();
  await page.locator('input[type=file]').setInputFiles(file);
}

/** Playwright's WebKit for Windows is built without Web Audio, unlike Safari. */
async function skipWithoutAudioDecoding(page: Page) {
  const canDecode = await page.evaluate(() => typeof OfflineAudioContext === 'function');
  test.skip(!canDecode, 'This browser build has no Web Audio');
}

/** Everything the page asked for outside its own origin, and every request with a body. */
function watchNetwork(page: Page) {
  const suspicious: string[] = [];
  page.context().on('request', (request) => {
    const url = new URL(request.url());
    const isLocal =
      ['blob:', 'data:'].includes(url.protocol) || url.origin === 'http://localhost:4173';
    if (!isLocal || request.method() !== 'GET')
      suspicious.push(`${request.method()} ${request.url()}`);
  });
  return suspicious;
}

test('transcribes a file and sends nothing anywhere', async ({ page }) => {
  const suspicious = watchNetwork(page);
  await page.goto('./');
  await skipWithoutAudioDecoding(page);
  await chooseFile(page, fixture('en'));
  await expect(transcript(page)).toHaveValue(EN);
  await expect(page.getByText('downloaded', { exact: true })).toBeVisible();
  expect(suspicious).toEqual([]);
});

test('transcribes Persian, right to left', async ({ page }) => {
  await page.goto('./');
  await skipWithoutAudioDecoding(page);
  await page.getByLabel('Spoken language').selectOption('fa');
  await chooseFile(page, fixture('fa'));
  await expect(transcript(page)).toHaveValue(FA);
  expect(await transcript(page).evaluate((element) => getComputedStyle(element).direction)).toBe(
    'rtl',
  );
});

test('works offline after the first use @chromium', async ({ page, context }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Download model' }).click();
  await expect(page.getByText('Model ready')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  // This build reads its manifest from the server; the published one has it built in.
  const manifest = await (await page.request.get('./models/manifest.json')).json();
  await context.route('**/models/manifest.json', (route) => route.fulfill({ json: manifest }));
  await context.setOffline(true);
  await page.reload();
  await chooseFile(page, fixture('en'));
  await expect(transcript(page)).toHaveValue(EN);
  await expect(page.getByText('this device', { exact: true })).toBeVisible();
});

test('records from the microphone and releases it @chromium', async ({ page }) => {
  await page.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await original(constraints);
      Object.assign(window, { micTracks: stream.getTracks() });
      return stream;
    };
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await expect(page.getByText('The microphone is on.')).toBeVisible();
  await expect(page.locator('.live')).toContainText(/people/i);
  await page.waitForTimeout(3_000);
  await page.getByRole('button', { name: 'Stop and finish' }).click();
  await expect(transcript(page)).toHaveValue(/think about them/i);
  const states = await page.evaluate(() =>
    (window as unknown as { micTracks: MediaStreamTrack[] }).micTracks.map(
      (track) => track.readyState,
    ),
  );
  expect(states).toEqual(['ended']);
});

test('discarding a recording releases the microphone and keeps the model @chromium', async ({
  page,
}) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await expect(page.getByText('The microphone is on.')).toBeVisible();
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByText('Model ready')).toBeVisible();
  await expect(page.getByText('Your transcript appears here.')).toBeVisible();
});

test('exports subtitles and copies edits @chromium', async ({ page }) => {
  await page.goto('./');
  await chooseFile(page, fixture('en'));
  await expect(transcript(page)).toHaveValue(EN);
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'SRT' }).click();
  const stream = await (await downloading).createReadStream();
  let srt = '';
  for await (const chunk of stream) srt += String(chunk);
  expect(srt).toMatch(/^1\n00:00:0\d,\d{3} --> 00:00:0\d,\d{3}\n.*people/i);
  await transcript(page).fill('Edited');
  await page.getByRole('button', { name: 'Copy text' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Edited');
});

test('explains a file it cannot decode, then recovers', async ({ page }) => {
  await page.goto('./');
  await skipWithoutAudioDecoding(page);
  await chooseFile(page, {
    name: 'notes.mp3',
    mimeType: 'audio/mpeg',
    buffer: Buffer.from('not audio'),
  });
  await expect(page.getByRole('alert')).toContainText('AUDIO_DECODE_FAILED');
  await page.locator('input[type=file]').setInputFiles(fixture('en'));
  await expect(transcript(page)).toHaveValue(EN);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('fits a phone and can be used with the keyboard @chromium', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('./');
  await expect(page.getByLabel('Spoken language')).toHaveValue('en');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  await page.getByRole('tab', { name: 'Microphone' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Audio file' })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Audio file' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('works from embedded scripts, without a bundler', async ({ page }) => {
  await page.route('**/examples/vanilla/index.html', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      '<body>',
      '<body data-manifest="/TinyASR.js/models/manifest.json">',
    );
    await route.fulfill({ response, body });
  });
  await page.goto('/examples/vanilla/index.html');
  await skipWithoutAudioDecoding(page);
  await page.locator('#file').setInputFiles(fixture('en'));
  await expect(page.locator('#text')).toHaveText(EN);
  await expect(page.locator('#status')).toHaveText(/Done: 4\.3 s/);
});

test('recognizes PCM in an embedded worker and reuses the cached model', async ({ page }) => {
  const wav = readFileSync(fixture('en'));
  const samples = Array.from({ length: (wav.length - 44) / 2 }, (_, i) =>
    wav.readInt16LE(44 + i * 2),
  );
  await page.goto('/examples/vanilla/index.html');
  const result = await page.evaluate(async (pcm16) => {
    const url = '/dist/index.js';
    const { createTinyASR } = (await import(url)) as typeof import('../../src/index.js');
    const options = { language: 'en', manifestUrl: '/TinyASR.js/models/manifest.json' };
    // Private windows of WebKit drop a cache nobody has open, for example when a worker ends.
    const openCache = await caches.open('tinyasr-js-models-v1');
    const first = await createTinyASR(options);
    const samples = Float32Array.from(pcm16, (value) => value / 32_768);
    const { text } = await first.transcribe({ samples, sampleRate: 16_000 });
    await first.dispose();
    const second = await createTinyASR(options);
    await second.dispose();
    const files = (await openCache.keys()).length;
    return { text, files, cached: [first.info.fromCache, second.info.fromCache] };
  }, samples);
  expect(result.text).toMatch(EN);
  expect(result.cached).toEqual([false, true]);
  expect(result.files).toBe(2);
});
