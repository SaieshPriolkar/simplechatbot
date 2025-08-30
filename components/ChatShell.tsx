"use client";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/utils/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { LogOut, Send, MessageSquare, Clock, Search, Plus } from "lucide-react";
import { v4 as uuidv4 } from "uuid";
import { Mic } from "lucide-react";

export type Message = {
  id: number;
  user_id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
  session_id: string;
};

type Session = {
  id: string;
  created_at: string;
};

export default function ChatShell({ userId }: { userId: string }) {
  const supabase = createClient();
  const [messages, setMessages] = useState<Message[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunks = useRef<Blob[]>([]);
  const endRef = useRef<HTMLDivElement>(null);

  // fetch sessions list
  useEffect(() => {
    const fetchSessions = async () => {
      const { data, error } = await supabase
        .from("messages")
        .select("session_id, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });

      if (!error && data) {
        const unique = Array.from(
          new Map(data.map((m) => [m.session_id, m])).values()
        );
        setSessions(unique.map((m) => ({ id: m.session_id, created_at: m.created_at })));
        if (!sessionId && unique.length > 0) {
          setSessionId(unique[0].session_id); // load latest session by default
        }
      }
    };
    fetchSessions();
  }, [supabase, userId]);

  // fetch messages when session changes
  useEffect(() => {
    if (!sessionId) return;

    const fetchMessages = async () => {
      const { data, error } = await supabase
        .from("messages")
        .select("id, user_id, role, content, created_at, session_id")
        .eq("session_id", sessionId)
        .order("created_at", { ascending: true });

      if (!error && data) setMessages(data as Message[]);
    };
    fetchMessages();

    // realtime subscription for this session
    const channel = supabase
      .channel(`messages-${sessionId}`)
      .on(
        "postgres_changes" as const,
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          setMessages((prev) => [...prev, payload.new as Message]);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, sessionId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // start new session
// start new session
async function newChat() {
  const newId = uuidv4();
  setSessionId(newId);
  setMessages([]);

  // insert into sessions first
  await supabase.from("sessions").insert([
    { id: newId, user_id: userId }
  ]);

  // optional marker in messages
  await supabase.from("messages").insert([
    {
      user_id: userId,
      session_id: newId,
      role: "user",
      content: "(started new chat)",
    },
  ]);

  // refresh sessions list
  setSessions((prev) => [
    { id: newId, created_at: new Date().toISOString() },
    ...prev,
  ]);
  }
// voice recording
async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  mediaRecorderRef.current = new MediaRecorder(stream);
  audioChunks.current = [];

  mediaRecorderRef.current.ondataavailable = (e) => {
    if (e.data.size > 0) audioChunks.current.push(e.data);
  };

  mediaRecorderRef.current.onstop = async () => {
    const audioBlob = new Blob(audioChunks.current, { type: mediaRecorderRef.current.mimeType });
    const formData = new FormData();
    formData.append("file", audioBlob, "recording.webm");

    const res = await fetch("/api/transcribe", {
      method: "POST",
      body: formData,
    });

    const data = await res.json();
    console.log("Transcription data:", data);
    if (data.text) {
      setInput(data.text); 
      await sendMessage(data.text);
    }
  };

  mediaRecorderRef.current.start();
  setRecording(true);
}

function stopRecording() {
  mediaRecorderRef.current?.stop();
  setRecording(false);
}
  // send user message
  async function sendMessage() {
    if (!input.trim() || !sessionId) return;
    setLoading(true);

    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: userId,
          session_id: sessionId,
          content: input,
        }),
      });

      const data = await res.json();
      if (data.userMessage) setMessages((prev) => [...prev, data.userMessage]);
      if (data.assistantMessage) setMessages((prev) => [...prev, data.assistantMessage]);
    } catch (err) {
      console.error("SendMessage error:", err);
    }

    setInput("");
    setLoading(false);
  }
  
  return (
    <div className="flex h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white overflow-hidden">
      {/* Sidebar */}
      <aside className="w-80 bg-black/20 backdrop-blur-xl border-r border-white/10 flex flex-col h-full">
        {/* Header */}
        <div className="p-6 border-b border-white/10 flex-shrink-0">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center">
              <MessageSquare size={20} className="text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold bg-gradient-to-r from-blue-400 to-purple-400 bg-clip-text text-transparent">
                AIBOT
              </h1>
              <p className="text-xs text-slate-400">Advanced Communication</p>
            </div>
          </div>

          <div className="relative">
            <Search size={16} className="absolute left-3 top-3 text-slate-400" />
            <Input
              placeholder="Search sessions..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10 bg-white/5 border-white/10 text-white placeholder:text-slate-400 focus:border-blue-400/50 focus:bg-white/10 transition-all duration-300"
            />
          </div>
        </div>

        {/* Chat History */}
        <div className="flex-1 p-4 overflow-hidden">
          <div className="flex items-center gap-2 mb-4">
            <Clock size={16} className="text-blue-400" />
            <h2 className="font-semibold text-slate-200">Chat Sessions</h2>
          </div>
          <ScrollArea className="h-full">
            <div className="space-y-2 pr-2">
             {sessions
  .filter((s) => {
    if (!search.trim()) return true;

    // lowercased search query
    const query = search.toLowerCase();

    // check date string
    const dateMatch = new Date(s.created_at)
      .toLocaleString()
      .toLowerCase()
      .includes(query);

    // check any message content in that session
    const messageMatch = messages.some(
      (m) =>
        m.session_id === s.id &&
        m.content.toLowerCase().includes(query)
    );

    return dateMatch || messageMatch;
  })
  .map((s) => (
    <Card
      key={s.id}
      onClick={() => setSessionId(s.id)}
      className={`group p-4 cursor-pointer transition-all ${
        s.id === sessionId
          ? "bg-blue-500/20 border-blue-400"
          : "bg-white/5 border-white/10 hover:bg-white/10"
      }`}
    >
      <p className="text-xs text-blue-400 font-medium">
        {new Date(s.created_at).toDateString()}
      </p>
      <p className="text-sm text-slate-200 line-clamp-2">
        {messages.find((m) => m.session_id === s.id)?.content ||
          "Empty chat"}
      </p>
    </Card>
  ))}

            </div>
          </ScrollArea>
        </div>

        {/* Bottom Controls */}
        <div className="p-4 border-t border-white/10 space-y-3 flex-shrink-0">
          <Button
            onClick={newChat}
            className="w-full bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white"
          >
            <Plus size={16} className="mr-2" />
            New Chat
          </Button>
          <Button
            onClick={async () => {
              await supabase.auth.signOut();
              window.location.href = "/login";
            }}
            className="w-full bg-gradient-to-r from-red-500 to-red-600 hover:from-red-600 hover:to-red-700 text-white"
          >
            <LogOut size={16} className="mr-2" />
            Sign Out
          </Button>
        </div>
      </aside>

      {/* Main Chat Panel */}
      <main className="flex-1 flex flex-col h-full ">
        <ScrollArea className="flex-1 p-6 overflow-y-auto">
           <div className="space-y-4">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${
                m.role === "user" ? "justify-end" : "justify-start"
              }`}
            >
              <div
                className={`max-w-[70%] p-3 rounded-2xl text-sm shadow-md ${
                  m.role === "user"
                    ? "bg-blue-600 text-white rounded-br-sm"
                    : "bg-slate-700 text-slate-100 rounded-bl-sm"
                }`}
              >
                {m.content}
              </div>
            </div>
          ))}
          <div ref={endRef} />
        </div>
        </ScrollArea>

        {/* Input */}
        <div className="p-4 border-t border-white/10 flex items-center gap-2">
          <Input
            placeholder="Type your message..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && sendMessage()}
            className="flex-1 bg-white/5 border-white/10 text-white"
          />
   <Button
  onClick={recording ? stopRecording : startRecording}
  className={`relative ${
    recording
      ? "bg-red-600 hover:bg-red-700"
      : "bg-gradient-to-r from-green-500 to-green-600"
  } text-white flex items-center justify-center`}
>
  <Mic size={16} className={recording ? "animate-pulse" : ""} />

  {/* Recording indicator dot */}
  {recording && (
    <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-red-400 animate-ping"></span>
  )}
</Button>

          <Button
            onClick={sendMessage}
            disabled={loading}
            className="bg-gradient-to-r from-blue-500 to-purple-600 text-white"
          >
            <Send size={16} />
          </Button>
        </div>
      </main>
    </div>
  );
}
