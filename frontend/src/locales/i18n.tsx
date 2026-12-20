import i18n from 'i18next';
import { Globe } from 'lucide-react';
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

export function LanguageSelector({ iconOnly = false }: { iconOnly?: boolean }) {
  const { t } = useTranslation();
  const label = t('Language');

  return <label className={iconOnly
    ? 'relative grid size-11 shrink-0 place-items-center rounded-xl border border-input bg-card text-primary hover:bg-muted has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring'
    : 'inline-flex items-center gap-2 text-sm'}>
    {iconOnly ? <Globe className="size-5" aria-hidden /> : label}
    <select
      aria-label={iconOnly ? label : undefined}
      title={iconOnly ? label : undefined}
      className={iconOnly ? 'absolute inset-0 size-full opacity-0' : 'min-h-11 rounded-xl border border-input bg-card px-2 text-foreground'}
      value={i18n.language}
      onChange={(event) => void i18n.changeLanguage(event.target.value)}>
      <option value="en">English</option>
      <option value="hi">हिन्दी</option>
    </select>
  </label>;
}
