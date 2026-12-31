import type { ModelInfo } from 'tinyasr-react';
import type { UseTinyASR } from 'tinyasr-react/react';
import { formatMegabytes, formatSeconds } from '../format';
import { languageName } from '../lib/languages';
import type { Result } from '../useWorkbench';

export function Privacy() {
  return (
    <section aria-labelledby="privacy">
      <h2 id="privacy">What leaves your device</h2>
      <p>
        No audio and no text. The page downloads models from Hugging Face or GitHub, which see an
        ordinary file request with your IP address. There are no analytics. Your recordings and
        transcripts are gone when you close the page; only the language and theme you chose are
        remembered in this browser.
      </p>
    </section>
  );
}

interface SavedProps {
  models: readonly ModelInfo[];
  isDisabled: boolean;
  onDelete: () => void;
}

export function SavedModels({ models, isDisabled, onDelete }: SavedProps) {
  const saved = models.filter(({ cached }) => cached);
  if (!saved.length) return null;
  return (
    <section aria-labelledby="saved">
      <h2 id="saved">Saved on this device</h2>
      <ul>
        {saved.map(({ id, languages, bytes }) => (
          <li key={id}>
            {languages.map(languageName).join(', ')}, {formatMegabytes(bytes)}
          </li>
        ))}
      </ul>
      <button type="button" disabled={isDisabled} onClick={onDelete}>
        Delete saved models
      </button>
    </section>
  );
}

export function Technical({ speech, result }: { speech: UseTinyASR; result: Result | undefined }) {
  const { info } = speech;
  if (!info) return null;
  const rows: [string, string][] = [
    ['Model', info.modelId],
    ['Model source', info.fromCache ? 'this device' : 'downloaded'],
    ['Engine', `version ${info.engineVersion}, WebAssembly ${info.runtime}`],
  ];
  const timing: [string, string][] = result?.seconds
    ? [
        ['Audio', formatSeconds(result.transcript.duration)],
        ['Recognition', formatSeconds(result.seconds)],
        ['Real-time factor', (result.seconds / result.transcript.duration).toFixed(2)],
      ]
    : [];
  return (
    <section aria-labelledby="technical">
      <h2 id="technical">Measurements</h2>
      <dl>
        {[...rows, ...timing].map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

interface EarlierProps {
  results: readonly Result[];
  currentId: number | undefined;
  isDisabled: boolean;
  onShow: (id: number) => void;
}

export function Earlier({ results, currentId, isDisabled, onShow }: EarlierProps) {
  if (results.length < 2) return null;
  return (
    <section aria-labelledby="earlier" className="earlier">
      <h2 id="earlier">Transcripts in this tab</h2>
      <ul>
        {results.map(({ id, name, text, language }) => (
          <li key={id}>
            <button
              type="button"
              aria-pressed={id === currentId}
              disabled={isDisabled}
              onClick={() => onShow(id)}
            >
              <strong>{name}</strong>
              <span lang={language} dir="auto">
                {text || 'No speech'}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
