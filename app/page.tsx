import { auth } from '@clerk/nextjs/server';
import { SlateApp } from '@/components/slate-app';
import { LandingPage } from '@/components/landing-page';

/**
 * The auth check lives here rather than in the proxy: path matching in
 * middleware can drift from how Next.js actually routes a request, so the
 * guard sits on the resource it protects. Signed-out visitors get the landing
 * page, which requests no task data; the app only renders with a session.
 */
export default async function Page() {
  const { userId } = await auth();
  if (!userId) return <LandingPage />;
  return <SlateApp />;
}
