import { redirect } from "next/navigation";
import { currentViewer } from "@/lib/auth";
import { realtimeConfig } from "@/lib/realtime";
import { isId } from "@/lib/validation";
import { ChatShell } from "@/components/chat-shell";

export default async function Messages({ searchParams }: { searchParams: Promise<{ chat?: string; view?: string }> }) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/");
  const { chat, view } = await searchParams;
  return <ChatShell viewer={viewer} realtime={realtimeConfig()}
    initialChat={isId(chat) ? chat : null} initialPeople={view === "people"} />;
}
