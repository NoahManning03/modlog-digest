import { context, reddit } from '@devvit/web/server';

/** True when the calling user is a moderator of this community. */
export async function callerIsModerator(): Promise<boolean> {
  const subredditName = context.subredditName;
  if (!subredditName) return false;
  const username = context.username ?? (await reddit.getCurrentUsername());
  if (!username) return false;
  const moderators = await reddit.getModerators({ subredditName, username }).get(10);
  const wanted = username.toLowerCase();
  return moderators.some((moderator) => moderator.username.toLowerCase() === wanted);
}
