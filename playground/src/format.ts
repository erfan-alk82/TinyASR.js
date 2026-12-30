const languageNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });

/** Codes the engine uses that are not valid or not descriptive BCP 47 tags. */
const SPECIAL_NAMES: Record<string, string> = {
  sr_latn: 'Serbian (Latin)',
  'uz-Latn': 'Uzbek (Latin)',
  'uz-Latin-Russian': 'Uzbek (Latin, with Russian)',
  'uz-Cyrl': 'Uzbek (Cyrillic)',
  'no-Bokmål': 'Norwegian (Bokmål)',
  'no-Nynorsk': 'Norwegian (Nynorsk)',
  'ku-Kurmanji': 'Kurdish (Kurmanji)',
  'ku-Sorani': 'Kurdish (Sorani)',
  'ar-Levantine': 'Arabic (Levantine)',
  'ar-Gulf': 'Arabic (Gulf)',
  'ja-Hira': 'Japanese (Hiragana)',
  'ja-Kana': 'Japanese (Katakana)',
  'hi-Deva': 'Hindi (Devanagari)',
  'mr-Deva': 'Marathi (Devanagari)',
};

export function languageName(code: string): string {
  const special = SPECIAL_NAMES[code];
  if (special) return special;
  try {
    return languageNames.of(code) ?? code;
  } catch {
    return code;
  }
}

export const formatMegabytes = (bytes: number): string => `${(bytes / 1e6).toFixed(1)} MB`;

export function formatClock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
