import { NextResponse } from "next/server";
import { InvalidEnvError, MissingEnvError } from "@/lib/env";
import {
  requireOperatorSession,
  UnauthorizedError,
} from "@/lib/auth/session";
import {
  GeminiUpstreamError,
  generateUltronReply,
  type GeminiClientLike,
} from "@/lib/ai/gemini";
import { getMemoryRepository } from "@/lib/memory/repository";
import type { MemoryRepository } from "@/lib/memory/types";
import { ChatRequestSchema } from "@/lib/validation/chat";

export interface ChatHandlerDeps {
  clientFactory?: (apiKey: string) => GeminiClientLike;
  repoFactory?: () => Promise<MemoryRepository>;
}

export async function handleChatRequest(
  request: Request,
  depsOrFactory?: ChatHandlerDeps | ((apiKey: string) => GeminiClientLike)
): Promise<NextResponse> {
  const deps: ChatHandlerDeps =
    typeof depsOrFactory === "function"
      ? { clientFactory: depsOrFactory }
      : (depsOrFactory ?? {});

  let sessionUserId: string;
  try {
    const session = requireOperatorSession(request);
    sessionUserId = session.userId;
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

  const parsed = ChatRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed.",
        details: parsed.error.issues.map((issue) => issue.message),
      },
      { status: 400 }
    );
  }

  try {
    const repo = await (deps.repoFactory ?? getMemoryRepository)();
    const latestUserText =
      parsed.data.messages[parsed.data.messages.length - 1]?.content ?? "";
    const recalledMemories = await repo.retrieveRelevant(
      sessionUserId,
      latestUserText,
      6
    );

    const { reply, model, memoryProposals } = await generateUltronReply(
      parsed.data.messages,
      {
        recalledMemories,
        clientFactory: deps.clientFactory,
        toolContext: { userId: sessionUserId },
        worldContext: {
          userId: sessionUserId,
          repoFactory: deps.repoFactory,
        },
      }
    );

    return NextResponse.json(
      {
        reply,
        model,
        timestamp: new Date().toISOString(),
        recalledMemories: recalledMemories.map((m) => ({
          id: m.id,
          category: m.category,
          content: m.content,
        })),
        memoryProposals,
      },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof MissingEnvError || error instanceof InvalidEnvError) {
      return NextResponse.json(
        { error: error.message },
        { status: 503 }
      );
    }

    if (error instanceof GeminiUpstreamError) {
      return NextResponse.json({ error: error.message }, { status: 502 });
    }

    return NextResponse.json(
      { error: "Unexpected server error while generating response." },
      { status: 500 }
    );
  }
}
