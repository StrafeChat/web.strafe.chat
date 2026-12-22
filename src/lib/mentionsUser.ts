/** The mention fields of a message, as the server lists them. */
export interface MessageMentionFields {
  mention_everyone?: boolean;
  mentions?: string[];
  mention_roles?: string[];
}

/**
 * Whether a message mentions someone: everyone, them, or a role they hold. The server's lists
 * decide, not the text: a ping its sender was not allowed is not in them, and a reply's is
 * there without being written. Your own message counts too - mentioning a role you hold lights
 * it up for you as for the others, as on Discord.
 */
export function messageMentionsUser(msg: MessageMentionFields, userId: string, heldRoleIds: readonly string[] | undefined): boolean {
  if (!userId) return false;
  if (msg.mention_everyone === true) return true;
  if (msg.mentions?.some((id) => String(id) === userId)) return true;
  return !!heldRoleIds?.length && !!msg.mention_roles?.some((id) => heldRoleIds.includes(String(id)));
}
