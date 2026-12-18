import { handleStockLookup } from "@/lib/world/handlers";

export async function GET(request: Request) {
  return handleStockLookup(request);
}
