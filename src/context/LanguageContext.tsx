import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { TRANSLATIONS, type AppLanguage, type TranslationKey } from '@/src/i18n/translations';

const LANG_STORAGE_KEY = 'thoddoo_council_lang';

interface LanguageContextValue {
  language: AppLanguage;
  dir: 'ltr' | 'rtl';
  isRtl: boolean;
  setLanguage: (lang: AppLanguage) => void;
  toggleLanguage: () => void;
  t: (key: TranslationKey) => string;
}

const DEFAULT_LANGUAGE_VALUE: LanguageContextValue = {
  language: 'en',
  dir: 'ltr',
  isRtl: false,
  setLanguage: () => undefined,
  toggleLanguage: () => undefined,
  t: (key) => TRANSLATIONS.en[key] ?? key,
};

const LanguageContext = createContext<LanguageContextValue>(DEFAULT_LANGUAGE_VALUE);

function readInitialLanguage(): AppLanguage {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'dv' || saved === 'en') return saved;
  } catch {
    // ignore storage restriction
  }
  return 'en';
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<AppLanguage>(readInitialLanguage);
  const dir: 'ltr' | 'rtl' = language === 'dv' ? 'rtl' : 'ltr';
  const isRtl = language === 'dv';

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = dir;
    try {
      localStorage.setItem(LANG_STORAGE_KEY, language);
    } catch {
      // ignore storage restriction
    }
  }, [language, dir]);

  const setLanguage = useCallback((lang: AppLanguage) => {
    setLanguageState(lang);
  }, []);

  const toggleLanguage = useCallback(() => {
    setLanguageState((prev) => (prev === 'en' ? 'dv' : 'en'));
  }, []);

  const t = useCallback(
    (key: TranslationKey): string => TRANSLATIONS[language]?.[key] ?? TRANSLATIONS.en[key] ?? key,
    [language]
  );

  return (
    <LanguageContext.Provider
      value={{
        language,
        dir,
        isRtl,
        setLanguage,
        toggleLanguage,
        t,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
