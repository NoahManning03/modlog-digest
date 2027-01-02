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

/** A failed moderator check is not treated as moderator access. */
export async function moderatorCheck(check: () => Promise<boolean> = callerIsModerator): Promise<boolean> {
  try {
    return await check();
  } catch (error) {
    console.error('Could not confirm moderator status', error instanceof Error ? error.message : 'unknown');
    return false;
  }
}
