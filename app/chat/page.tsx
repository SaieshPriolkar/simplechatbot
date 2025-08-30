import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import ChatShell from "@/components/ChatShell";


export default async function ChatPage() {
const supabase = await createClient();
const { data: { user } } = await supabase.auth.getUser();
if (!user) redirect("/login");
return <ChatShell userId={user.id} />;
}