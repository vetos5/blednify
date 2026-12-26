import { I18nManager, Platform } from 'react-native';
import { create, useStore } from 'zustand';

import { applyLanguage, LANGUAGES, languageFor } from '@/i18n';
import { kv } from './settings';

const K_LANGUAGE = 'settings.language';

/** 'system' follows the phone or browser; else a language code. */
export type LanguagePref = string;

function deviceLocale(): string | undefined {
  if (Platform.OS === 'web') return typeof navigator === 'undefined' ? undefined : navigator.language;
  // Android and iOS both tell React Native the system locale; Intl is the fallback.
  return I18nManager?.getConstants?.().localeIdentifier ?? Intl.DateTimeFormat().resolvedOptions().locale;
}

export const resolveLanguage = (pref: LanguagePref): string => (pref === 'system' ? languageFor(deviceLocale()) : languageFor(pref));

function applyPref(pref: LanguagePref): string {
  const code = resolveLanguage(pref);
  applyLanguage(code);
  if (Platform.OS === 'web' && typeof document !== 'undefined') document.documentElement.lang = code;
  return code;
}

const saved = kv.getString(K_LANGUAGE);
const initial: LanguagePref = saved && LANGUAGES.some((l) => l.code === saved) ? saved : 'system';

/** `code` is the language on screen. The root layout is keyed by it, so a change redraws every screen. */
export const languageStore = create<{ pref: LanguagePref; code: string }>(() => ({ pref: initial, code: applyPref(initial) }));

export function setLanguagePref(pref: LanguagePref): void {
  if (pref === 'system') kv.remove(K_LANGUAGE);
  else kv.set(K_LANGUAGE, pref);
  languageStore.setState({ pref, code: applyPref(pref) });
}

export const useLanguagePref = (): LanguagePref => useStore(languageStore, (s) => s.pref);
export const useLanguage = (): string => useStore(languageStore, (s) => s.code);
