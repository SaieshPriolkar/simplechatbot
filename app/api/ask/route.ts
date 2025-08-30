import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { GoogleGenerativeAI } from "@google/generative-ai";

export async function POST(req: Request) {
  try {
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_SERVICE_KEY!
    );

    const { user_id, content, session_id } = await req.json();
    if (!user_id || !content) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    // ✅ Create new session if missing
    let activeSessionId = session_id;
    if (!activeSessionId) {
      const { data: newSession, error: sessionError } = await supabase
        .from("sessions")
        .insert([{ user_id, title: content.slice(0, 30) || "New Chat" }])
        .select()
        .single();

      if (sessionError) {
        console.error("Session create error:", sessionError);
        return NextResponse.json({ error: sessionError.message }, { status: 500 });
      }
      activeSessionId = newSession.id;
    }

    // ✅ Fetch history
    const { data: history } = await supabase
      .from("messages")
      .select("role, content")
      .eq("user_id", user_id)
      .eq("session_id", activeSessionId)
      .neq("role", "system")
      .order("created_at", { ascending: true });

    // ✅ Insert user message
    const { data: userMessage, error: userInsertError } = await supabase
      .from("messages")
      .insert([{ user_id, session_id: activeSessionId, role: "user", content }])
      .select()
      .single();

    if (userInsertError) {
      console.error("User insert error:", userInsertError);
      return NextResponse.json({ error: userInsertError.message }, { status: 500 });
    }

    // ✅ Build structured conversation
    const conversation = [
      ...(history || []),
      { role: "user", content }
    ].map(m => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }]
    }));

    // ✅ Call Gemini
    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);
    const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash" });
    const chat = model.startChat({ history: conversation });
    const result = await chat.sendMessage(content);
    const assistantReply = result.response.text();

    // ✅ Insert assistant reply
    const { data: assistantMessage, error: assistantInsertError } = await supabase
      .from("messages")
      .insert([{ user_id, session_id: activeSessionId, role: "assistant", content: assistantReply }])
      .select()
      .single();

    if (assistantInsertError) {
      console.error("Assistant insert error:", assistantInsertError);
      return NextResponse.json({ error: assistantInsertError.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      session_id: activeSessionId, // return session id so frontend can track it
      userMessage,
      assistantMessage
    });
  } catch (err: any) {
    console.error("API error:", err);
    return NextResponse.json({ error: err.message || "Unexpected error" }, { status: 500 });
  }
}
