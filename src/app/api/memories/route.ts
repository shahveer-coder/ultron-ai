import {
  handleCreateMemory,
  handleListMemories,
} from "@/lib/memory/handlers";

export async function GET(request: Request) {
  return handleListMemories(request);
}

export async function POST(request: Request) {
  return handleCreateMemory(request);
}
