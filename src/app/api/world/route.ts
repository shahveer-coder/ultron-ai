import { handleWorldQuery } from "@/lib/world/handlers";

export async function GET(request: Request) {
  return handleWorldQuery(request);
}
