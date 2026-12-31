import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const EN = /people don't think about them/i;
const FA = /این کمیسیون پاسخ/;
const fixture = (name: string) => `tests/fixtures/${name}.wav`;
const language = (page: Page) => page.getByLabel('Spoken language');
/** The words of a finished result; the example shown at first has no "Edit text" button. */
const words = (page: Page) =>
  page.locator('.stage-body').filter({ hasText: 'Edit text' }).locator('.sound-words');

const chooseFile = (
  page: Page,
  file: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0],
) => page.locator('input[type=file]').setInputFiles(file);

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
  await expect(words(page)).toContainText(EN);
  await expect(page.getByText('downloaded', { exact: true })).toBeVisible();
  expect(suspicious).toEqual([]);
});

test('transcribes Persian, right to left', async ({ page }) => {
  await page.goto('./');
  await skipWithoutAudioDecoding(page);
  await language(page).selectOption('fa');
  await chooseFile(page, fixture('fa'));
  await expect(words(page)).toContainText(FA);
  await expect(words(page)).toHaveCSS('direction', 'rtl');
});

test('hears the language of a file by itself', async ({ page }) => {
  await page.goto('./');
  await skipWithoutAudioDecoding(page);
  await language(page).selectOption('auto');
  await expect(page.getByRole('button', { name: 'Start recording' })).toBeDisabled();
  await chooseFile(page, fixture('fa'));
  await expect(words(page)).toContainText(FA);
  await expect(language(page)).toHaveValue('fa');
  await expect(page.getByText(/Detected, \d+% sure/)).toBeVisible();
});

test('plays an example word by word before anything is downloaded', async ({ page }) => {
  await page.goto('./');
  await skipWithoutAudioDecoding(page);
  const word = page.locator('.word', { hasText: 'dinosaurs' });
  await expect(word.locator('svg')).toBeVisible();
  await word.click();
  await expect(page.locator('.word[data-now]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Pause' }).click();
  const position = page.getByRole('slider', { name: 'Position' });
  const before = Number(await position.inputValue());
  expect(before).toBeGreaterThan(1);
  await position.press('ArrowLeft');
  expect(Number(await position.inputValue())).toBeCloseTo(before - 1, 1);
  await expect(page.getByText(/Downloads .* MB when first used/)).toBeVisible();
});

test('keeps earlier results, and recognizes one again in another language', async ({ page }) => {
  await page.goto('./');
  await skipWithoutAudioDecoding(page);
  await chooseFile(page, fixture('fa'));
  await expect(page.getByRole('button', { name: 'Edit text' })).toBeVisible();
  await language(page).selectOption('fa');
  await page.getByRole('button', { name: 'Recognize this again in Persian' }).click();
  await expect(words(page)).toContainText(FA);
  const earlier = page.getByRole('region', { name: 'Transcripts in this tab' });
  await expect(earlier.getByRole('button')).toHaveCount(2);
  await earlier.getByRole('button').last().click();
  await expect(words(page)).not.toContainText(FA);
});

test('works offline after the first use @chromium', async ({ page, context }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Download now' }).click();
  await expect(page.getByText('Model ready')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  // This build reads its manifest from the server; the published one has it built in.
  const manifest = await (await page.request.get('./models/manifest.json')).json();
  await context.route('**/models/manifest.json', (route) => route.fulfill({ json: manifest }));
  await context.setOffline(true);
  await page.reload();
  await chooseFile(page, fixture('en'));
  await expect(words(page)).toContainText(EN);
  await expect(page.getByText('this device', { exact: true })).toBeVisible();
});

test('records from the microphone, releases it and plays the recording @chromium', async ({
  page,
}) => {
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
  await expect(page.locator('.stage-body')).toContainText(/people/i);
  await page.waitForTimeout(3_000);
  await page.getByRole('button', { name: 'Stop and finish' }).click();
  await expect(words(page)).toContainText(/think about them/i);
  const states = await page.evaluate(() =>
    (window as unknown as { micTracks: MediaStreamTrack[] }).micTracks.map(
      (track) => track.readyState,
    ),
  );
  expect(states).toEqual(['ended']);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.word[data-now]')).toHaveCount(1);
});

test('discarding a recording releases the microphone and keeps the model @chromium', async ({
  page,
}) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await expect(page.getByText('The microphone is on.')).toBeVisible();
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByText('Model ready')).toBeVisible();
  await expect(page.getByText('An example in English')).toBeVisible();
});

test('keeps an interrupted recording, to recognize it again @chromium', async ({ page }) => {
  await page.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await original(constraints);
      const unplug = () => stream.getTracks()[0]!.dispatchEvent(new Event('ended'));
      return Object.assign(window, { unplug }) && stream;
    };
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Start recording' }).press('Enter');
  await expect(page.getByText('The microphone is on.')).toBeVisible();
  // The button became "Stop and finish" under the keyboard focus.
  await expect(page.getByRole('button', { name: 'Stop and finish' })).toBeFocused();
  await page.waitForTimeout(4_000);
  await page.evaluate(() => (window as unknown as { unplug: () => void }).unplug());
  await expect(page.getByRole('alert')).toContainText('MIC_UNAVAILABLE');
  await page.getByRole('button', { name: 'Recognize the whole recording' }).click();
  await expect(words(page)).toContainText(/people|dinosaurs|feathers/i);
  await expect(page.getByText('Recognition stopped before the end.')).toHaveCount(0);
});

test('exports subtitles and copies edits @chromium', async ({ page }) => {
  await page.goto('./');
  await chooseFile(page, fixture('en'));
  await expect(words(page)).toContainText(EN);
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'SRT' }).click();
  const file = await downloading;
  expect(file.suggestedFilename()).toBe('en.srt');
  const stream = await file.createReadStream();
  let srt = '';
  for await (const chunk of stream) srt += String(chunk);
  expect(srt).toMatch(/^1\n00:00:0\d,\d{3} --> 00:00:0\d,\d{3}\n.*people/i);
  await page.getByRole('button', { name: 'Edit text' }).click();
  await expect(page.getByRole('textbox', { name: 'Transcript' })).toHaveValue(EN);
  await page.getByRole('textbox', { name: 'Transcript' }).fill('Edited');
  await page.getByRole('button', { name: 'Copy text' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Edited');
});

test('explains a file it cannot decode, then takes a dropped one', async ({ page }) => {
  await page.goto('./');
  await skipWithoutAudioDecoding(page);
  await chooseFile(page, {
    name: 'notes.mp3',
    mimeType: 'audio/mpeg',
    buffer: Buffer.from('not audio'),
  });
  await expect(page.getByRole('alert')).toContainText('AUDIO_DECODE_FAILED');
  const transfer = await page.evaluateHandle(
    (base64) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const data = new DataTransfer();
      data.items.add(new File([bytes], 'en.wav', { type: 'audio/wav' }));
      return data;
    },
    readFileSync(fixture('en')).toString('base64'),
  );
  await page.dispatchEvent('body', 'dragover', { dataTransfer: transfer });
  await expect(page.getByText('Drop the recording to recognize it')).toBeVisible();
  await page.dispatchEvent('body', 'drop', { dataTransfer: transfer });
  await expect(words(page)).toContainText(EN);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('fits a phone, remembers the language and works with the keyboard @chromium', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('./');
  await expect(language(page)).toHaveValue('en');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  await language(page).selectOption('fa');
  await page.reload();
  await expect(language(page)).toHaveValue('fa');
  await page.getByRole('button', { name: 'Play from 0:01' }).press('Enter');
  await expect(page.locator('.word[data-now]')).toHaveCount(1);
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

test('continues an interrupted download', async ({ page }, { project, retry }) => {
  await page.goto('/examples/vanilla/index.html');
  const directory = `/TinyASR.js/flaky/${project.name}-${retry}/`;
  const size = await page.evaluate(async (path) => {
    const url = '/dist/index.js';
    const library = (await import(url)) as typeof import('../../src/index.js');
    const request = { language: 'fa', manifestUrl: `${path}manifest.json` };
    // Private windows of WebKit drop a cache nobody has open.
    const openCache = await caches.open('tinyasr-js-models-v1');
    await library.downloadModel(request);
    const files = (await openCache.keys()).length;
    return { files, ...(await library.getDownloadSize(request)) };
  }, directory);
  expect(size).toEqual({ files: 2, total: expect.any(Number), remaining: 0 });
  // The model broke off once, and the second request asked only for the rest.
  const requests: (string | null)[][] = await (
    await page.request.get(`${directory}requests`)
  ).json();
  const repeated = requests.filter(({ length }) => length > 1);
  expect(repeated).toEqual([[null, expect.stringMatching(/^bytes=\d{7}-$/)]]);
});
