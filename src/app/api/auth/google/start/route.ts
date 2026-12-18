import { handleGoogleStart } from "@/lib/google/handlers";

export async function GET(request: Request) {
  return handleGoogleStart(request);
}
