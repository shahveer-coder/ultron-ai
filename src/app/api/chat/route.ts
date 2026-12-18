import { handleChatRequest } from "@/lib/ai/chatHandler";

export async function POST(request: Request) {
  return handleChatRequest(request);
}
