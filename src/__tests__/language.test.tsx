import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/src/firebase/client', () => ({
  auth: { currentUser: null },
  db: {},
  storage: {},
  FIREBASE_PROJECT_ID: 'council-test-project',
  handleFirestoreError: vi.fn(),
  OperationType: { CREATE: 'create', UPDATE: 'update' },
}));

import { normalizeCouncilName } from '@/src/context/AuthContext';
import { LanguageProvider, useLanguage } from '@/src/context/LanguageContext';
import { THODDOO_IDENTITY, TRANSLATIONS } from '@/src/i18n/translations';

function LanguageProbe() {
  const { language, dir, isRtl, setLanguage, toggleLanguage, t } = useLanguage();
  return (
    <div>
      <span data-testid="lang">{language}</span>
      <span data-testid="dir">{dir}</span>
      <span data-testid="rtl">{String(isRtl)}</span>
      <span data-testid="nav-dashboard">{t('nav.dashboard')}</span>
      <span data-testid="welcome-banner">{t('dash.welcomeBanner')}</span>
      <span data-testid="resulting-balance">{t('stock.resultingBalance')}</span>
      <button type="button" onClick={toggleLanguage}>
        Toggle Language
      </button>
      <button type="button" onClick={() => setLanguage('dv')}>
        Set Dhivehi
      </button>
      <button type="button" onClick={() => setLanguage('en')}>
        Set English
      </button>
    </div>
  );
}

describe('AA. Thoddoo Council Bilingual i18n & RTL LanguageProvider', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
  });

  it('defaults to English LTR and switches cleanly between English and Dhivehi RTL', () => {
    render(
      <LanguageProvider>
        <LanguageProbe />
      </LanguageProvider>
    );

    expect(screen.getByTestId('lang')).toHaveTextContent('en');
    expect(screen.getByTestId('dir')).toHaveTextContent('ltr');
    expect(screen.getByTestId('rtl')).toHaveTextContent('false');
    expect(document.documentElement.dir).toBe('ltr');
    expect(document.documentElement.lang).toBe('en');

    expect(screen.getByTestId('nav-dashboard')).toHaveTextContent('Executive Dashboard');
    expect(screen.getByTestId('welcome-banner')).toHaveTextContent(
      'Welcome to AA. Thoddoo Council Inventory'
    );
    expect(screen.getByTestId('resulting-balance')).toHaveTextContent('Resulting Stock Balance');

    fireEvent.click(screen.getByRole('button', { name: /Toggle Language/i }));

    expect(screen.getByTestId('lang')).toHaveTextContent('dv');
    expect(screen.getByTestId('dir')).toHaveTextContent('rtl');
    expect(screen.getByTestId('rtl')).toHaveTextContent('true');
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('dv');
    expect(localStorage.getItem('thoddoo_council_lang')).toBe('dv');

    expect(screen.getByTestId('nav-dashboard')).toHaveTextContent(TRANSLATIONS.dv['nav.dashboard']);
    expect(screen.getByTestId('welcome-banner')).toHaveTextContent(
      TRANSLATIONS.dv['dash.welcomeBanner']
    );
    expect(screen.getByTestId('resulting-balance')).toHaveTextContent(
      TRANSLATIONS.dv['stock.resultingBalance']
    );

    fireEvent.click(screen.getByRole('button', { name: /Set English/i }));

    expect(screen.getByTestId('lang')).toHaveTextContent('en');
    expect(screen.getByTestId('dir')).toHaveTextContent('ltr');
    expect(document.documentElement.dir).toBe('ltr');
    expect(localStorage.getItem('thoddoo_council_lang')).toBe('en');
  });

  it('restores saved Dhivehi preference from localStorage on mount', () => {
    localStorage.setItem('thoddoo_council_lang', 'dv');

    render(
      <LanguageProvider>
        <LanguageProbe />
      </LanguageProvider>
    );

    expect(screen.getByTestId('lang')).toHaveTextContent('dv');
    expect(screen.getByTestId('dir')).toHaveTextContent('rtl');
    expect(document.documentElement.dir).toBe('rtl');
  });

  it('maintains complete key parity, official AA. Thoddoo Council identity, and legacy name normalization', () => {
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    const dvKeys = Object.keys(TRANSLATIONS.dv).sort();
    expect(dvKeys).toEqual(enKeys);

    expect(THODDOO_IDENTITY.englishName).toBe('AA. Thoddoo Council');
    expect(THODDOO_IDENTITY.dhivehiName).toBe('އަރިއަތޮޅު އުތުރުބުރީ ތޮއްޑޫ ކައުންސިލް');
    expect(THODDOO_IDENTITY.website).toBe('thoddoo.gov.mv');
    expect(THODDOO_IDENTITY.email).toBe('info@thoddoo.gov.mv');
    expect(THODDOO_IDENTITY.phone).toBe('6660537');

    expect(normalizeCouncilName('North Harbor Local Council')).toBe('AA. Thoddoo Council');
    expect(normalizeCouncilName('  north harbor local council  ')).toBe('AA. Thoddoo Council');
    expect(normalizeCouncilName('')).toBe('AA. Thoddoo Council');
    expect(normalizeCouncilName('AA. Thoddoo Council')).toBe('AA. Thoddoo Council');
  });
});
