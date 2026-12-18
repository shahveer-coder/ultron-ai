import { handleGoogleStatus } from "@/lib/google/handlers";

export async function GET(request: Request) {
  return handleGoogleStatus(request);
}
