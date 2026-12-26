import type { ProjectMember } from '@/types/matrix';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();

export function MemberAvatar({ member, className = 'size-6' }: { member: ProjectMember; className?: string }) {
  return (
    <span
      title={member.name}
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-[10px] font-semibold text-muted-foreground ring-2 ring-background ${className}`}
    >
      {initials(member.name)}
      {member.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- tiny, remote, already sized by Clerk
        <img src={member.imageUrl} alt="" className="absolute inset-0 size-full object-cover" />
      )}
    </span>
  );
}

export function AvatarStack({ members, max = 4 }: { members: ProjectMember[]; max?: number }) {
  return (
    <span className="flex items-center -space-x-1" aria-label={members.map((m) => m.name).join(', ')} role="img">
      {members.slice(0, max).map((m) => (
        <MemberAvatar key={m.userId} member={m} />
      ))}
      {members.length > max && (
        <span className="pl-3 text-[11px] text-muted-foreground tabular-nums">+{members.length - max}</span>
      )}
    </span>
  );
}
