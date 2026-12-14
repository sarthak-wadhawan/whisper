import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { PNG } from "pngjs";

const base = new URL(process.env.NEXTAUTH_URL || "http://localhost:3000");
if (!["localhost", "127.0.0.1", "[::1]"].includes(base.hostname) || !process.env.DATABASE_URL) {
  throw new Error("Use a running local Whisper instance and set DATABASE_URL.");
}
const initials = randomBytes(6).toString("hex");
const password = randomBytes(24).toString("base64url");
const emails = ["a", "b", "c"].map(letter => `smoke-${initials}-${letter}@example.test`);
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });

function browser() {
  const cookies = new Map();
  return async function request(path, { method = "GET", data, form, status = 200 } = {}) {
    const response = await fetch(new URL(path, base), {
      method, redirect: "manual",
      headers: {
        origin: base.origin,
        cookie: [...cookies.entries()].map(([key, value]) => key + "=" + value).join("; "),
        ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : data !== undefined
          ? { "Content-Type": "application/json" } : {}),
      },
      body: form ? new URLSearchParams(form) : data !== undefined ? JSON.stringify(data) : undefined,
    });
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(";")[0];
      const equals = pair.indexOf("=");
      cookies.set(pair.slice(0, equals), pair.slice(equals + 1));
    }
    const payload = response.headers.get("content-type")?.includes("json") ? await response.json() : await response.arrayBuffer();
    assert.equal(response.status, status, `${method} ${path}: ${payload.error || response.statusText}`);
    return payload;
  };
}

async function login(index) {
  const request = browser();
  const email = emails[index];
  await request("/api/register", { method: "POST", data: { name: `Smoke User ${index + 1}`, email, password } });
  const { csrfToken } = await request("/api/auth/csrf");
  const auth = await request("/api/auth/callback/credentials", { method: "POST", form: {
    email, password, csrfToken, json: "true", callbackUrl: new URL("/conversations", base).href,
  } });
  assert.equal(new URL(auth.url).pathname, "/conversations");
  const session = await request("/api/auth/session");
  assert.equal(session.user.email, email);
  assert.ok(session.user.id);
  await request("/api/active", { method: "POST", data: {} });
  return { id: session.user.id, request };
}

function png(transparent) {
  const image = new PNG({ width: 4, height: 4 });
  image.data.fill(255);
  if (transparent) image.data[3] = 0;
  return PNG.sync.write(image).toString("base64");
}

try {
  await browser()("/api/inbox", { status: 401 });
  const [a, b, c] = await Promise.all([login(0), login(1), login(2)]);
  const contactRequest = email => ({ method: "POST", data: { email } });
  await browser()("/api/people", { status: 401 });
  assert.deepEqual(await a.request("/api/people"), []);
  assert.deepEqual(await a.request("/api/people?q=Smoke"), []);
  await browser()("/api/contacts", { ...contactRequest(emails[1]), status: 401 });
  await a.request("/api/contacts", { ...contactRequest("invalid address"), status: 400 });
  await a.request("/api/contacts", { ...contactRequest(emails[0]), status: 404 });
  await a.request("/api/contacts", { ...contactRequest(`missing-${initials}@example.test`), status: 404 });
  const added = await a.request("/api/contacts", contactRequest(` ${emails[1].toUpperCase()} `));
  assert.equal(added.id, b.id);
  assert.equal(added.contact, true);
  assert.equal(Object.hasOwn(added, "email"), false);
  assert.equal((await a.request("/api/contacts", contactRequest(emails[1]))).id, b.id);
  const saved = await a.request(`/api/people?q=${encodeURIComponent(emails[1].toUpperCase())}`);
  assert.deepEqual(saved.map(person => [person.id, person.contact]), [[b.id, true]]);
  assert.deepEqual(await a.request(`/api/people?q=${encodeURIComponent(emails[1].split("@")[0] + "@")}`), []);
  assert.deepEqual((await a.request("/api/people")).map(person => person.id), [b.id]);
  assert.deepEqual((await a.request("/api/people?q=Smoke")).map(person => person.id), [b.id]);
  assert.deepEqual(await a.request("/api/people?q=Smoke%20User%203"), []);
  assert.deepEqual(await b.request("/api/people"), []);
  assert.deepEqual(await c.request("/api/people"), []);
  const other = await c.request(`/api/people?q=${encodeURIComponent(emails[1])}`);
  assert.deepEqual(other.map(person => [person.id, person.contact]), [[b.id, false]]);
  const create = (from, to) => from.request("/api/conversations", { method: "POST", data: { userId: to.id } });
  const [first, second] = await Promise.all([create(a, b), create(b, a)]);
  assert.equal(first.id, second.id);
  const url = `/api/conversations/${first.id}`;
  const token = randomUUID();
  const text = { clientId: token, text: "Coffee at ten?" };
  const original = await a.request(`${url}/messages`, { method: "POST", data: text });
  assert.equal((await a.request(`${url}/messages`, { method: "POST", data: text })).id, original.id);
  const inbox = await b.request("/api/inbox");
  assert.equal(inbox.items.find(chat => chat.id === first.id).unread, true);
  const incoming = await b.request(`${url}/messages`);
  assert.equal(incoming.items[0].body, text.text);
  await c.request(`${url}/messages`, { status: 404 });
  await b.request(`${url}/messages/${original.id}`, { method: "DELETE", status: 404 });
  await b.request(`${url}/read`, { method: "POST", data: { seq: incoming.items[0].seq } });
  assert.equal((await a.request(`${url}/messages`)).items[0].seenBy[0].id, b.id);

  const reply = await b.request(`${url}/messages`, { method: "POST", data: { clientId: randomUUID(), text: "I’ll be there.", replyTo: original.id } });
  const nested = await a.request(`${url}/messages`, { method: "POST", data: { clientId: randomUUID(), text: "See you!", replyTo: reply.id } });
  assert.equal(nested.rootId, original.id);
  const inline = (await b.request(`${url}/messages`)).items;
  assert.deepEqual(inline.map(message => message.id), [original.id, reply.id, nested.id]);
  assert.equal(inline[1].replyTo.seq, inline[0].seq);
  await a.request(`${url}/reactions/${reply.id}`, { method: "POST", data: { emoji: "👍🏽", active: true } });
  const thread = await b.request(`${url}/messages?thread=${original.id}`);
  assert.equal(thread.root.replyCount, 2);
  assert.equal(thread.items[0].replyTo.preview, text.text);
  assert.equal(thread.items[1].replyTo.id, reply.id);
  assert.equal(thread.items[0].reactions[0].count, 1);
  await a.request(`${url}/reactions/${reply.id}`, { method: "POST", data: { emoji: "❤️", active: true } });
  assert.deepEqual((await b.request(`${url}/messages`)).items[1].reactions, [{ emoji: "❤️", count: 1, mine: false }]);
  await a.request(`${url}/reactions/${reply.id}`, { method: "POST", data: { emoji: "❤️", active: false } });

  const attachment = await b.request(`${url}/messages`, { method: "POST", data: {
    clientId: randomUUID(), kind: "keyboard-sticker", sticker: png(true), stickerTarget: original.id,
  } });
  const withSticker = (await a.request(`${url}/messages`)).items;
  assert.deepEqual(withSticker.map(message => message.id), [original.id, reply.id, nested.id]);
  assert.deepEqual(withSticker[0].stickers.map(item => [item.id, item.mine]), [[attachment.id, false]]);
  assert.ok((await a.request(`/api/stickers/${attachment.id}`)).byteLength > 0);
  await c.request(`/api/stickers/${attachment.id}`, { status: 404 });
  await a.request(`${url}/messages/${attachment.id}`, { method: "DELETE", status: 404 });
  await a.request(`${url}/messages/${original.id}`, { method: "DELETE" });
  await b.request(`/api/stickers/${attachment.id}`, { status: 404 });
  const after = await b.request(`${url}/messages?thread=${original.id}`);
  assert.equal(after.root.unsent, true);
  assert.equal(after.root.body, null);
  assert.equal(after.items[0].replyTo.preview, "Message unsent");
  assert.deepEqual(after.items[0].reactions, []);

  await a.request(`${url}/messages`, { method: "POST", data: { clientId: randomUUID(), kind: "emoji-sticker", text: "👩🏽‍💻" } });
  const sticker = await a.request(`${url}/messages`, { method: "POST", data: {
    clientId: randomUUID(), kind: "keyboard-sticker", sticker: png(true),
  } });
  assert.ok((await b.request(`/api/stickers/${sticker.id}`)).byteLength > 0);
  await c.request(`/api/stickers/${sticker.id}`, { status: 404 });
  await a.request(`${url}/messages`, { method: "POST", data: {
    clientId: randomUUID(), kind: "keyboard-sticker", sticker: png(false),
  }, status: 400 });
  await a.request(`${url}/messages/${sticker.id}`, { method: "DELETE" });
  await b.request(`/api/stickers/${sticker.id}`, { status: 404 });

  const group = await a.request("/api/conversations", { method: "POST", data: { name: "Smoke group", members: [b.id, c.id] } });
  await a.request(`/api/conversations/${group.id}/theme`, { method: "POST", data: { theme: "dusk" } });
  assert.equal((await a.request(`/api/inbox?chat=${group.id}`)).items[0].theme, "dusk");
  assert.equal((await b.request(`/api/inbox?chat=${group.id}`)).items[0].theme, "grove");
  await c.request("/api/profile", {
    method: "POST", data: { name: "Smoke Updated", avatarPng: "invalid" }, status: 400,
  });
  const profile = await c.request("/api/profile", { method: "POST", data: { name: "Smoke Updated", avatarPng: png(false) } });
  assert.equal(profile.hasCustomAvatar, true);
  assert.ok(profile.avatarUrl.startsWith(`/api/avatars/${c.id}?v=`));
  assert.deepEqual(await a.request("/api/people?q=Smoke%20Updated"), []);
  const foundProfile = (await a.request(`/api/people?q=${encodeURIComponent(emails[2])}`))[0];
  assert.equal(foundProfile.id, c.id);
  assert.equal(foundProfile.avatarUrl, profile.avatarUrl);
  assert.ok((await a.request(profile.avatarUrl)).byteLength > 0);
  await browser()(profile.avatarUrl, { status: 401 });
  const renamed = await c.request("/api/profile", { method: "POST", data: { name: "Smoke Updated Again" } });
  assert.equal(renamed.avatarUrl, profile.avatarUrl);
  const removed = await c.request("/api/profile", { method: "POST", data: { name: "Smoke Updated Again", avatarPng: null } });
  assert.equal(removed.avatarUrl, null);
  await a.request(profile.avatarUrl, { status: 404 });
  await a.request(`/api/conversations/${group.id}`, { method: "DELETE" });
  await b.request(`/api/conversations/${group.id}/messages`, { status: 404 });

  for (let index = 0; index < 37; index++) {
    await b.request(`${url}/messages`, { method: "POST", data: { clientId: randomUUID(), text: `Page check ${index}` } });
  }
  const latest = await a.request(`${url}/messages`);
  assert.equal(latest.items.length, 35);
  assert.ok(latest.next);
  const older = await a.request(`${url}/messages?before=${latest.next}`);
  assert.ok(older.items.some(message => message.id === original.id));
  console.log("Passed: credentials, contacts, membership, direct and group chat, deduplication, replies, reactions, unsend, stickers, receipts, themes, search, profile photos, deletion, pagination.");
} finally {
  await pool.query("DELETE FROM users WHERE email = ANY($1::text[])", [emails]);
  await pool.end();
}
