/** Plain mod-log row. The digest builder only sees this shape, never Devvit clients. */
export type DigestAction = {
  id: string;
  type: string;
  moderatorName: string;
  createdAt: Date;
  description?: string;
  details?: string;
  targetId?: string;
  targetAuthor?: string;
  targetKind?: 'post' | 'comment' | 'other';
};

export type QueueSnapshot = {
  status: 'ok' | 'unavailable';
  count: number;
  oldestCreatedAt: Date | null;
  truncated: boolean;
};

export type ModmailSnapshot = {
  status: 'ok' | 'partial' | 'unavailable';
  /** Conversations in this community's shared New folder, when the API returns them. */
  newConversations: number | null;
  newTruncated: boolean;
  /**
   * Unread counts from getUnreadCount(). That call has no subreddit argument and
   * is answered as the app account, so it can differ from each moderator's inbox.
   */
  unreadNew: number | null;
  unreadInProgress: number | null;
};

/** One saved removal reason, in the order Reddit returns them. */
export type RemovalReasonRef = {
  id: string;
  title: string;
};

export type DigestInput = {
  subredditName: string;
  now: Date;
  actions: DigestAction[];
  anonymizeMods: boolean;
  modlogTruncated: boolean;
  modlogScanned: number;
  modqueue: QueueSnapshot;
  modmail: ModmailSnapshot;
  /**
   * Saved removal reasons from getSubredditRemovalReasons, in list order.
   * New-style reasons show up in the mod log as an id or a 1-based index.
   */
  removalReasons?: readonly RemovalReasonRef[];
  /** App-account usernames to list with automated accounts, besides the built-in ones. */
  appAccounts?: readonly string[];
};

export type CountRow = {
  label: string;
  current: number;
  prior: number;
};

export type ModRow = {
  label: string;
  current: number;
  prior: number | null;
  automated: boolean;
};

export type UserRow = {
  username: string;
  count: number;
};

export type DigestReport = {
  subredditName: string;
  generatedAt: Date;
  windowStart: Date;
  priorWindowStart: Date;
  anonymizeMods: boolean;
  modlogTruncated: boolean;
  modlogScanned: number;
  totalCurrent: number;
  totalPrior: number;
  actions: CountRow[];
  postRemovals: CountRow;
  commentRemovals: CountRow;
  removalsWithReason: number;
  removalCount: number;
  postReasons: CountRow[];
  commentReasons: CountRow[];
  humanMods: ModRow[];
  automatedMods: ModRow[];
  topRemovalUsers: UserRow[];
  topBanUsers: UserRow[];
  modqueue: QueueSnapshot;
  modmail: ModmailSnapshot;
};

export const NO_REASON = 'No reason recorded';
export const SPAM_REASON = 'Marked as spam';

export const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
/** How far an addremovalreason may sit from the removal it explains. */
export const REASON_MATCH_MS = 2 * 60 * 60 * 1000;
export const MODMAIL_BODY_LIMIT = 9000;

export const POST_REMOVAL_TYPES = new Set(['removelink', 'spamlink']);
export const COMMENT_REMOVAL_TYPES = new Set(['removecomment', 'spamcomment']);
export const REMOVAL_TYPES = new Set([...POST_REMOVAL_TYPES, ...COMMENT_REMOVAL_TYPES]);
