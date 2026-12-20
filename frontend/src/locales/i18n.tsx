import i18n from 'i18next';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, Globe } from 'lucide-react';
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

  if (iconOnly) {
    return (
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger
          aria-label={label}
          className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-card text-primary hover:bg-mint/60 data-[state=open]:border-primary/30 data-[state=open]:bg-mint"
        >
          <Globe className="size-5" aria-hidden />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={8}
            collisionPadding={12}
            className="z-50 min-w-40 rounded-2xl border border-border bg-card p-1.5 text-foreground shadow-[0_8px_25px_#24342d20]"
          >
            <DropdownMenu.RadioGroup value={i18n.language} onValueChange={(value) => void i18n.changeLanguage(value)}>
              {(['en', 'hi'] as const).map((value) => (
                <DropdownMenu.RadioItem
                  key={value}
                  value={value}
                  lang={value}
                  className="flex min-h-11 cursor-pointer select-none items-center justify-between gap-4 rounded-xl px-3 text-sm outline-none data-[state=checked]:bg-mint/70 data-[state=checked]:font-bold data-highlighted:bg-muted data-highlighted:ring-1 data-highlighted:ring-inset data-highlighted:ring-ring"
                >
                  {value === 'en' ? 'English' : 'हिन्दी'}
                  <DropdownMenu.ItemIndicator>
                    <Check className="size-4 text-primary" aria-hidden />
                  </DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    );
  }

  return <label className="inline-flex items-center gap-2 text-sm">
    {label}
    <select className="min-h-11 rounded-xl border border-input bg-card px-2 text-foreground" value={i18n.language}
      onChange={(event) => void i18n.changeLanguage(event.target.value)}>
      <option value="en">English</option>
      <option value="hi">हिन्दी</option>
    </select>
  </label>;
}
