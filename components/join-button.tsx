'use client';

import { acceptInvite } from '@/lib/collab';
import { ErrorText, primaryButtonClass, useAction } from '@/components/dialog';

export function JoinButton({ token }: { token: string }) {
  const { busy, error, run } = useAction();
  return (
    <div className="mt-6 max-w-sm">
      <button
        disabled={busy}
        onClick={() =>
          run(async () => {
            const { projectId } = await acceptInvite(token);
            window.location.assign(`/?project=${encodeURIComponent(projectId)}`);
          })
        }
        className={primaryButtonClass}
      >
        Join project
      </button>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
