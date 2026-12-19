import i18n from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';
import en from './en.json';
import hi from './hi.json';

const storageKey = 'blanket-run-language';
let language = 'en';
try {
  if (localStorage.getItem(storageKey) === 'hi') language = 'hi';
} catch {
  // The selector still works when browser storage is unavailable.
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, hi: { translation: hi } },
  lng: language,
  fallbackLng: 'en',
  keySeparator: false,
  interpolation: { escapeValue: false },
});

document.documentElement.lang = language;
i18n.on('languageChanged', (next) => {
  document.documentElement.lang = next;
  try { localStorage.setItem(storageKey, next); } catch { /* Storage is optional. */ }
});

export { i18n };

export function Localized({ text }: { text: string }) {
  const { t } = useTranslation();
  return <>{t(text)}</>;
}

export function LanguageSelector() {
  const { t } = useTranslation();
  return <label className="inline-flex items-center gap-2 text-sm">
    {t('Language')}
    <select className="min-h-11 rounded-xl border border-input bg-card px-2 text-foreground" value={i18n.language}
      onChange={(event) => void i18n.changeLanguage(event.target.value)}>
      <option value="en">English</option>
      <option value="hi">हिन्दी</option>
    </select>
  </label>;
}
