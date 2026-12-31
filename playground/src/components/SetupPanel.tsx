import type { ModelInfo } from 'tinyasr-react';
import type { UseTinyASR } from 'tinyasr-react/react';
import { formatMegabytes, languageName } from '../format';

interface Props {
  asr: UseTinyASR;
  models: ModelInfo[];
  language: string;
  modelId: string | undefined;
  disabled: boolean;
  onLanguage: (code: string) => void;
  onModel: (id: string) => void;
  onClearCache: () => void;
}

function LoadProgress({ asr }: { asr: UseTinyASR }) {
  const { progress } = asr;
  if (asr.status !== 'loading' || asr.info) return null;
  const isDownload = progress?.phase === 'download' && progress.total;
  const label = isDownload
    ? `Downloading ${formatMegabytes(progress.loaded)} of ${formatMegabytes(progress.total!)}`
    : 'Starting the recognizer';
  return (
    <div className="progress">
      <progress
        aria-label="Model loading"
        {...(isDownload && { value: progress.loaded, max: progress.total })}
      />
      <span>{label}</span>
      <button type="button" className="quiet" onClick={() => void asr.cancel()}>
        Cancel
      </button>
    </div>
  );
}

export function SetupPanel(props: Props) {
  const { asr, models, language, modelId, disabled, onLanguage, onModel, onClearCache } = props;
  const matching = models.filter(({ languages }) => languages.includes(language));
  const selected =
    matching.find(({ id }) => id === modelId) ??
    matching.find(({ defaultFor }) => defaultFor.includes(language));
  const codes = [...new Set(models.flatMap(({ languages }) => languages))].sort((a, b) =>
    languageName(a).localeCompare(languageName(b)),
  );
  const isLoaded = asr.info !== undefined;

  return (
    <section aria-labelledby="setup" className="panel">
      <h2 id="setup">Language</h2>
      <label className="field">
        <span>Spoken language</span>
        <select
          value={language}
          disabled={disabled}
          onChange={(event) => onLanguage(event.target.value)}
        >
          {(codes.length ? codes : [language]).map((code) => (
            <option key={code} value={code}>
              {languageName(code)}
            </option>
          ))}
        </select>
      </label>
      {matching.length > 1 && (
        <label className="field">
          <span>Model</span>
          <select
            value={selected?.id}
            disabled={disabled}
            onChange={(event) => onModel(event.target.value)}
          >
            {matching.map(({ id, languages }) => (
              <option key={id} value={id}>
                {languages.map(languageName).join(', ')}
              </option>
            ))}
          </select>
        </label>
      )}
      {selected && (
        <p className="hint">
          {selected.cached ? 'Saved on this device' : 'Not downloaded yet'},{' '}
          {formatMegabytes(selected.bytes)}
          {models.some(({ cached }) => cached) && !disabled && (
            <button type="button" className="quiet" onClick={onClearCache}>
              Delete saved models
            </button>
          )}
        </p>
      )}
      <LoadProgress asr={asr} />
      {!isLoaded && asr.status !== 'loading' && (
        <button type="button" disabled={disabled} onClick={() => void asr.load()}>
          {selected?.cached ? 'Load model' : 'Download model'}
        </button>
      )}
      {isLoaded && <p className="hint hint-ok">Model ready</p>}
    </section>
  );
}
