// Pure (no native imports) so it is unit-tested (test/redact.test.ts).

/**
 * Blanks the credentials a message may carry: Subsonic's `t=`/`s=`/`p=` query values (they sit in every stream and cover
 * URL) and `Bearer` tokens, so an error that quotes a URL never puts them in logcat or a toast.
 */
export function redactSecrets(text: string): string {
  return text.replace(/([?&;](?:t|s|p|token|u)=)[^&\s"'<>)]*/gi, '$1***').replace(/(Bearer\s+)[\w.~+/=-]+/gi, '$1***');
}
