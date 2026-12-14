import type { PoolClient } from "pg";
import { PNG } from "pngjs";
import { query, transaction } from "./db";
import { ApiError } from "./http";
import { notify } from "./realtime";
import { avatarUrlSql } from "./profile";
import { themes, type Conversation, type DirectoryPerson, type Message, type Person, type Theme, type Timeline } from "./types";
import { isId, isSingleEmoji, normalizedEmail, sequence, validEmail, validMessage, validName } from "./validation";

const inboxSize = 40;
const historySize = 35;
const preview = (alias: string) => `CASE
  WHEN ${alias}.unsent_at IS NOT NULL THEN 'Message unsent'
  WHEN ${alias}.kind IN ('emoji-sticker', 'keyboard-sticker') THEN 'Sent a sticker'
  ELSE left(${alias}.body, 140) END`;

export async function inbox(user: string, search: string, offset: number, chatId: string | null = null) {
  const result = await query<Conversation>(`
    SELECT c.id, c.direct_key IS NULL AS "group", m.theme, c.last_activity AS activity,
      COALESCE(c.name, attendees.contact_name, 'Direct message') AS name,
      attendees.people AS members,
      CASE WHEN latest.sender_id = $1 AND latest.unsent_at IS NULL THEN 'You: ' ELSE '' END ||
        COALESCE(${preview("latest")}, 'Conversation started') AS preview,
      COALESCE(latest.seq > m.last_read_seq AND latest.sender_id <> $1 AND latest.unsent_at IS NULL, false) AS unread
    FROM members m
    JOIN conversations c ON c.id = m.conversation_id
    CROSS JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object(
        'id', u.id, 'name', u.name, 'avatarUrl', ${avatarUrlSql("u")},
        'online', COALESCE(u.last_active_at > now() - interval '100 seconds', false)
      ) ORDER BY u.name, u.id) AS people,
      max(u.name) FILTER (WHERE u.id <> $1) AS contact_name
      FROM members cm JOIN users u ON u.id = cm.user_id
      WHERE cm.conversation_id = c.id
    ) attendees
    LEFT JOIN LATERAL (
      SELECT seq, kind, body, sender_id, unsent_at
      FROM messages WHERE conversation_id = c.id AND sticker_target_id IS NULL ORDER BY seq DESC LIMIT 1
    ) latest ON true
    WHERE m.user_id = $1 AND ($5::uuid IS NULL OR c.id = $5)
      AND strpos(lower(COALESCE(c.name, attendees.contact_name, '')), lower($2)) > 0
    ORDER BY c.last_activity DESC, c.id DESC OFFSET $3 LIMIT $4
  `, [user, search, offset, inboxSize + 1, chatId]);
  return { items: result.rows.slice(0, inboxSize), next: result.rows.length > inboxSize ? offset + inboxSize : null };
}

export async function directory(user: string, search: string) {
  const result = await query<DirectoryPerson>(`
    SELECT u.id, u.name, COALESCE(u.last_active_at > now() - interval '100 seconds', false) AS online,
      ${avatarUrlSql("u")} AS "avatarUrl", c.contact_id IS NOT NULL AS contact
    FROM users u
    LEFT JOIN contacts c ON c.owner_id = $1 AND c.contact_id = u.id
    WHERE u.id <> $1 AND CASE WHEN strpos($2, '@') > 0 THEN u.email = lower($2)
      ELSE c.contact_id IS NOT NULL AND strpos(lower(u.name), lower($2)) > 0 END
    ORDER BY contact DESC, u.name, u.id LIMIT 60
  `, [user, search]);
  return result.rows;
}

export async function addContact(user: string, address: unknown): Promise<DirectoryPerson> {
  const email = normalizedEmail(address);
  if (!validEmail(email)) throw new ApiError(400, "Enter a valid email address.");

  return transaction(async db => {
    const result = await db.query<Person>(`
      SELECT id, name, COALESCE(last_active_at > now() - interval '100 seconds', false) AS online,
        ${avatarUrlSql("u")} AS "avatarUrl"
      FROM users u WHERE email = $1 AND id <> $2 FOR KEY SHARE
    `, [email, user]);
    const contact = result.rows[0];
    if (!contact) throw new ApiError(404, "No other Whisper account uses this email. Ask them to sign up, then try again.");

    await db.query(`
      INSERT INTO contacts (owner_id, contact_id) VALUES ($1, $2) ON CONFLICT DO NOTHING
    `, [user, contact.id]);
    return { ...contact, contact: true };
  });
}

export async function openConversation(user: string, body: Record<string, unknown>) {
  const group = Array.isArray(body.members);
  const otherUsers = group && Array.isArray(body.members) ? body.members : [body.userId];
  const name = group && typeof body.name === "string" ? body.name.trim() : null;
  const members = Array.from(new Set(otherUsers.filter(isId).map(value => value.toLowerCase())))
    .filter(value => value !== user);
  if ((!group && members.length !== 1) || (group && (members.length < 2 || members.length > 24 || !validName(name || "")))) {
    throw new ApiError(400, "A direct chat needs one person. A group needs a name and 2–24 other people.");
  }
  const userIds = [...members, user].sort();
  const directKey = group ? null : userIds.join(":");
  const result = await transaction(async db => {
    const found = await db.query("SELECT id FROM users WHERE id = ANY($1::uuid[])", [userIds]);
    if (found.rowCount !== userIds.length) throw new ApiError(404, "One or more people could not be found.");
    const created = await db.query<{ id: string }>(`
      INSERT INTO conversations (name, direct_key, created_by) VALUES ($1, $2, $3)
      ON CONFLICT (direct_key) DO NOTHING RETURNING id
    `, [name, directKey, user]);
    if (!created.rows.length) {
      const existing = await db.query<{ id: string }>("SELECT id FROM conversations WHERE direct_key = $1", [directKey]);
      if (existing.rows[0]) return { id: existing.rows[0].id, created: false };
      throw new ApiError(409, "The conversation changed. Try again.");
    }
    const id = created.rows[0].id;
    await db.query("INSERT INTO members (conversation_id, user_id) SELECT $1, unnest($2::uuid[])", [id, userIds]);
    return { id, created: true };
  });
  if (result.created) await notify(userIds, result.id);
  return result.id;
}

async function recipients(db: PoolClient, chat: string) {
  return (await db.query<{ user_id: string }>("SELECT user_id FROM members WHERE conversation_id = $1", [chat]))
    .rows.map(row => row.user_id);
}

async function lockConversation(db: PoolClient, user: string, chat: string) {
  const found = await db.query(`
    SELECT c.id FROM conversations c JOIN members m ON m.conversation_id = c.id
    WHERE c.id = $1 AND m.user_id = $2 FOR UPDATE OF c
  `, [chat, user]);
  if (!found.rowCount) throw new ApiError(404, "Conversation not found.");
}

const messageSelection = `
  SELECT x.id, x.seq, x.kind, x.body, x.created_at AS "createdAt", x.root_id AS "rootId",
    x.unsent_at IS NOT NULL AS unsent,
    jsonb_build_object('id', u.id, 'name', u.name, 'online', false, 'avatarUrl', ${avatarUrlSql("u")}) AS sender,
    CASE WHEN parent.id IS NOT NULL THEN jsonb_build_object(
      'id', parent.id, 'seq', parent.seq::text, 'name', parent_user.name, 'preview', ${preview("parent")}
    ) END AS "replyTo",
    CASE WHEN x.root_id IS NULL THEN
      (SELECT count(*)::int FROM messages r WHERE r.root_id = x.id AND r.unsent_at IS NULL)
      ELSE 0 END AS "replyCount",
    COALESCE((SELECT jsonb_agg(b ORDER BY b.emoji) FROM (
      SELECT r.emoji, count(*)::int AS count, bool_or(r.user_id = $2) AS mine
      FROM reactions r WHERE r.message_id = x.id GROUP BY r.emoji
    ) b), '[]'::jsonb) AS reactions,
    COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', s.id, 'body', s.body, 'sender', sender.name, 'mine', s.sender_id = $2
    ) ORDER BY s.seq)
    FROM messages s JOIN users sender ON sender.id = s.sender_id
    WHERE s.sticker_target_id = x.id AND s.unsent_at IS NULL AND x.unsent_at IS NULL), '[]'::jsonb) AS stickers,
    CASE WHEN x.sender_id = $2 AND x.unsent_at IS NULL THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', reader.id, 'name', reader.name, 'online', false) ORDER BY reader.name)
      FROM members member JOIN users reader ON reader.id = member.user_id
      WHERE member.conversation_id = x.conversation_id AND member.user_id <> x.sender_id
        AND member.last_read_seq >= x.seq
    ), '[]'::jsonb) ELSE '[]'::jsonb END AS "seenBy"
  FROM messages x JOIN users u ON u.id = x.sender_id
  LEFT JOIN messages parent ON parent.id = x.reply_to_id
  LEFT JOIN users parent_user ON parent_user.id = parent.sender_id
`;

export async function timeline(user: string, chat: string, before: string | null, thread: string | null): Promise<Timeline> {
  const access = await query("SELECT 1 FROM members WHERE conversation_id = $1 AND user_id = $2", [chat, user]);
  if (!access.rowCount) throw new ApiError(404, "Conversation not found.");
  const root = thread ? (await query<Message>(messageSelection + `
    WHERE x.conversation_id = $1 AND x.id = $3 AND x.root_id IS NULL AND x.sticker_target_id IS NULL
      AND EXISTS (SELECT 1 FROM members WHERE conversation_id = $1 AND user_id = $2)
  `, [chat, user, thread])).rows[0] : null;
  if (thread && !root) throw new ApiError(404, "Thread not found.");
  const result = await query<Message>(messageSelection + `
    WHERE x.conversation_id = $1 AND x.sticker_target_id IS NULL
      AND ($3::uuid IS NULL OR x.root_id = $3)
      AND ($4::bigint IS NULL OR x.seq < $4)
      AND EXISTS (SELECT 1 FROM members WHERE conversation_id = $1 AND user_id = $2)
    ORDER BY x.seq DESC LIMIT $5
  `, [chat, user, thread, before, historySize + 1]);
  const items = result.rows.slice(0, historySize).reverse();
  return { items, root: root || null, next: result.rows.length > historySize ? items[0].seq : null };
}

function parseSticker(encoded: unknown) {
  if (typeof encoded !== "string" || encoded.length > 87400 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new ApiError(400, "This keyboard sticker is too large.");
  }
  const image = Buffer.from(encoded, "base64");
  if (image.length > 65536 || image.length < 33 || image.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
      image.toString("ascii", 12, 16) !== "IHDR" || image.readUInt32BE(16) > 192 || image.readUInt32BE(20) > 192) {
    throw new ApiError(400, "Only small keyboard stickers are supported.");
  }
  try {
    const decoded = PNG.sync.read(image);
    const hasTransparency = decoded.data.some((alpha, i) => i % 4 === 3 && alpha < 128);
    const hasContent = decoded.data.some((alpha, i) => i % 4 === 3 && alpha > 128);
    if (hasTransparency && hasContent) {
      const clean = PNG.sync.write(decoded);
      if (clean.length <= 65536) return clean;
    }
  } catch {
    throw new ApiError(400, "This keyboard sticker could not be read.");
  }
  throw new ApiError(400, "Paste a small sticker with a transparent background.");
}

export async function send(user: string, chat: string, body: Record<string, unknown>) {
  const { clientId, replyTo, stickerTarget } = body;
  const kind = body.kind ?? "text";
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!isId(clientId) || (replyTo != null && !isId(replyTo))) throw new ApiError(400, "Invalid message.");
  if (kind !== "text" && kind !== "emoji-sticker" && kind !== "keyboard-sticker") throw new ApiError(400, "Invalid message type.");
  if (stickerTarget != null && (!isId(stickerTarget) || replyTo != null || kind === "text")) {
    throw new ApiError(400, "Choose a message to attach this sticker to.");
  }
  if (kind === "text" && !validMessage(text)) throw new ApiError(400, "Enter a plain-text message of up to 2,000 characters.");
  if (kind === "emoji-sticker" && !isSingleEmoji(text)) throw new ApiError(400, "Enter one emoji from your keyboard.");
  const saved = await transaction(async db => {
    await lockConversation(db, user, chat);
    const repeated = await db.query<{ id: string; conversation_id: string; root_id: string | null }>(
      "SELECT id, conversation_id, root_id FROM messages WHERE sender_id = $1 AND client_id = $2", [user, clientId],
    );
    if (repeated.rows[0]) {
      if (repeated.rows[0].conversation_id !== chat) throw new ApiError(409, "Message ID was already used.");
      return { id: repeated.rows[0].id, rootId: repeated.rows[0].root_id, users: [] as string[] };
    }
    let rootId = null;
    if (replyTo) {
      const parent = await db.query<{ id: string; root_id: string | null }>(
        "SELECT id, root_id FROM messages WHERE conversation_id = $1 AND id = $2 AND sticker_target_id IS NULL", [chat, replyTo],
      );
      if (!parent.rows[0]) throw new ApiError(404, "The original message is unavailable.");
      rootId = parent.rows[0].root_id || parent.rows[0].id;
    }
    if (stickerTarget) {
      const target = await db.query(`
        SELECT 1 FROM messages WHERE conversation_id = $1 AND id = $2 AND unsent_at IS NULL AND sticker_target_id IS NULL
      `, [chat, stickerTarget]);
      if (!target.rowCount) throw new ApiError(404, "The message is unavailable.");
      const limit = await db.query(`
        SELECT 1 FROM messages WHERE sticker_target_id = $1 AND unsent_at IS NULL ORDER BY seq OFFSET 11 LIMIT 1
      `, [stickerTarget]);
      if (limit.rowCount) throw new ApiError(400, "This message already has 12 stickers.");
    }
    const sticker = kind === "keyboard-sticker" ? parseSticker(body.sticker) : null;
    const created = await db.query<{ id: string }>(`
      INSERT INTO messages (conversation_id, sender_id, client_id, kind, body, sticker_png, reply_to_id, root_id, sticker_target_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id
    `, [chat, user, clientId, kind, sticker ? null : text, sticker, replyTo || null, rootId, stickerTarget || null]);
    if (!stickerTarget) await db.query("UPDATE conversations SET last_activity = clock_timestamp() WHERE id = $1", [chat]);
    return { id: created.rows[0].id, rootId, users: await recipients(db, chat) };
  });
  if (saved.users.length) await notify(saved.users, chat);
  return { id: saved.id, rootId: saved.rootId };
}

export async function removeMessage(user: string, chat: string, message: string) {
  const users = await transaction(async db => {
    await lockConversation(db, user, chat);
    const changed = await db.query(`
      UPDATE messages SET body = NULL, sticker_png = NULL, unsent_at = now()
      WHERE id = $1 AND conversation_id = $2 AND sender_id = $3 AND unsent_at IS NULL
    `, [message, chat, user]);
    if (!changed.rowCount) {
      const already = await db.query(
        "SELECT 1 FROM messages WHERE id = $1 AND conversation_id = $2 AND sender_id = $3 AND unsent_at IS NOT NULL",
        [message, chat, user],
      );
      if (already.rowCount) return [];
      throw new ApiError(404, "Only the sender can unsend this message.");
    }
    await db.query("DELETE FROM reactions WHERE message_id = $1", [message]);
    await db.query("DELETE FROM messages WHERE sticker_target_id = $1", [message]);
    return recipients(db, chat);
  });
  if (users.length) await notify(users, chat);
}

export async function react(user: string, chat: string, message: string, body: Record<string, unknown>) {
  const { emoji, active } = body;
  if (typeof emoji !== "string" || !isSingleEmoji(emoji) || typeof active !== "boolean") {
    throw new ApiError(400, "Choose one emoji.");
  }
  const users = await transaction(async db => {
    await lockConversation(db, user, chat);
    const target = await db.query(
      "SELECT 1 FROM messages WHERE id = $1 AND conversation_id = $2 AND unsent_at IS NULL AND sticker_target_id IS NULL",
      [message, chat],
    );
    if (!target.rowCount) throw new ApiError(404, "Message not found.");
    const replaced = active && (await db.query(
      "DELETE FROM reactions WHERE message_id = $1 AND user_id = $2 AND emoji <> $3", [message, user, emoji],
    )).rowCount;
    const changed = active
      ? await db.query("INSERT INTO reactions (message_id, user_id, emoji) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [message, user, emoji])
      : await db.query("DELETE FROM reactions WHERE message_id = $1 AND user_id = $2 AND emoji = $3", [message, user, emoji]);
    return replaced || changed.rowCount ? recipients(db, chat) : [];
  });
  if (users.length) await notify(users, chat);
}

export async function markSeen(user: string, chat: string, value: unknown) {
  if (!sequence(value)) throw new ApiError(400, "Invalid read receipt.");
  const changed = await query(`
    UPDATE members SET last_read_seq = $3 WHERE conversation_id = $1 AND user_id = $2 AND last_read_seq < $3
      AND EXISTS (SELECT 1 FROM messages WHERE conversation_id = $1 AND seq = $3)
  `, [chat, user, value]);
  if (changed.rowCount) {
    const result = await query<{ user_id: string }>("SELECT user_id FROM members WHERE conversation_id = $1 AND user_id <> $2", [chat, user]);
    await notify(result.rows.map(row => row.user_id), chat);
  }
  return Boolean(changed.rowCount);
}

export async function deleteChat(user: string, chat: string) {
  const users = await transaction(async db => {
    await lockConversation(db, user, chat);
    const targets = await recipients(db, chat);
    await db.query("DELETE FROM conversations WHERE id = $1", [chat]);
    return targets;
  });
  await notify(users, chat);
}

export async function setTheme(user: string, chat: string, value: unknown) {
  if (typeof value !== "string" || !Object.hasOwn(themes, value)) throw new ApiError(400, "Invalid theme.");
  const result = await query(
    "UPDATE members SET theme = $3 WHERE conversation_id = $1 AND user_id = $2",
    [chat, user, value as Theme],
  );
  if (!result.rowCount) throw new ApiError(404, "Conversation not found.");
  await notify([user], chat);
}

export async function stickerFile(user: string, message: string) {
  const result = await query<{ sticker_png: Buffer }>(`
    SELECT x.sticker_png FROM messages x JOIN members m ON m.conversation_id = x.conversation_id
    WHERE m.user_id = $1 AND x.id = $2 AND x.kind = 'keyboard-sticker' AND x.unsent_at IS NULL
  `, [user, message]);
  if (!result.rows[0]) throw new ApiError(404, "Sticker not found.");
  return result.rows[0].sticker_png;
}
