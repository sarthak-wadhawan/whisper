import { NextResponse } from "next/server";
import { currentViewer, register } from "@/lib/auth";
import { query } from "@/lib/db";
import * as chat from "@/lib/chat";
import { ApiError, jsonBody, ownOrigin, responseError } from "@/lib/http";
import { avatarFile, updateProfile } from "@/lib/profile";
import { authorizeRealtime, userChannel } from "@/lib/realtime";
import { isId, sequence } from "@/lib/validation";

type Context = { params: Promise<{ operation: string[] }> };
const ok = () => NextResponse.json({ ok: true });

async function handle(request: Request, context: Context) {
  const { operation } = await context.params;
  const [resource, id, action, message, extra] = operation;
  const method = request.method;
  const params = new URL(request.url).searchParams;
  const search = params.get("q")?.trim().slice(0, 60) || "";
  if (method !== "GET") ownOrigin(request);
  if (resource === "register" && !id && method === "POST") {
    await register(await jsonBody(request), request.headers);
    return ok();
  }

  const viewer = await currentViewer();
  if (!viewer) throw new ApiError(401, "Sign in to continue.");
  if (resource === "realtime" && !id && method === "POST") {
    const form = new URLSearchParams(await request.text());
    const socket = form.get("socket_id");
    if (!socket || !/^\d{1,20}\.\d{1,20}$/.test(socket) || form.get("channel_name") !== userChannel(viewer.id)) {
      throw new ApiError(403, "Channel not available.");
    }
    const authorization = authorizeRealtime(socket, viewer.id);
    if (!authorization) throw new ApiError(503, "Realtime is disabled.");
    return NextResponse.json(authorization);
  }
  if (resource === "inbox" && !id && method === "GET") {
    const offset = Number(params.get("offset") || 0);
    if (!Number.isSafeInteger(offset) || offset < 0) throw new ApiError(400, "Invalid page.");
    const selected = params.get("chat");
    if (selected !== null && !isId(selected)) throw new ApiError(400, "Invalid conversation.");
    return NextResponse.json(await chat.inbox(viewer.id, selected ? "" : search, offset, selected));
  }
  if (resource === "people" && !id && method === "GET") {
    const personSearch = params.get("q")?.trim().slice(0, 254) || "";
    return NextResponse.json(await chat.directory(viewer.id, personSearch));
  }
  if (resource === "contacts" && !id && method === "POST") {
    return NextResponse.json(await chat.addContact(viewer.id, (await jsonBody(request)).email));
  }
  if (resource === "profile" && !id && method === "POST") {
    return NextResponse.json(await updateProfile(viewer.id, await jsonBody(request)));
  }
  if (resource === "active" && !id && method === "POST") {
    await query(`UPDATE users SET last_active_at = now() WHERE id = $1
      AND (last_active_at IS NULL OR last_active_at < now() - interval '35 seconds')`, [viewer.id]);
    return ok();
  }
  if ((resource === "avatars" || resource === "stickers") && isId(id) && !action && method === "GET") {
    const data = resource === "avatars" ? await avatarFile(id) : await chat.stickerFile(viewer.id, id);
    return new Response(new Uint8Array(data), {
      headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  }
  if (resource !== "conversations") throw new ApiError(404, "Route not found.");
  if (!id && method === "POST") return NextResponse.json({ id: await chat.openConversation(viewer.id, await jsonBody(request)) });
  if (!isId(id) || extra) throw new ApiError(404, "Conversation not found.");
  if (!action && method === "DELETE") {
    await chat.deleteChat(viewer.id, id);
    return ok();
  }
  if (action === "messages" && !message) {
    if (method === "GET") {
      const before = params.get("before");
      const thread = params.get("thread");
      if ((before !== null && !sequence(before)) || (thread !== null && !isId(thread))) throw new ApiError(400, "Invalid message page.");
      return NextResponse.json(await chat.timeline(viewer.id, id, before, thread));
    }
    if (method === "POST") return NextResponse.json(await chat.send(viewer.id, id, await jsonBody(request)));
  }
  if (action === "read" && !message && method === "POST") {
    return NextResponse.json({ changed: await chat.markSeen(viewer.id, id, (await jsonBody(request)).seq) });
  }
  if (action === "theme" && !message && method === "POST") {
    await chat.setTheme(viewer.id, id, (await jsonBody(request)).theme);
    return ok();
  }
  if (isId(message) && method === "POST" && action === "reactions") {
    await chat.react(viewer.id, id, message, await jsonBody(request));
    return ok();
  }
  if (isId(message) && method === "DELETE" && action === "messages") {
    await chat.removeMessage(viewer.id, id, message);
    return ok();
  }
  throw new ApiError(404, "Route not found.");
}

async function route(request: Request, context: Context) {
  try {
    return await handle(request, context);
  } catch (error) {
    return responseError(error);
  }
}

export { route as GET, route as POST, route as DELETE };
