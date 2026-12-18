import { handleDailyBriefing } from "@/lib/world/handlers";

export async function GET(request: Request) {
  return handleDailyBriefing(request);
}
