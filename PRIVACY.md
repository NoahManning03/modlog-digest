# Privacy policy

Modlog Digest is a moderation tool that runs inside Reddit. This policy describes what the app does with community data.

## Who can use it

Only moderators of a community where the app is installed can open its menu or change its settings. The weekly message is sent to that community's modmail, where the moderator team can read it.

## What the app reads

While building a digest, the app reads, from Reddit, for that community only:

- the moderation log for the last 14 days
- the community's saved removal-reason titles, so a numeric id in the log can be shown as that title
- the current mod queue
- modmail conversations in the shared New folder, plus the unread counts Reddit returns to the app account

The digest can include moderator usernames, action types, removal reasons when the log contains them, and the usernames of accounts that were removed or banned. A setting can hide human moderator names in the message. It does not hide removed or banned accounts, because that is the point of the workload summary.

A moderator can also preview the current digest. That preview is shown only to the moderator who asked for it. It is not sent to modmail and it is not stored.

## What the app stores

The app stores a few small values in Reddit-hosted Redis for that installation:

- the id and cron string of the weekly job
- the time of the last digest attempt and whether it succeeded
- a flag that the install digest was already sent
- short-lived locks so two runs do not send the same install digest

It does not store the digest text, the mod log, modmail bodies, or lists of usernames.

## What leaves Reddit

Nothing. The app does not use HTTP fetch, external servers, analytics, or a language model. Digest text is written back to Reddit modmail, or shown privately to the moderator who asked for a preview, and is not copied anywhere else.

## How long data lasts

Redis keys live with the installation. Uninstalling the app removes the app from the community. Moderators can uninstall it at any time from the community's app settings. Messages already sent to modmail stay in modmail until moderators archive or delete them.

## Contact

Questions about this app can be sent to the app developer through Reddit. This app is not operated by Reddit, and this policy is not Reddit's privacy policy.
