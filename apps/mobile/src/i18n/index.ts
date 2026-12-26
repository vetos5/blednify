// The interface's texts in the chosen language. No React, no storage: core/language.ts picks the language and the root
// layout redraws the whole app when it changes, so a screen just calls `t()` while it renders. Never call these when a
// module loads: a constant holds `msg('…')` (English) and whoever shows it calls `t()` on it.
import en from './en';
import { LANGUAGES } from './languages';
import type { Language, PluralForms } from './types';

export { LANGUAGES };
export type { Language };

export type Params = Record<string, string | number>;

let current: Language = en;

export const language = (): string => current.code;

/** The locale for numbers and dates; undefined = the device's (English). */
export const locale = (): string | undefined => current.locale;

export function applyLanguage(code: string): void {
  current = LANGUAGES.find((l) => l.code === code) ?? en;
}

/** The language of the app for a device locale like `uk-UA` or `uk_UA`; English when the app doesn't have it. */
export function languageFor(deviceLocale: string | null | undefined): string {
  const code = deviceLocale?.split(/[-_]/)[0]?.toLowerCase();
  return LANGUAGES.find((l) => l.code === code)?.code ?? en.code;
}

function fill(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (all, name: string) => (Object.hasOwn(params, name) ? String(params[name]) : all));
}

function lookup(key: string): string | PluralForms | undefined {
  return Object.hasOwn(current.messages, key) ? current.messages[key] : undefined;
}

/** The translation of an English text. */
export function t(text: string, params?: Params): string {
  const found = lookup(text);
  return fill(typeof found === 'string' ? found : text, params);
}

/** `t` for a word that needs more than one translation: "Play" the verb, "Song" the level. */
export function tx(context: string, text: string, params?: Params): string {
  const found = lookup(`${text}|${context}`);
  return typeof found === 'string' ? fill(found, params) : t(text, params);
}

/**
 * A counted text: `tn('{count} song', '{count} songs', n)`. `{count}` is filled with the number, written the
 * language's way. `context` tells two grammatical uses apart ("3 songs" as a label, or as what was deleted).
 */
export function tn(one: string, other: string, count: number, params?: Params, context?: string): string {
  const found = (context ? lookup(`${other}|${context}`) : undefined) ?? lookup(other);
  const text =
    found && typeof found !== 'string'
      ? (found[current.plural(count)] ?? found.many ?? found.other ?? found.one)
      : count === 1
        ? one
        : other;
  return fill(text, { count: count.toLocaleString(locale()), ...params });
}

/** Marks an English text kept in a constant, so it is translated where it is shown: `t(option.label)`. */
export const msg = <T extends string>(text: T): T => text;
