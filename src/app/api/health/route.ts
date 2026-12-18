import { NextResponse } from "next/server";
import { getServiceReadiness } from "@/lib/env";

export async function GET() {
  const services = getServiceReadiness();

  return NextResponse.json(
    {
      ok: true,
      name: "ULTRON",
      phase: 1,
      services,
      timestamp: new Date().toISOString(),
    },
    { status: 200 }
  );
}
