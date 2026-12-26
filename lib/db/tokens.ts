import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { getDb } from '@/lib/mongodb';
import { AppError } from '@/lib/errors';
import type { ApiToken } from '@/types/matrix';
import { ensureIndexes } from './indexes';

interface TokenDoc extends Omit<ApiToken, 'id'> {
  /** SHA-256 of the token. The token has 256 bits of entropy, so no salt is needed. */
  _id: string;
  publicId: string;
  userId: string;
}

export const TOKEN_PREFIX = 'slate_';
const MAX_TOKENS = 20;
const TOUCH_EVERY_MS = 60_000;

const collection = async () => (await getDb()).collection<TokenDoc>('api_tokens');
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

const toToken = (d: TokenDoc): ApiToken => ({
  id: d.publicId,
  name: d.name,
  scope: d.scope,
  hint: d.hint,
  createdAt: d.createdAt,
  lastUsedAt: d.lastUsedAt,
});

export async function listTokens(userId: string): Promise<ApiToken[]> {
  await ensureIndexes();
  return (await (await collection()).find({ userId }).sort({ createdAt: -1 }).toArray()).map(toToken);
}

/** Returns the secret itself exactly once; only its hash is stored. */
export async function createToken(
  userId: string,
  input: { name: unknown; scope: unknown }
): Promise<{ token: ApiToken; secret: string }> {
  await ensureIndexes();
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 60) : '';
  if (!name) throw new AppError(400, 'Name the assistant this is for.');
  if (input.scope !== 'read' && input.scope !== 'write') {
    throw new AppError(400, 'Scope must be read or write.');
  }
  const col = await collection();
  if ((await col.countDocuments({ userId })) >= MAX_TOKENS) {
    throw new AppError(409, `You can have up to ${MAX_TOKENS} tokens. Remove one first.`);
  }
  const secret = TOKEN_PREFIX + randomBytes(32).toString('base64url');
  const doc: TokenDoc = {
    _id: hash(secret),
    publicId: randomUUID(),
    userId,
    name,
    scope: input.scope,
    hint: secret.slice(0, TOKEN_PREFIX.length + 4),
    createdAt: new Date().toISOString(),
  };
  await col.insertOne(doc);
  return { token: toToken(doc), secret };
}

export async function revokeToken(userId: string, id: string): Promise<void> {
  await (await collection()).deleteOne({ userId, publicId: id });
}

export async function verifyToken(
  secret: string
): Promise<{ userId: string; scope: ApiToken['scope'] } | null> {
  if (!secret.startsWith(TOKEN_PREFIX)) return null;
  const col = await collection();
  const doc = await col.findOne({ _id: hash(secret) });
  if (!doc) return null;
  if (!doc.lastUsedAt || Date.now() - new Date(doc.lastUsedAt).getTime() > TOUCH_EVERY_MS) {
    await col.updateOne({ _id: doc._id }, { $set: { lastUsedAt: new Date().toISOString() } });
  }
  return { userId: doc.userId, scope: doc.scope };
}
