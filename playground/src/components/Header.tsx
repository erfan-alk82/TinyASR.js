import { useEffect, useState } from 'react';
import { REPOSITORY } from '../config';

type Theme = 'light' | 'dark';

const systemTheme = (): Theme =>
  matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

export function Header() {
  const [theme, setTheme] = useState<Theme>(systemTheme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  const other = theme === 'dark' ? 'light' : 'dark';
  return (
    <header className="header">
      <a className="brand" href="./">
        <img src="./icon.svg" alt="" width="28" height="28" />
        TinyASR.js
      </a>
      <nav aria-label="Project">
        <a href={`${REPOSITORY}/blob/main/docs/api.md`}>Docs</a>
        <a href={REPOSITORY}>GitHub</a>
        <button type="button" className="quiet" onClick={() => setTheme(other)}>
          Use {other} theme
        </button>
      </nav>
    </header>
  );
}
