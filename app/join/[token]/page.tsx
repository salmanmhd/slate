import { auth } from '@clerk/nextjs/server';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { JoinButton } from '@/components/join-button';
import { LogoMark } from '@/components/logo';
import { previewInvite, type InvitePreview } from '@/lib/db/projects';
import { AppError } from '@/lib/errors';

export const metadata = { title: 'Join a project · Slate', robots: { index: false }, referrer: 'no-referrer' as const };

/** Opening an invite never joins by itself: that takes a click. */
export default async function JoinPage({ params }: PageProps<'/join/[token]'>) {
  const { token } = await params;
  const { userId, redirectToSignIn } = await auth();
  if (!userId) return redirectToSignIn();

  let invite: InvitePreview | null = null;
  let problem = '';
  try {
    invite = await previewInvite(userId, token);
  } catch (err) {
    if (!(err instanceof AppError)) throw err;
    problem = err.message;
  }
  if (invite?.alreadyMember) redirect('/');

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <LogoMark className="size-9" />
      {invite ? (
        <>
          <h1 className="font-heading mt-6 max-w-md text-2xl font-semibold tracking-tight text-balance break-words">
            Join {invite.projectName}
          </h1>
          <p className="mt-2 max-w-sm text-sm text-muted-foreground">
            {invite.inviter} invited you. You’ll be able to{' '}
            {invite.role === 'viewer' ? 'see its tasks' : 'see, add and edit its tasks'}. Your private tasks stay private.
          </p>
          <JoinButton token={token} />
        </>
      ) : (
        <>
          <h1 className="font-heading mt-6 text-2xl font-semibold tracking-tight">This invite no longer works</h1>
          <p className="mt-2 max-w-sm text-sm text-muted-foreground">{problem}</p>
          <Link href="/" className="focus-ring mt-6 rounded-xl bg-foreground px-5 py-2.5 text-sm font-semibold text-background">
            Go to Slate
          </Link>
        </>
      )}
    </main>
  );
}
