# Modlog Digest

Modlog Digest is a moderation tool for Reddit communities. After a moderator installs it, the app sends a weekly summary of the mod log to modmail. There is nothing to configure before the first digest. The default is Monday at 14:00 UTC, delivered as a Mod Discussion that only moderators can see.

It is meant for mid-size communities that want a readable weekly picture of removals, moderator workload, the mod queue, and unanswered modmail, without pasting the raw log into a spreadsheet.

## What moderators see

Each digest covers the last 7 days and compares those totals with the 7 days before that. It includes:

- Action counts by type, such as removals, approvals, and bans
- Post removals and comment removals, grouped by removal reason when the mod log has one
- How many actions each human moderator took, with AutoModerator, u/reddit, and app accounts listed separately
- Accounts with the most removals, and accounts with the most bans
- How many items are in the mod queue, and how long the oldest fetched item has been waiting
- How many conversations are in modmail's New folder, plus unread counts when Reddit returns them

The message is shortened if it would be too long for modmail. The app does not post in the community and does not message ordinary members.

Moderators can also open the community menu and choose **Generate mod digest now**. Reddit shows a confirmation toast immediately. The digest itself arrives in modmail a moment later.

**Preview mod digest** builds the same digest with the community's current settings and shows it only to the moderator who asked. The preview states the configured delivery and the weekly schedule in UTC. It does not send modmail or a Mod Discussion, and it does not mark a digest as sent or change the schedule. A long preview is shortened, and the preview says so. If the community is too busy to finish the preview quickly, the menu shows a toast and asks you to use **Generate mod digest now** for the full digest in modmail.

## Permissions

The app asks only for what the digest needs.

| Permission | Why |
| --- | --- |
| Reddit API, as the installed app account | Read the mod log, mod queue, and modmail, and send the digest back to modmail. Installing the app adds its account as a moderator so those moderator reads are possible. |
| Redis | Remember the weekly schedule, the last run time, and a flag that the first install digest was already sent. |
| HTTP fetch | Off. The app does not contact any server outside Reddit. |
| Payments, media uploads, realtime | Off. Not used. |

The app does not submit posts or comments as a redditor.

## Data handling

Nothing leaves Reddit. The digest is built on Reddit's servers and written to that community's modmail. Redis stores only the schedule id, the cron string, the last run time, whether that run succeeded, and a short-lived lock. It does not store the digest, the mod log, or lists of usernames.

Moderator names can be hidden with a setting. Removed and banned account names stay visible, because moderators need them. AutoModerator, u/reddit, u/devvit-dev-bot, and app accounts such as this app stay named either way.

See [PRIVACY.md](PRIVACY.md) and [TERMS.md](TERMS.md).

## How to configure

Install the app on the community, then open its install settings. Every setting has a default, so the weekly digest works if you change nothing.

- **Weekly digest day (UTC).** Default Monday.
- **Weekly digest hour (UTC).** Default 14:00 UTC. This is not your local time.
- **Where to send the digest.** Mod Discussion (default) or a modmail notification.
- **Hide individual moderator names.** Off by default. When on, human moderators appear as Mod A, Mod B, and so on. Those labels belong to that one message and are not the same person from week to week.

After you change the day or the hour, run **Generate mod digest now** once. That sends a digest and confirms the new weekly time. Saving the setting also tries to update the schedule immediately, and again a few seconds later, so a change to only one of the two fields is picked up even if you do not send a digest by hand.

## How a digest is sent

1. On install, the app schedules the weekly job and sends the first digest for the past 7 days.
2. After that, the weekly job sends the digest on the configured day and hour.
3. Any moderator can send another one from the community menu.
4. Any moderator can preview the current digest from the community menu. The preview is not sent.

Updating the app refreshes the schedule. It does not send an extra digest.

## Removal reasons and modmail counts

Removal reasons are often missing. When a moderator picks a reason, Reddit usually adds a second log entry (`addremovalreason`). Older rows put the title in `details`. New saved responses (the Removals category) put a numeric id or a 1-based position in that list instead. The digest loads the community's removal reasons with `getSubredditRemovalReasons` and matches the id first, then the list position, so "Test rule: off-topic" stays the title. An id that cannot be matched is shown as **Reason #id**, never as a bare number. The removal entry itself is often blank, or it only says something generic such as `confirm_spam`. The digest links a reason to a removal when they refer to the same post or comment and happen within two hours. If it cannot find one, it says **No reason recorded**. Spam removals without a rule are grouped as **Marked as spam**.

Action types are shown with readable names (`acceptmoderatorinvite` becomes "Accept mod invite"). An action type the app has not mapped is split into words and capitalized.

The New-folder count is this community's shared unanswered modmail, as far as the conversations API allows. The separate unread numbers come from `getUnreadCount()`, which does not take a community filter and is answered for the app account. They can differ from the unread badge each moderator sees. Both lines are labeled in the digest. If either call fails, the digest still sends and says that part was unavailable.

Very active communities are scanned up to 2,500 mod-log actions and 300 mod-queue items. The digest says so when a scan stops early, and an empty section from a truncated mod log says the scan was incomplete. An empty mod queue is reported as no items found, because the queue parser can drop a response it cannot read. If a queue or modmail page stops while more pages remain, or a modmail page's ids do not match, that section says the count may be incomplete.

## Playtest and publish

Use Node.js 24 or newer (`nvm use` reads `.nvmrc`). Do this from a machine that is logged into Reddit. Do not publish from an environment that has no Reddit login.

```bash
npm install
npx devvit login
npx devvit playtest r/your_test_subreddit
```

`your_test_subreddit` must be a community you moderate with fewer than 200 members. The `r/` prefix is optional. You can also run `npm run dev -- r/your_test_subreddit`, which is the same playtest command.

Playtest installs the app and streams logs. The first install sends a digest and schedules the weekly job. Later code updates should refresh the schedule without sending another digest. If a playtest wipes the installation's storage, the next install sends the first digest again.

On the test community, open the subreddit menu and choose **Preview mod digest**. Confirm the form shows the current delivery and the weekly time in UTC, and that no new modmail or Mod Discussion arrives. Close the form, then use **Generate mod digest now** and confirm that send still works.

Check types and tests before you upload:

```bash
npm run type-check
npm test
npm run build
```

Upload a private version, then submit it for public App Directory review:

```bash
npx devvit upload
npx devvit publish --public
```

`npx devvit publish` without `--public` submits an unlisted version. `--public` is what makes the app installable from the directory after Reddit approves it. Publishing uploads the source, including this README, for review.

## For reviewers

- Server entry: `src/index.ts`, built to `dist/server/index.cjs`
- Config: `devvit.json`
- Digest math and markdown are pure functions in `src/digest/`, covered by `src/digest/digest.test.ts`
- No HTTP allow-list, no payments, no language model, no client web view
