import { esc, layout, p, type Digest } from './digests';

export function inviteEmail(input: {
  inviter: string;
  project: string;
  role: 'editor' | 'viewer';
  url: string;
}): Digest {
  const { inviter, project, role, url } = input;
  return {
    subject: `${inviter} invited you to “${project}” on Slate`,
    html: layout(
      `Join ${project}`,
      p(
        `<strong>${esc(inviter)}</strong> invited you to ${
          role === 'viewer' ? 'view' : 'work on'
        } <strong>${esc(project)}</strong> in Slate. The invite works for 7 days.`
      ),
      url,
      'Open invite'
    ),
  };
}
