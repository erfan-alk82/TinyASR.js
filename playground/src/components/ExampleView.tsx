import { useEffect, useState } from 'react';
import { exampleFor, loadExample } from '../lib/examples';
import { languageName } from '../lib/languages';
import { PlayableWords } from './PlayableWords';

interface Props {
  language: string;
  canRun: boolean;
  onRun: (audio: Blob, name: string) => void;
}

/** Shows what a result looks like before anything is downloaded or recorded. */
export function ExampleView({ language, canRun, onRun }: Props) {
  const [example, setExample] = useState(() => exampleFor(language));
  const { language: spoken, transcript, audio, loudness } = example;

  useEffect(() => {
    let isCurrent = true;
    loadExample(exampleFor(language)).then(
      (loaded) => isCurrent && setExample(loaded),
      () => isCurrent && setExample(exampleFor(language)),
    );
    return () => {
      isCurrent = false;
    };
  }, [language]);

  return (
    <div className="stage-body">
      <p className="quiet-text">
        An example in {languageName(spoken)}, recognized earlier by this engine. Click a word to
        hear it.
      </p>
      <PlayableWords transcript={transcript} language={spoken} loudness={loudness} audio={audio} />
      <p className="credit">
        {audio && canRun && spoken === language && (
          <button type="button" onClick={() => onRun(audio, 'Example')}>
            Recognize it on this device
          </button>
        )}
        <span>
          Recording from <a href="https://huggingface.co/datasets/google/fleurs">FLEURS</a>, made
          louder, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
        </span>
      </p>
    </div>
  );
}
