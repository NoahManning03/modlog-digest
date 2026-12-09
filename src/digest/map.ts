import type { DigestAction } from './types.ts';

/** Structural slice of a Devvit ModAction. Kept here so tests do not import the Reddit client. */
export type ModActionLike = {
  id: string;
  type: string;
  moderatorName: string;
  createdAt: Date;
  description?: string | undefined;
  details?: string | undefined;
  target?: {
    id: string;
    author?: string | undefined;
  } | undefined;
};

function kindFromId(id: string): 'post' | 'comment' | 'other' {
  if (id.startsWith('t3_')) return 'post';
  if (id.startsWith('t1_')) return 'comment';
  return 'other';
}

export function toDigestAction(action: ModActionLike): DigestAction {
  const digest: DigestAction = {
    id: action.id,
    type: action.type,
    moderatorName: action.moderatorName,
    createdAt: action.createdAt,
  };
  if (action.description) digest.description = action.description;
  if (action.details) digest.details = action.details;
  if (action.target?.id) {
    digest.targetId = action.target.id;
    digest.targetKind = kindFromId(action.target.id);
  }
  if (action.target?.author) digest.targetAuthor = action.target.author;
  return digest;
}
