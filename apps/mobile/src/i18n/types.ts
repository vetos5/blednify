/** The forms a counted text can take; which number gets which is the language's `plural` rule. */
export type PluralForms = { one: string; few?: string; many?: string; other?: string };

export type PluralCategory = keyof PluralForms;

/**
 * One language of the interface, one file: `src/i18n/<code>.ts` (and one line in `languages.ts`).
 *
 * `messages` maps the English text, exactly as the code has it, to the translation. A text that is not listed shows in
 * English. `{name}` stands for a value and must appear in the translation too. A word that needs two translations has
 * a context, written as `Play|verb`. A counted text is listed by its English plural (`{count} songs`) with its forms.
 */
export type Language = {
  code: string;
  /** The language's own name, as the picker shows it. */
  name: string;
  /** For numbers and dates; undefined leaves them to the device (English keeps doing that). */
  locale?: string;
  plural: (n: number) => PluralCategory;
  messages: Record<string, string | PluralForms>;
};
