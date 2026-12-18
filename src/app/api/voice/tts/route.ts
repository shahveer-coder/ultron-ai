import { handleTtsRequest } from "@/lib/voice/ttsHandler";

export async function POST(request: Request) {
  return handleTtsRequest(request);
}
