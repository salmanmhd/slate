/** A failure whose message is safe, and useful, to show to whoever caused it. */
export class AppError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 410,
    message: string
  ) {
    super(message);
    this.name = 'AppError';
  }
}
