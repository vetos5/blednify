/** Kept apart from api.ts (which reads the settings) so the pure modules and their tests can throw and recognise it. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
