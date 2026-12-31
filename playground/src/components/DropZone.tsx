import { useEffect, useRef, useState } from 'react';

const hasFile = (event: DragEvent): boolean => !!event.dataTransfer?.types.includes('Files');

/** Accepts a file dropped or pasted anywhere on the page. */
export function DropZone({
  isEnabled,
  onFile,
}: {
  isEnabled: boolean;
  onFile: (file: File) => void;
}) {
  const [isOver, setIsOver] = useState(false);
  const latest = useRef({ isEnabled, onFile });
  useEffect(() => {
    latest.current = { isEnabled, onFile };
  });

  useEffect(() => {
    const listeners = new AbortController();
    const { signal } = listeners;
    const take = (file: File | undefined) => {
      if (file && latest.current.isEnabled) latest.current.onFile(file);
    };
    addEventListener(
      'dragover',
      (event) => {
        if (!hasFile(event)) return;
        // Also when busy: the browser would otherwise leave the page to open the file.
        event.preventDefault();
        setIsOver(latest.current.isEnabled);
      },
      { signal },
    );
    addEventListener('dragleave', (event) => !event.relatedTarget && setIsOver(false), { signal });
    addEventListener(
      'drop',
      (event) => {
        if (!hasFile(event)) return;
        event.preventDefault();
        setIsOver(false);
        take(event.dataTransfer?.files[0]);
      },
      { signal },
    );
    addEventListener('paste', (event) => take(event.clipboardData?.files[0]), { signal });
    return () => listeners.abort();
  }, []);

  return isOver && <div className="drop-zone">Drop the recording to recognize it</div>;
}
