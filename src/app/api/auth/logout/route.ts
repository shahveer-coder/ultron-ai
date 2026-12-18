import { handleLogoutRequest } from "@/lib/auth/handlers";

export async function POST() {
  return handleLogoutRequest();
}
