import type { Language } from './types';

/** English is what the code says: nothing to look up. */
export default { code: 'en', name: 'English', plural: (n) => (n === 1 ? 'one' : 'other'), messages: {} } satisfies Language;
