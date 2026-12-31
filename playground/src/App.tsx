import { useEffect, useMemo, useState } from 'react';
import { clearModelCache, getCapabilities, listModels } from 'tinyasr-react';
import type { ModelInfo } from 'tinyasr-react';
import { useTinyASR } from 'tinyasr-react/react';
import { CodePanel } from './components/CodePanel';
import { Diagnostics } from './components/Diagnostics';
import { Header } from './components/Header';
import { InputPanel } from './components/InputPanel';
import { SetupPanel } from './components/SetupPanel';
import { TranscriptPanel } from './components/TranscriptPanel';
import { ASSETS, BUSY_STATUSES, MANIFEST_URL } from './config';

export function App() {
  const capabilities = useMemo(() => getCapabilities(), []);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [language, setLanguage] = useState('en');
  const [modelId, setModelId] = useState<string>();
  const [processingSeconds, setProcessingSeconds] = useState<number>();

  const asr = useTinyASR({
    language,
    ...ASSETS,
    ...(modelId && { model: modelId }),
    ...(MANIFEST_URL && { manifestUrl: MANIFEST_URL }),
  });
  const isBusy = BUSY_STATUSES.includes(asr.status);

  // The cached marks change after a model was loaded or the cache was cleared.
  const refreshModels = () =>
    listModels(MANIFEST_URL ? { manifestUrl: MANIFEST_URL } : {}).then(
      setModels,
      (error: unknown) => console.error(error),
    );
  useEffect(() => void refreshModels(), [asr.info]);

  const transcribeFile = async (file: File) => {
    setProcessingSeconds(undefined);
    // Load first, so that the measured time is recognition only.
    if (!(await asr.load())) return;
    const startedAt = performance.now();
    if (await asr.transcribe(file)) setProcessingSeconds((performance.now() - startedAt) / 1_000);
  };

  return (
    <div className="page">
      <Header />
      <main>
        <section className="intro">
          <h1>Speech to text that stays on your device</h1>
          <p>
            Pick a language, then talk or choose a file. The recognizer runs inside this page. After
            the first download it also works offline.
          </p>
        </section>
        {!capabilities.supported && (
          <p className="notice notice-error" role="alert">
            This browser cannot run the recognizer. It needs WebAssembly SIMD, Web Workers and a
            secure page (HTTPS). Current versions of Chrome, Edge, Firefox and Safari have them.
          </p>
        )}
        <div className="workspace">
          <div className="controls">
            <SetupPanel
              asr={asr}
              models={models}
              language={language}
              modelId={modelId}
              disabled={isBusy || !capabilities.supported}
              onLanguage={(code) => {
                setLanguage(code);
                setModelId(undefined);
              }}
              onModel={setModelId}
              onClearCache={() => void clearModelCache().then(refreshModels)}
            />
            <InputPanel
              asr={asr}
              canRecord={capabilities.microphone}
              disabled={!capabilities.supported}
              onFile={(file) => void transcribeFile(file)}
              onRecord={() => setProcessingSeconds(undefined)}
            />
          </div>
          <TranscriptPanel asr={asr} />
        </div>
        <div className="details">
          <CodePanel language={language} modelId={modelId} />
          <Diagnostics asr={asr} processingSeconds={processingSeconds} />
          <section aria-labelledby="privacy">
            <h2 id="privacy">What leaves your device</h2>
            <p>
              No audio and no text. The page downloads the model you choose from Hugging Face, which
              sees an ordinary file request with your IP address. There are no analytics, and
              closing the page discards your recording and transcript.
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
