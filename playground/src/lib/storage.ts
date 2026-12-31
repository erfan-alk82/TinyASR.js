export interface Preferences {
  language?: string;
  theme?: 'light' | 'dark';
}

const KEY = 'tinyasr-playground';

/** Storage can be blocked; the page then simply forgets. */
export function readPreferences(): Preferences {
  try {
    const { language, theme } = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Preferences;
    return {
      ...(typeof language === 'string' && { language }),
      ...((theme === 'light' || theme === 'dark') && { theme }),
    };
  } catch {
    return {};
  }
}

export function savePreferences(change: Preferences): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readPreferences(), ...change }));
  } catch {
    // Not remembered, which changes nothing else.
  }
}
