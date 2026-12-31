import type { UseTinyASR } from 'tinyasr-react/react';

interface Props {
  asr: UseTinyASR;
  processingSeconds: number | undefined;
}

export function Diagnostics({ asr, processingSeconds }: Props) {
  const { info, transcript } = asr;
  const rows: [string, string | undefined][] = [
    ['Status', asr.status],
    ['Model', info?.modelId],
    ['Runtime', info && `WebAssembly, ${info.runtime}, engine ${info.engineVersion}`],
    ['Model source', info && (info.fromCache ? 'this device' : 'downloaded')],
    ['Audio', transcript && `${transcript.duration.toFixed(1)} s`],
    [
      'Processing',
      processingSeconds === undefined ? undefined : `${processingSeconds.toFixed(1)} s`,
    ],
    [
      'Real-time factor',
      transcript && processingSeconds !== undefined
        ? (processingSeconds / transcript.duration).toFixed(2)
        : undefined,
    ],
  ];
  return (
    <section aria-labelledby="diagnostics">
      <h2 id="diagnostics">Diagnostics</h2>
      <dl>
        {rows.map(
          ([name, value]) =>
            value !== undefined && (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ),
        )}
      </dl>
    </section>
  );
}
