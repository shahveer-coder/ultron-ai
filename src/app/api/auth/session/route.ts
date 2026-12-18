import { handleSessionRequest } from "@/lib/auth/handlers";

export async function GET(request: Request) {
  return handleSessionRequest(request);
}
