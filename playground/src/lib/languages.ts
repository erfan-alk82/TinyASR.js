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

const RIGHT_TO_LEFT = new Set(['ar', 'fa', 'he', 'ps', 'sd', 'ug', 'ur', 'yi']);

const baseOf = (code: string): string => code.toLowerCase().split(/[-_]/)[0]!;

function nameIn(locale: string, code: string): string | undefined {
  try {
    return new Intl.DisplayNames([locale], { type: 'language', fallback: 'none' }).of(code);
  } catch {
    return undefined;
  }
}

export const languageName = (code: string): string =>
  SPECIAL_NAMES[code] ?? nameIn('en', code) ?? code;

/** The English name, then the name its speakers use, so that both can find it. */
export function languageLabel(code: string): string {
  const name = languageName(code);
  const own = SPECIAL_NAMES[code] ? undefined : nameIn(code, code);
  return own && own.toLowerCase() !== name.toLowerCase() ? `${name} (${own})` : name;
}

export const directionOf = (code: string): 'rtl' | 'ltr' =>
  RIGHT_TO_LEFT.has(baseOf(code)) || code === 'ku-Sorani' ? 'rtl' : 'ltr';

/** The first language of the browser that the recognizer knows. */
export const findPreferred = (codes: readonly string[]): string | undefined =>
  navigator.languages
    .map(
      (wanted) => codes.find((code) => code === wanted) ?? codes.find((c) => c === baseOf(wanted)),
    )
    .find((code) => code !== undefined);
