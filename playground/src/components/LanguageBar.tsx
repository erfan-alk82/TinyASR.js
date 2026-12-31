import { useMemo } from 'react';
import type { ModelInfo } from 'tinyasr-react';
import { VOICE_DETECTOR_BYTES } from '../config';
import { formatMegabytes } from '../format';
import { languageLabel, languageName } from '../lib/languages';
import type { Choice, Workbench } from '../useWorkbench';

const AUTOMATIC = 'auto';

interface Props {
  bench: Workbench;
  models: readonly ModelInfo[];
  choice: Choice;
  /** How sure the detector was of the language now chosen. */
  confidence: number | undefined;
  isSupported: boolean;
  onChoice: (choice: Choice) => void;
}

export function LanguageBar(props: Props) {
  const { bench, models, choice, confidence, isSupported, onChoice } = props;
  const { language, model, isAutomatic } = choice;
  const isDisabled = bench.isBusy || !isSupported;
  const languages = useMemo(() => {
    const codes = [...new Set(models.flatMap((entry) => entry.languages))];
    return (codes.length ? codes : [language])
      .map((code) => ({ code, label: languageLabel(code) }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [models, language]);
  const matching = models.filter((entry) => entry.languages.includes(language));
  const selected =
    matching.find(({ id }) => id === model) ??
    matching.find(({ defaultFor }) => defaultFor.includes(language));

  return (
    <div className="language-bar">
      <label>
        <span>Spoken language</span>
        <select
          value={isAutomatic ? AUTOMATIC : language}
          disabled={isDisabled}
          onChange={({ target: { value } }) =>
            onChoice(
              value === AUTOMATIC
                ? { ...choice, isAutomatic: true }
                : { language: value, model: undefined, isAutomatic: false },
            )
          }
        >
          <option value={AUTOMATIC}>Detect it from the file</option>
          {languages.map(({ code, label }) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {matching.length > 1 && !isAutomatic && (
        <label>
          <span>Model</span>
          <select
            value={selected?.id}
            disabled={isDisabled}
            onChange={(event) => onChoice({ ...choice, model: event.target.value })}
          >
            {matching.map(({ id, languages: known }) => (
              <option key={id} value={id}>
                {known.length > 1
                  ? `For ${known.map(languageName).join(', ')}`
                  : `Only ${languageName(known[0]!)}`}
              </option>
            ))}
          </select>
        </label>
      )}
      <ModelStatus {...{ bench, selected, isAutomatic, confidence, isDisabled }} />
    </div>
  );
}

interface StatusProps {
  bench: Workbench;
  selected: ModelInfo | undefined;
  isAutomatic: boolean;
  confidence: number | undefined;
  isDisabled: boolean;
}

function ModelStatus({ bench, selected, isAutomatic, confidence, isDisabled }: StatusProps) {
  if (isAutomatic) {
    return <p className="quiet-text">Needs a small extra download of 6 MB, once.</p>;
  }
  if (!selected) return null;
  const heard = confidence === undefined ? '' : `Detected, ${Math.round(confidence * 100)}% sure. `;
  if (bench.speech.info) return <p className="quiet-text">{heard}Model ready</p>;
  return (
    <p className="quiet-text">
      {heard}
      {selected.cached
        ? 'Saved on this device.'
        : `Downloads ${formatMegabytes(selected.bytes + VOICE_DETECTOR_BYTES)} when first used.`}{' '}
      {!isDisabled && !selected.cached && (
        <button type="button" className="link" onClick={() => void bench.speech.load()}>
          Download now
        </button>
      )}
    </p>
  );
}
