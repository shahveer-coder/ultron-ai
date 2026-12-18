import { NextResponse } from "next/server";
import { InvalidEnvError, MissingEnvError } from "@/lib/env";
import {
  requireOperatorSession,
  UnauthorizedError,
} from "@/lib/auth/session";
import { TtsRequestSchema } from "@/lib/validation/voice";
import {
  ElevenLabsUpstreamError,
  synthesizeSpeech,
  type FetchLike,
} from "@/lib/voice/elevenlabs";

export async function handleTtsRequest(
  request: Request,
  fetchFn: FetchLike = fetch
): Promise<NextResponse> {
  try {
    requireOperatorSession(request);
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof MissingEnvError || error instanceof InvalidEnvError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return NextResponse.json(
      { error: "Authentication check failed." },
      { status: 500 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = TtsRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed.",
        details: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  try {
    const { audioBuffer, contentType } = await synthesizeSpeech(
      parsed.data.text,
      fetchFn
    );

    return new NextResponse(audioBuffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof MissingEnvError || error instanceof InvalidEnvError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof ElevenLabsUpstreamError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      { error: "Unexpected server error while synthesizing speech." },
      { status: 500 }
    );
  }
}
