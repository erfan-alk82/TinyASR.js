import { useCallback, useEffect, useMemo, useState } from 'react';
import { clearModelCache, getCapabilities, listModels } from 'tinyasr-react';
import type { ModelInfo } from 'tinyasr-react';
import { ActionBar } from './components/ActionBar';
import { CodePanel } from './components/CodePanel';
import { DropZone } from './components/DropZone';
import { ExampleView } from './components/ExampleView';
import { Header } from './components/Header';
import { LanguageBar } from './components/LanguageBar';
import { ProgressView } from './components/ProgressView';
import { ResultView } from './components/ResultView';
import { Earlier, Privacy, SavedModels, Technical } from './components/SideNotes';
import { MODEL_SOURCE } from './config';
import { findPreferred, languageName } from './lib/languages';
import { readPreferences, savePreferences } from './lib/storage';
import { useWorkbench } from './useWorkbench';
import type { Choice, Workbench } from './useWorkbench';

/** The languages on offer. Asked again after loading, because that saves a model. */
function useModels(loaded: unknown) {
  const [models, setModels] = useState<readonly ModelInfo[]>([]);
  const refresh = useCallback(
    () => listModels(MODEL_SOURCE).then(setModels, (error: unknown) => console.error(error)),
    [],
  );
  useEffect(() => void refresh(), [refresh, loaded]);
  return { models, refresh };
}

function Stage({
  bench,
  choice,
  isSupported,
}: {
  bench: Workbench;
  choice: Choice;
  isSupported: boolean;
}) {
  const { current, isBusy } = bench;
  if (isBusy) return <ProgressView bench={bench} language={choice.language} />;
  if (!current) {
    return (
      <ExampleView
        language={choice.language}
        canRun={isSupported && !choice.isAutomatic}
        onRun={(audio, name) => void bench.openFile(audio, name)}
      />
    );
  }
  const { audio, name, isInterrupted } = current;
  const isOtherLanguage = choice.isAutomatic || current.language !== choice.language;
  return (
    <>
      {(isOtherLanguage || isInterrupted) && audio && (
        <p className="again">
          <button type="button" onClick={() => void bench.openFile(audio, name)}>
            {choice.isAutomatic
              ? 'Detect the language and recognize this again'
              : isInterrupted
                ? 'Recognize the whole recording'
                : `Recognize this again in ${languageName(choice.language)}`}
          </button>
        </p>
      )}
      <ResultView
        key={current.id}
        result={current}
        onEdit={(text) => bench.editText(current.id, text)}
      />
    </>
  );
}

export function App() {
  const capabilities = useMemo(() => getCapabilities(), []);
  const [remembered] = useState(() => readPreferences().language);
  const [choice, setChoice] = useState<Choice>({
    language: remembered ?? 'en',
    model: undefined,
    isAutomatic: false,
  });
  const [confidence, setConfidence] = useState<number>();
  const bench = useWorkbench(choice, (found) => {
    setChoice({ language: found.language, model: undefined, isAutomatic: false });
    setConfidence(found.confidence);
  });
  const { models, refresh } = useModels(bench.speech.info);

  // The language list arrives a moment after the page.
  const [isChecked, setIsChecked] = useState(false);
  if (models.length && !isChecked) {
    setIsChecked(true);
    const codes = models.flatMap(({ languages }) => languages);
    const isKnown = remembered !== undefined && codes.includes(remembered);
    const preferred = isKnown ? remembered : (findPreferred(codes) ?? codes[0]!);
    if (preferred !== choice.language) setChoice({ ...choice, language: preferred });
  }

  const choose = (next: Choice) => {
    setChoice(next);
    setConfidence(undefined);
    if (!next.isAutomatic) savePreferences({ language: next.language });
  };

  return (
    <div className="page">
      <Header />
      <main>
        <h1>Turn speech into text without sending it anywhere</h1>
        <p className="intro">
          Talk, or open a recording. Every word appears under its own sound, so you can click it and
          check what was said.
        </p>
        <section className="stage" aria-label="Recognizer" data-activity={bench.activity.kind}>
          <LanguageBar
            bench={bench}
            models={models}
            choice={choice}
            confidence={confidence}
            isSupported={capabilities.supported}
            onChoice={choose}
          />
          {!capabilities.supported && (
            <p className="problem" role="alert">
              This browser cannot run the recognizer. It needs WebAssembly SIMD, Web Workers and a
              secure page (HTTPS). Current versions of Chrome, Edge, Firefox and Safari have them.
            </p>
          )}
          {bench.problem && (
            <p className="problem" role="alert">
              {bench.problem.text} <code>{bench.problem.code}</code>
            </p>
          )}
          <Stage bench={bench} choice={choice} isSupported={capabilities.supported} />
          <ActionBar
            bench={bench}
            canRecord={capabilities.microphone}
            isSupported={capabilities.supported}
            isAutomatic={choice.isAutomatic}
          />
        </section>
        <Earlier
          results={bench.results}
          currentId={bench.current?.id}
          isDisabled={bench.isBusy}
          onShow={bench.show}
        />
        <div className="below">
          <CodePanel choice={choice} />
          <div className="notes">
            <Privacy />
            <SavedModels
              models={models}
              isDisabled={bench.isBusy}
              onDelete={() => void clearModelCache().then(refresh)}
            />
            <Technical speech={bench.speech} result={bench.current} />
          </div>
        </div>
      </main>
      <DropZone
        isEnabled={!bench.isBusy && capabilities.supported}
        onFile={(file) => void bench.openFile(file, file.name)}
      />
    </div>
  );
}
