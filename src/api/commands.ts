import { api } from './client';
import type { BotAbout } from './developers';
import type { ReportReason } from './instance';
import type { Message, MessageComponent } from './messages';
import type { RoomParticipant } from './rooms';

/** Commands bots declare, and using them. See /docs/commands/. */

export const COMMAND_TYPE = { slash: 1, user: 2, message: 3 } as const;

export const OPTION_TYPE = {
  subcommand: 1,
  group: 2,
  text: 3,
  integer: 4,
  boolean: 5,
  user: 6,
  room: 7,
  role: 8,
  mentionable: 9,
  number: 10,
} as const;

export interface CommandChoice {
  name: string;
  value: string | number;
}

export interface CommandOption {
  type: number;
  name: string;
  description: string;
  required?: boolean;
  choices?: CommandChoice[];
  options?: CommandOption[];
  min_value?: number;
  max_value?: number;
  min_length?: number;
  max_length?: number;
  autocomplete?: boolean;
  room_types?: number[];
}

export interface BotCommand {
  id: string;
  application_id: string;
  /** COMMAND_TYPE */
  type: number;
  name: string;
  description: string;
  options?: CommandOption[];
  /** Decimal string of the bits a member needs unless the space says otherwise; "0" is
   * administrators only, null everyone. */
  default_member_permissions: string | null;
  pm_permission?: boolean;
  version: string;
}

export interface BotCommands {
  bot: RoomParticipant;
  commands: BotCommand[];
}

/** An option as filled in: a subcommand carries its own options, an argument its value. */
export interface GivenOption {
  name: string;
  value?: string | number | boolean;
  options?: GivenOption[];
  /** Autocomplete: the option being typed. */
  focused?: boolean;
}

/** A button pressed, or a menu used, on a message everyone sees (`message_id`) or on one only
 * this person does (`token`). */
export interface PressInput {
  type: 3;
  bot_id: string;
  message_id?: string;
  token?: string;
  custom_id: string;
  component_type: number;
  values?: string[];
}

/** A form as filled in: what was written, by input. */
export interface SendFormInput {
  type: 5;
  bot_id: string;
  token: string;
  /** The interaction the form was the answer to. */
  interaction_id: string;
  fields: Record<string, string>;
}

/** A window a bot asks this person to fill in: rows of one text input each. */
export interface BotForm {
  custom_id: string;
  title: string;
  components: MessageComponent[];
  token: string;
}

export interface UseCommandInput {
  /** 2 uses the command, 4 asks for completions. */
  type: 2 | 4;
  bot_id: string;
  command_id: string;
  version: string;
  options?: GivenOption[];
  /** The person or message a menu command is used on. */
  target_id?: string;
}

/** The commands this person may use in a room, by bot. */
export function listRoomCommands(roomId: string) {
  return api<{ bots: BotCommands[] }>(`/rooms/${roomId}/commands`);
}

/** Use a command, press a button or send a form. What the bot answers comes over the gateway, as INTERACTION_RESPONSE. */
export function postInteraction(roomId: string, input: UseCommandInput | PressInput | SendFormInput) {
  return api<{ id: string }>(`/rooms/${roomId}/interactions`, { method: 'POST', json: input });
}

/** INTERACTION_RESPONSE: what became of a command this person used. */
export interface InteractionResponse {
  interaction_id: string;
  room_id: string;
  bot_id: string;
  /** `failed`: the bot could not be reached, or gave no answer that counts. */
  kind: 'deferred' | 'message' | 'update' | 'delete' | 'choices' | 'done' | 'form' | 'failed';
  ephemeral?: boolean;
  /** Only this person gets it; it is stored nowhere. */
  message?: Message;
  message_id?: string;
  choices?: CommandChoice[];
  /** The parts of the message an `update` leaves as they are. */
  keep?: ('plaintext' | 'embeds' | 'components')[];
  form?: BotForm;
}

/** Who may use a bot's commands, or one of them, and in which rooms. */
export interface CommandRule {
  enabled: boolean;
  /** Empty: whoever holds the command's default permissions. */
  role_ids: string[];
  /** '' is every room. */
  room_mode: '' | 'except' | 'only';
  room_ids: string[];
}

export interface CommandSettings extends CommandRule {
  /** By command id; a command that is absent has no rule of its own. */
  commands: Record<string, CommandRule>;
}

export function getCommandSettings(spaceId: string, botId: string) {
  return api<{ commands: BotCommand[]; settings: CommandSettings }>(`/spaces/${spaceId}/bots/${botId}/commands`);
}

export function putCommandSettings(spaceId: string, botId: string, settings: CommandSettings) {
  return api<void>(`/spaces/${spaceId}/bots/${botId}/commands`, { method: 'PUT', json: settings });
}

// ---- the bots of a space (Space settings → Bots) -------------------------------------------

/** What someone reported about a bot. It never says who. */
export interface BotReport {
  reason: ReportReason;
  details: string;
  created_at: string;
}

/** A bot in a space, for whoever manages it. */
export interface SpaceBot {
  bot_id: string;
  /** What it may do here. */
  granted: string;
  reports: BotReport[];
  approved_at?: string;
  approved_by?: RoomParticipant;
  /** What its developer asks for now. This, `new_asks` and `about` are absent when the
   * instance it lives on does not say. */
  asks?: string;
  /** What it has started asking for since it was last approved here. */
  new_asks?: string;
  about?: BotAbout;
}

export function listSpaceBots(spaceId: string) {
  return api<SpaceBot[]>(`/spaces/${spaceId}/bots`);
}

export function dismissBotReports(spaceId: string, botId: string) {
  return api<void>(`/spaces/${spaceId}/bots/${botId}/reports`, { method: 'DELETE' });
}
