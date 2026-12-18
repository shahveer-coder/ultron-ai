import { handleGoogleCallback } from "@/lib/google/handlers";

export async function GET(request: Request) {
  return handleGoogleCallback(request);
}
