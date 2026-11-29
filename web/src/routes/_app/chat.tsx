// Chat: dedicated full-screen assistant page (components/assistant/chat-page.tsx).
import { createFileRoute } from "@tanstack/react-router";
import { ChatPage } from "@/components/assistant/chat-page";

export const Route = createFileRoute("/_app/chat")({
  component: ChatPage,
});
