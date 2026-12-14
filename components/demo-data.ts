import { demoViewer } from "@/lib/demo-account";
import { themes, type Conversation, type DirectoryPerson, type Message, type Theme, type Timeline } from "@/lib/types";
import { isSingleEmoji, normalizedEmail, validMessage, validName } from "@/lib/validation";
import type { RequestData } from "./data";
import { messageLabel, type Outgoing } from "./messages";

const alex = { id: "10000000-0000-4000-8000-000000000001", name: "Alex Rivera", online: true, email: "alex@whisper.example" };
const jordan = { id: "10000000-0000-4000-8000-000000000002", name: "Jordan Lee", online: false, email: "jordan@whisper.example" };
const sam = { id: "10000000-0000-4000-8000-000000000003", name: "Sam Patel", online: false, email: "sam@whisper.example" };
const samplePeople = [alex, jordan, sam];
const ok = { ok: true };

type DemoChat = Omit<Conversation, "members" | "preview" | "activity" | "unread"> & {
  memberIds: string[]; messages: Message[]; readThrough: number; createdAt: string;
};

function pngUrl(value: string) {
  if (value.length > 87000 || !/^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new Error("Choose a valid PNG.");
  }
  return "data:image/png;base64," + value;
}

export function createDemoRequest(): RequestData {
  let me = { ...demoViewer };
  let seq = 0;
  const contacts = new Set([alex.id, jordan.id]);
  const people = new Map(samplePeople.map(person => [person.id, person]));
  const chats = new Map<string, DemoChat>();

  function compose(sender: Message["sender"], body: string | null, id: string, createdAt: string): Message {
    return {
      id, seq: String(++seq), kind: "text", body, createdAt, sender, unsent: false, replyTo: null,
      rootId: null, replyCount: 0, reactions: [], stickers: [], seenBy: [],
    };
  }

  function createChat(id: string, name: string, memberIds: string[]) {
    const chat: DemoChat = {
      id, name, memberIds, group: memberIds.length > 1, theme: "grove", readThrough: 0,
      createdAt: new Date().toISOString(), messages: [],
    };
    chats.set(id, chat);
    return chat;
  }

  const firstChat = createChat("20000000-0000-4000-8000-000000000001", alex.name, [alex.id]);
  firstChat.messages.push(
    compose(alex, "Hey! Are we still meeting for coffee Saturday?", "30000000-0000-4000-8000-000000000001",
      new Date(Date.now() - 120000).toISOString()),
    compose(me, "Yes! How about 10?", "30000000-0000-4000-8000-000000000002",
      new Date(Date.now() - 60000).toISOString()),
  );
  firstChat.messages[1].seenBy = [alex];
  const group = createChat("20000000-0000-4000-8000-000000000002", "Weekend plans", [alex.id, jordan.id]);
  group.messages.push(compose(jordan, "I’ll bring snacks for the hike.", "30000000-0000-4000-8000-000000000003",
    new Date(Date.now() - 3600000).toISOString()));

  function describe(chat: DemoChat): Conversation {
    const last = chat.messages.at(-1);
    return {
      id: chat.id, name: chat.name, group: chat.group, theme: chat.theme,
      members: [me, ...samplePeople.filter(person => chat.memberIds.includes(person.id))],
      activity: last?.createdAt || chat.createdAt,
      preview: last ? messageLabel(last) : "",
      unread: Boolean(last && last.sender.id !== me.id && Number(last.seq) > chat.readThrough),
    };
  }

  function describeMessage(chat: DemoChat, message: Message): Message {
    const parent = chat.messages.find(candidate => candidate.id === message.replyTo?.id);
    return {
      ...message, sender: message.sender.id === me.id ? me : message.sender,
      replyCount: chat.messages.filter(candidate => candidate.rootId === message.id && !candidate.unsent).length,
      replyTo: parent ? {
        id: parent.id, seq: parent.seq, name: parent.sender.id === me.id ? me.name : parent.sender.name, preview: messageLabel(parent),
      } : null,
      stickers: message.stickers.map(sticker => sticker.mine ? { ...sticker, sender: me.name } : sticker),
    };
  }

  function handle(path: string, method: string, body: unknown): unknown {
    const { pathname, searchParams: params } = new URL(path, "https://whisper.example");
    const [, , resource, id, action, messageId] = pathname.split("/");
    const search = params.get("q")?.trim().toLowerCase() || "";
    if (resource === "inbox" && method === "GET") {
      const selected = params.get("chat");
      const items = Array.from(chats.values(), describe).filter(chat => selected
        ? chat.id === selected : chat.name.toLowerCase().includes(search));
      return { items: items.sort((a, b) => b.activity.localeCompare(a.activity)), next: null };
    }
    if (resource === "people" && method === "GET") {
      return samplePeople.filter(person => search.includes("@")
        ? person.email === search : contacts.has(person.id) && person.name.toLowerCase().includes(search))
        .map(person => ({ ...person, contact: contacts.has(person.id) }) satisfies DirectoryPerson);
    }
    if (resource === "contacts" && method === "POST") {
      const email = normalizedEmail((body as { email?: unknown }).email);
      const person = samplePeople.find(candidate => candidate.email === email);
      if (!person) throw new Error("Try adding Sam at sam@whisper.example.");
      contacts.add(person.id);
      return { ...person, contact: true } satisfies DirectoryPerson;
    }
    if (resource === "profile" && method === "POST") {
      const { name, avatarPng } = body as { name: string; avatarPng?: string | null };
      if (!validName(name)) throw new Error("Enter a name of up to 60 characters.");
      const avatarUrl = avatarPng === undefined ? me.avatarUrl : avatarPng === null ? null : pngUrl(avatarPng);
      me = { ...me, name, avatarUrl, hasCustomAvatar: Boolean(avatarUrl) };
      return { name, avatarUrl, hasCustomAvatar: me.hasCustomAvatar, googleAvatarUrl: null };
    }
    if (resource !== "conversations") throw new Error("This action is unavailable in the demo.");
    if (!id && method === "POST") {
      const group = "members" in (body as object);
      const { name, members, userId } = body as { name: string; members: string[]; userId: string };
      const memberIds = group ? Array.from(new Set(members)) : [userId];
      if (memberIds.some(member => !people.has(member)) || (group && (memberIds.length < 2 || !validName(name.trim())))) {
        throw new Error("Choose sample contacts and enter a group name.");
      }
      const existing = !group && Array.from(chats.values()).find(chat => !chat.group && chat.memberIds[0] === userId);
      return { id: existing ? existing.id : createChat(crypto.randomUUID(), group ? name.trim() : people.get(userId)!.name, memberIds).id };
    }
    const chat = chats.get(id);
    if (!chat) throw new Error("Conversation not found.");
    if (!action && method === "DELETE") { chats.delete(chat.id); return ok; }
    if (action === "read" && method === "POST") {
      const next = Number((body as { seq: string }).seq);
      const changed = next > chat.readThrough;
      if (changed) chat.readThrough = next;
      return { changed };
    }
    if (action === "theme" && method === "POST") {
      const { theme } = body as { theme: Theme };
      if (!Object.hasOwn(themes, theme)) throw new Error("Choose a chat theme.");
      chat.theme = theme;
      return ok;
    }
    if (action === "messages" && method === "GET") {
      const thread = params.get("thread");
      const root = thread ? chat.messages.find(message => message.id === thread && !message.rootId) : null;
      if (thread && !root) throw new Error("Thread not found.");
      const before = params.get("before");
      const history = chat.messages.filter(message => (!thread || message.rootId === thread) && (!before || Number(message.seq) < Number(before)));
      const items = history.slice(-35).map(message => describeMessage(chat, message));
      return { items, next: history.length > 35 ? items[0].seq : null, root: root ? describeMessage(chat, root) : null } satisfies Timeline;
    }
    if (action === "messages" && method === "POST") {
      const { clientId, kind, text: input, replyTo, sticker, stickerTarget } = body as Outgoing;
      const text = input.trim();
      if (kind === "text" && !validMessage(text)) throw new Error("Enter a plain-text message of up to 2,000 characters.");
      if (kind === "emoji-sticker" && !isSingleEmoji(text)) throw new Error("Enter one emoji from your keyboard.");
      const stickerUrl = kind === "keyboard-sticker" ? pngUrl(sticker || "") : undefined;
      if (stickerTarget) {
        const target = chat.messages.find(message => message.id === stickerTarget && !message.unsent);
        if (!target || kind === "text") throw new Error("The message is unavailable.");
        if (target.stickers.some(item => item.id === clientId)) return { id: clientId, rootId: null };
        if (target.stickers.length >= 12) throw new Error("This message already has 12 stickers.");
        target.stickers.push({ id: clientId, body: stickerUrl ? null : text, url: stickerUrl, sender: me.name, mine: true });
        return { id: clientId, rootId: null };
      }
      const parent = chat.messages.find(message => message.id === replyTo);
      if (replyTo && !parent) throw new Error("The original message is unavailable.");
      const existing = chat.messages.find(message => message.id === clientId);
      if (existing) return { id: existing.id, rootId: existing.rootId };
      const message = compose(me, stickerUrl ? null : text, clientId, new Date().toISOString());
      message.kind = kind;
      message.stickerUrl = stickerUrl;
      if (parent) {
        message.replyTo = { id: parent.id, seq: parent.seq, name: parent.sender.name, preview: messageLabel(parent) };
        message.rootId = parent.rootId || parent.id;
      }
      chat.messages.push(message);
      return { id: message.id, rootId: message.rootId };
    }
    if (action === "messages" && method === "DELETE") {
      const parent = chat.messages.find(candidate => candidate.stickers.some(sticker => sticker.id === messageId && sticker.mine));
      if (parent) {
        parent.stickers = parent.stickers.filter(sticker => sticker.id !== messageId);
        return ok;
      }
    }
    const message = chat.messages.find(candidate => candidate.id === messageId);
    if (!message || message.unsent) throw new Error("Message not found.");
    if (action === "messages" && method === "DELETE" && message.sender.id === me.id) {
      Object.assign(message, { unsent: true, body: null, stickerUrl: undefined, reactions: [], stickers: [] });
      return ok;
    }
    if (action === "reactions" && method === "POST") {
      const { emoji, active } = body as { emoji: string; active: boolean };
      if (!isSingleEmoji(emoji)) throw new Error("Choose one emoji.");
      message.reactions = active ? [{ emoji, count: 1, mine: true }]
        : message.reactions.filter(reaction => reaction.emoji !== emoji);
      return ok;
    }
    throw new Error("This action is unavailable in the demo.");
  }

  return async <T>(path: string, method = "GET", body?: unknown) => structuredClone(handle(path, method, body)) as T;
}
