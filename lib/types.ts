export const themes = { grove: "Grove", dusk: "Dusk", rose: "Rose", slate: "Slate" } as const;
export type Theme = keyof typeof themes;
export type MessageKind = "text" | "emoji-sticker" | "keyboard-sticker";

export interface Person {
  id: string;
  name: string;
  online: boolean;
  avatarUrl?: string | null;
}

export interface DirectoryPerson extends Person {
  contact: boolean;
}

export interface ProfileDetails {
  name: string;
  avatarUrl: string | null;
  googleAvatarUrl: string | null;
  hasCustomAvatar: boolean;
}

export interface Viewer extends Omit<Person, "name" | "avatarUrl">, ProfileDetails {
  email: string;
}

export interface Conversation {
  id: string;
  name: string;
  group: boolean;
  members: Person[];
  theme: Theme;
  preview: string;
  activity: string;
  unread: boolean;
}

export interface Reaction {
  emoji: string;
  count: number;
  mine: boolean;
}

export interface AttachedSticker {
  id: string;
  body: string | null;
  sender: string;
  mine: boolean;
  url?: string;
}

export interface Message {
  id: string;
  seq: string;
  createdAt: string;
  kind: MessageKind;
  stickerUrl?: string;
  body: string | null;
  unsent: boolean;
  sender: Person;
  replyTo: { id: string; seq: string; name: string; preview: string } | null;
  rootId: string | null;
  replyCount: number;
  reactions: Reaction[];
  stickers: AttachedSticker[];
  seenBy: Person[];
}

export interface Timeline {
  items: Message[];
  next: string | null;
  root: Message | null;
}

export interface RealtimeConfig {
  key: string;
  cluster: string;
}
