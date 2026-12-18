import { handleGoogleDisconnect } from "@/lib/google/handlers";

export async function POST(request: Request) {
  return handleGoogleDisconnect(request);
}
