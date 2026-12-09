import { context } from '@devvit/web/server';
import { canonicalName } from '../digest/settings.ts';

/**
 * Usernames that belong to this installation rather than a human moderator.
 * The app account is usually the app slug (`modlog-digest`). Playtest actions
 * are often attributed to `devvit-dev-bot`. `appSlug` and `appName` cover a
 * renamed install. These are grouped with AutoModerator, not human moderators.
 */
export function currentAppAccounts(): string[] {
  const raw = [context.appSlug, context.appName, 'modlog-digest', 'devvit-dev-bot'];
  const seen = new Set<string>();
  const names: string[] = [];
  for (const value of raw) {
    if (typeof value !== 'string') continue;
    const name = canonicalName(value);
    const key = name.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  return names;
}
