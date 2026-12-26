'use client';

import React from 'react';
import { useMatrixStore } from '@/lib/store';
import * as collab from '@/lib/collab';
import type { ApiToken } from '@/types/matrix';
import { CopyButton, Dialog, ErrorText, fieldClass, primaryButtonClass, useAction } from '@/components/dialog';

export function ConnectDialog() {
  const open = useMatrixStore((s) => s.dialog?.kind === 'connect');
  const closeDialog = useMatrixStore((s) => s.closeDialog);
  if (!open) return null;
  return <ConnectContent onClose={closeDialog} />;
}

const day = (iso: string) => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' });

function ConnectContent({ onClose }: { onClose: () => void }) {
  const [tokens, setTokens] = React.useState<ApiToken[]>([]);
  const [name, setName] = React.useState('');
  const [scope, setScope] = React.useState<ApiToken['scope']>('write');
  const [secret, setSecret] = React.useState<string | null>(null);
  const { busy, error, run } = useAction();
  const url = `${window.location.origin}/api/mcp`;

  React.useEffect(() => {
    let current = true;
    collab.listTokens().then(
      (list) => current && setTokens(list),
      () => {}
    );
    return () => {
      current = false;
    };
  }, []);

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const made = await collab.createToken(name.trim(), scope);
      setTokens((list) => [made.token, ...list]);
      setSecret(made.secret);
      setName('');
    });
  };

  return (
    <Dialog title="Connect your AI" onClose={onClose}>
      <p className="text-[13px] leading-relaxed text-muted-foreground">
        Let Claude, Cursor or any assistant that supports MCP add tasks, sort them, move deadlines and tell you what
        needs attention. It sees what you see, shared projects included.
      </p>

      {secret ? (
        <div className="mt-4 space-y-4">
          <p role="status" className="text-[13px] font-medium text-foreground">
            Copy this now. The token is not shown again.
          </p>
          <Snippet
            label="Claude Code: run this in a terminal"
            text={`claude mcp add --transport http slate ${url} --header "Authorization: Bearer ${secret}"`}
          />
          <Snippet
            label="Cursor and others: add this to the MCP settings"
            text={JSON.stringify({ mcpServers: { slate: { url, headers: { Authorization: `Bearer ${secret}` } } } }, null, 2)}
          />
          <button onClick={() => setSecret(null)} className={primaryButtonClass}>
            I’ve copied it
          </button>
        </div>
      ) : (
        <form onSubmit={create} className="mt-4 flex flex-wrap gap-2">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            placeholder="Which assistant? e.g. Claude Code"
            aria-label="Name of the assistant"
            className={`${fieldClass} flex-1 basis-48`}
          />
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as ApiToken['scope'])}
            aria-label="What it may do"
            className={fieldClass}
          >
            <option value="write">Read and change</option>
            <option value="read">Read only</option>
          </select>
          <button type="submit" disabled={busy || !name.trim()} className={primaryButtonClass}>
            Create token
          </button>
        </form>
      )}
      <ErrorText>{error}</ErrorText>

      {tokens.length > 0 && (
        <>
          <h3 className="mt-6 mb-1 text-xs text-muted-foreground">Connected</h3>
          <ul className="divide-y divide-border/50">
            {tokens.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-foreground">{t.name}</p>
                  <p className="text-xs text-muted-foreground">
                    <span className="font-mono">{t.hint}…</span> {t.scope === 'read' ? 'Read only' : 'Read and change'},{' '}
                    {t.lastUsedAt ? `last used ${day(t.lastUsedAt)}` : 'never used'}
                  </p>
                </div>
                <button
                  onClick={() =>
                    run(async () => {
                      await collab.revokeToken(t.id);
                      setTokens((list) => list.filter((x) => x.id !== t.id));
                    })
                  }
                  disabled={busy}
                  aria-label={`Disconnect ${t.name}`}
                  className="focus-ring rounded-md text-xs text-muted-foreground transition-colors hover:text-destructive"
                >
                  Disconnect
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Dialog>
  );
}

function Snippet({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{label}</p>
        <CopyButton text={text} />
      </div>
      <pre className="max-h-40 overflow-auto rounded-xl border border-border/60 bg-background p-3 font-mono text-[11px] leading-relaxed break-all whitespace-pre-wrap text-foreground">
        {text}
      </pre>
    </div>
  );
}
