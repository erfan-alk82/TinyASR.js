import { createTinyASR } from 'tinyasr-react';

const $ = (id) => document.getElementById(id);
// Optional: <body data-manifest="/models/manifest.json"> uses models from your own server.
const manifestUrl = document.body.dataset.manifest;

let engine;
let session;

const setStatus = (text) => {
  $('status').textContent = text;
};

/** One engine per language; changing the language replaces it. */
async function getEngine() {
  const language = $('language').value;
  if (engine?.requested === language) return engine.asr;
  await engine?.asr.dispose();
  engine = undefined;
  const asr = await createTinyASR({
    language,
    ...(manifestUrl && { manifestUrl }),
    onProgress: ({ phase, loaded, total }) =>
      setStatus(total ? `${phase}: ${Math.round((100 * loaded) / total)}%` : phase),
  });
  engine = { requested: language, asr };
  return asr;
}

/** The language and file cannot change while recording. */
function updateInputs() {
  for (const input of [$('language'), $('file')]) input.disabled = session !== undefined;
}

/** Runs a task with the controls disabled and shows its error, if any. */
async function run(task) {
  const inputs = [$('language'), $('file')];
  for (const control of [...inputs, $('record')]) control.disabled = true;
  try {
    await task();
  } catch (error) {
    setStatus(`${error.code ?? 'ERROR'}: ${error.message}`);
  } finally {
    $('record').disabled = false;
    updateInputs();
  }
}

$('file').addEventListener('change', ({ target }) => {
  const [file] = target.files;
  if (!file) return;
  void run(async () => {
    const { text, duration } = await (await getEngine()).transcribe(file);
    $('text').textContent = text;
    setStatus(`Done: ${duration.toFixed(1)} s of audio`);
  });
});

$('record').addEventListener('click', () =>
  run(async () => {
    if (session) {
      const stopping = session.stop();
      session = undefined;
      $('record').textContent = 'Record';
      setStatus('Finishing');
      const { text } = await stopping;
      $('text').textContent = text;
      setStatus('Done');
      return;
    }
    const asr = await getEngine();
    let finished = '';
    session = await asr.startMicrophone({
      onPartial: ({ text }) => {
        $('text').textContent = `${finished} ${text}`;
      },
      onFinal: ({ text }) => {
        finished = `${finished} ${text}`;
      },
      onError: (error) => {
        session = undefined;
        updateInputs();
        $('record').textContent = 'Record';
        setStatus(error.message);
      },
    });
    $('record').textContent = 'Stop';
    setStatus('Recording');
  }),
);
