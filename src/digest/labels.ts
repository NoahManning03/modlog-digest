/**
 * Human labels for mod-log action types. Reddit's log uses concatenated or
 * snake_case names (`acceptmoderatorinvite`, `edit_saved_response`). Unknown
 * types fall back to splitting those words and capitalizing them.
 */
export const ACTION_LABELS: Record<string, string> = {
  acceptmoderatorinvite: 'Accept mod invite',
  add_community_topics: 'Add community topic',
  addcontributor: 'Add contributor',
  addmoderator: 'Add moderator',
  addnote: 'Add mod note',
  addremovalreason: 'Add removal reason',
  adjust_post_crowd_control_level: 'Adjust crowd control',
  approvecomment: 'Approve comment',
  approvelink: 'Approve post',
  banuser: 'Ban user',
  collections: 'Collection change',
  community_styling: 'Community styling',
  community_widgets: 'Community widgets',
  create_award: 'Create award',
  create_scheduled_post: 'Create scheduled post',
  createremovalreason: 'Create removal reason',
  createrule: 'Create rule',
  delete_award: 'Delete award',
  delete_scheduled_post: 'Delete scheduled post',
  deleteoverriddenclassification: 'Delete overridden classification',
  deleteremovalreason: 'Delete removal reason',
  deleterule: 'Delete rule',
  deletenote: 'Delete mod note',
  dev_platform_app_changed: 'Change app',
  dev_platform_app_disabled: 'Disable app',
  dev_platform_app_enabled: 'Enable app',
  dev_platform_app_installed: 'Install app',
  dev_platform_app_uninstalled: 'Uninstall app',
  disable_award: 'Disable award',
  disable_post_crowd_control_filter: 'Disable crowd control filter',
  distinguish: 'Distinguish',
  edit_post_requirements: 'Edit post requirements',
  edit_saved_response: 'Saved response change',
  edit_scheduled_post: 'Edit scheduled post',
  editflair: 'Edit flair',
  editsettings: 'Edit settings',
  editrule: 'Edit rule',
  enable_award: 'Enable award',
  enable_post_crowd_control_filter: 'Enable crowd control filter',
  events: 'Event change',
  hidden_award: 'Hidden award',
  ignorereports: 'Ignore reports',
  invitemoderator: 'Invite moderator',
  invitesubscriber: 'Invite subscriber',
  lock: 'Lock',
  marknsfw: 'Mark NSFW',
  markoriginalcontent: 'Mark original content',
  mod_award_given: 'Give award',
  modmail_enrollment: 'Modmail enrollment',
  muteuser: 'Mute user',
  overrideclassification: 'Override classification',
  remove_community_topics: 'Remove community topic',
  removecomment: 'Remove comment',
  removecontributor: 'Remove contributor',
  removelink: 'Remove post',
  removemoderator: 'Remove moderator',
  removewikicontributor: 'Remove wiki contributor',
  reorderremovalreason: 'Reorder removal reasons',
  reordermoderators: 'Reorder moderators',
  reorderrules: 'Reorder rules',
  setcontestmode: 'Set contest mode',
  setpermissions: 'Set permissions',
  setsuggestedsort: 'Set suggested sort',
  showcomment: 'Show comment',
  snoozereports: 'Snooze reports',
  spamcomment: 'Remove comment as spam',
  spamlink: 'Remove post as spam',
  spoiler: 'Mark spoiler',
  sticky: 'Sticky',
  submit_content_rating_survey: 'Submit content rating',
  submit_scheduled_post: 'Submit scheduled post',
  unbanuser: 'Unban user',
  unignorereports: 'Unignore reports',
  uninvitemoderator: 'Uninvite moderator',
  unlock: 'Unlock',
  unmuteuser: 'Unmute user',
  unsnoozereports: 'Unsnooze reports',
  unspoiler: 'Unmark spoiler',
  unsetcontestmode: 'Unset contest mode',
  unsticky: 'Unsticky',
  updateremovalreason: 'Update removal reason',
  wikibanned: 'Wiki ban',
  wikicontributor: 'Wiki contributor',
  wikipagelisted: 'Wiki page listed',
  wikipermlevel: 'Wiki permission level',
  wikirevise: 'Wiki edit',
  wikiunbanned: 'Wiki unban',
};

const ACRONYMS: Record<string, string> = {
  id: 'ID',
  nsfw: 'NSFW',
  url: 'URL',
};

function displayWord(word: string, index: number): string {
  const lower = word.toLowerCase();
  const acronym = ACRONYMS[lower];
  if (acronym) return acronym;
  if (index > 0 && (lower === 'a' || lower === 'of' || lower === 'the')) return lower;
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** Split snake_case, kebab-case, and camelCase, then capitalize each word. */
export function humanizeActionType(type: string): string {
  const words = type
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
  if (words.length === 0) return type;
  return words.map((word, index) => displayWord(word, index)).join(' ');
}

export function actionLabel(type: string): string {
  return ACTION_LABELS[type] ?? humanizeActionType(type);
}
