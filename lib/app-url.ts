/** The address people should use: configured when set, else where they came in. */
export const appUrl = (request: Request): string =>
  (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, '');
