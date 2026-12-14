import { redirect } from "next/navigation";
import { isId } from "@/lib/validation";

export default async function Conversation({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(isId(id) ? "/conversations?chat=" + id : "/conversations");
}
