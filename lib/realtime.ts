import Pusher from "pusher";
import type { RealtimeConfig } from "./types";

export const userChannel = (id: string) => "private-user-" + id;

export function realtimeConfig(): RealtimeConfig | null {
  const { PUSHER_ENABLED, PUSHER_APP_ID, PUSHER_KEY, PUSHER_SECRET, PUSHER_CLUSTER } = process.env;
  if (PUSHER_ENABLED !== "true" || !PUSHER_APP_ID || !PUSHER_KEY || !PUSHER_SECRET || !PUSHER_CLUSTER) return null;
  return { key: PUSHER_KEY, cluster: PUSHER_CLUSTER };
}

function client() {
  const config = realtimeConfig();
  return config && new Pusher({
    ...config,
    appId: process.env.PUSHER_APP_ID!,
    secret: process.env.PUSHER_SECRET!,
    useTLS: true,
    timeout: 2500,
  });
}

export function authorizeRealtime(socket: string, id: string) {
  return client()?.authorizeChannel(socket, userChannel(id));
}

export async function notify(users: string[], conversationId: string) {
  const pusher = client();
  if (!pusher) return;
  try {
    await pusher.trigger([...new Set(users)].map(userChannel), "conversation-change", { id: conversationId });
  } catch {
    console.warn("Whisper realtime notification failed. The saved change is available on refresh.");
  }
}
