import { handlePublicApisSearch } from "@/lib/world/handlers";

export async function GET(request: Request) {
  return handlePublicApisSearch(request);
}
