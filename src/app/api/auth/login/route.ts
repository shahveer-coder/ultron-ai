import { handleLoginRequest } from "@/lib/auth/handlers";

export async function POST(request: Request) {
  return handleLoginRequest(request);
}
