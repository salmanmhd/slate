import { clerkClient } from '@clerk/nextjs/server';

export interface Profile {
  name: string;
  email?: string;
  imageUrl?: string;
  /** Lower-cased. An unverified address proves nothing about who is asking. */
  verifiedEmails: string[];
}

export async function getProfile(userId: string): Promise<Profile> {
  const user = await (await clerkClient()).users.getUser(userId);
  const email = user.primaryEmailAddress?.emailAddress;
  return {
    name: user.fullName || user.username || email?.split('@')[0] || 'Someone',
    email,
    imageUrl: user.imageUrl,
    verifiedEmails: user.emailAddresses
      .filter((e) => e.verification?.status === 'verified')
      .map((e) => e.emailAddress.toLowerCase()),
  };
}

/** The account that owns this address, if there is one. Best effort. */
export async function findUserIdByEmail(email: string): Promise<string | null> {
  try {
    const { data } = await (await clerkClient()).users.getUserList({ emailAddress: [email], limit: 1 });
    return data[0]?.id ?? null;
  } catch (err) {
    console.warn('[profile] could not look up an invited address:', err);
    return null;
  }
}
