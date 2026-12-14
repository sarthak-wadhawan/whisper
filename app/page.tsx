import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { AuthForm } from "@/components/auth-form";
import { authOptions, oauthEnabled } from "@/lib/auth";
import { demoViewer } from "@/lib/demo-account";

export default async function Home({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await getServerSession(authOptions);
  if (session?.user?.id) redirect(session.user.id === demoViewer.id ? "/demo" : "/conversations");
  const { error } = await searchParams;
  return <AuthForm enabled={oauthEnabled} initialError={error} />;
}
