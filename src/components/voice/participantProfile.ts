import type { VoiceState } from '../../api/voice';
import type { RoomParticipant } from '../../api/rooms';
import { auth } from '../../stores/auth';
import { spaceMembers } from '../../stores/spaceMembers';
import { spaceRoles } from '../../stores/spaces';
import { openUserProfileFromParticipant } from '../../stores/userProfilePopover';

/** Open the profile card of someone in a voice room, from whatever we know about them. */
export function openVoiceParticipantProfile(anchor: HTMLElement, st: VoiceState, spaceId?: string): void {
  const member = spaceId ? spaceMembers.bySpaceId[spaceId]?.find((m) => m.id === st.user_id) : undefined;
  const participant: RoomParticipant = member ?? {
    id: st.user_id,
    username: st.user?.username ?? '',
    display_name: st.user?.display_name ?? '',
    avatar: st.user?.avatar,
    bot: st.user?.bot,
  };
  openUserProfileFromParticipant({
    participant,
    anchor,
    currentUserId: auth.user?.id,
    spaceRoles: spaceId ? spaceRoles(spaceId) : undefined,
    spaceId,
  });
}
