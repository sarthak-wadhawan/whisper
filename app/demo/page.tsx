import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { ChatShell } from "@/components/chat-shell";
import { authOptions } from "@/lib/auth";
import { demoViewer } from "@/lib/demo-account";
import { isId } from "@/lib/validation";

export default async function Demo({ searchParams }: { searchParams: Promise<{ chat?: string; view?: string }> }) {
  const session = await getServerSession(authOptions);
  if (session?.user?.id !== demoViewer.id) redirect("/");
  const { chat, view } = await searchParams;
  return <ChatShell demo viewer={demoViewer} realtime={null} initialChat={isId(chat) ? chat : null}
    initialPeople={view === "people"} />;
}
