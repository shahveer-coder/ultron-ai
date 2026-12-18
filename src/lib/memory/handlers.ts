import { NextResponse } from "next/server";
import { InvalidEnvError, MissingEnvError } from "@/lib/env";
import {
  requireOperatorSession,
  UnauthorizedError,
} from "@/lib/auth/session";
import { getMemoryRepository } from "@/lib/memory/repository";
import { SecretViolationError } from "@/lib/memory/secretGuard";
import type { MemoryRepository } from "@/lib/memory/types";
import {
  CreateMemorySchema,
  ListMemoriesQuerySchema,
  MemoryIdSchema,
  UpdateMemorySchema,
} from "@/lib/validation/memory";

function mapMemoryError(error: unknown): NextResponse {
  if (error instanceof UnauthorizedError) {
    return NextResponse.json({ error: error.message }, { status: 401 });
  }
  if (error instanceof MissingEnvError || error instanceof InvalidEnvError) {
    return NextResponse.json({ error: error.message }, { status: 503 });
  }
  if (error instanceof SecretViolationError) {
    return NextResponse.json({ error: error.message }, { status: 422 });
  }
  return NextResponse.json(
    { error: "Memory database operation failed." },
    { status: 500 }
  );
}

export async function handleListMemories(
  request: Request,
  repoFactory: () => Promise<MemoryRepository> = getMemoryRepository
): Promise<NextResponse> {
  try {
    const session = requireOperatorSession(request);
    const url = new URL(request.url);
    const parsedQuery = ListMemoriesQuerySchema.safeParse({
      category: url.searchParams.get("category") ?? undefined,
      q: url.searchParams.get("q") ?? undefined,
    });

    if (!parsedQuery.success) {
      return NextResponse.json(
        {
          error: "Invalid query parameters.",
          details: parsedQuery.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const repo = await repoFactory();
    const memories = await repo.list(session.userId, {
      category: parsedQuery.data.category,
      search: parsedQuery.data.q,
    });

    return NextResponse.json(
      {
        memories,
        engine: repo.engine,
      },
      { status: 200 }
    );
  } catch (error) {
    return mapMemoryError(error);
  }
}

export async function handleCreateMemory(
  request: Request,
  repoFactory: () => Promise<MemoryRepository> = getMemoryRepository
): Promise<NextResponse> {
  try {
    const session = requireOperatorSession(request);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const parsed = CreateMemorySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Validation failed.",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const repo = await repoFactory();
    const memory = await repo.create(session.userId, parsed.data);

    return NextResponse.json({ memory }, { status: 201 });
  } catch (error) {
    return mapMemoryError(error);
  }
}

export async function handleUpdateMemory(
  request: Request,
  rawId: string,
  repoFactory: () => Promise<MemoryRepository> = getMemoryRepository
): Promise<NextResponse> {
  try {
    const session = requireOperatorSession(request);

    const parsedId = MemoryIdSchema.safeParse(rawId);
    if (!parsedId.success) {
      return NextResponse.json(
        { error: parsedId.error.issues[0]?.message ?? "Invalid memory ID." },
        { status: 400 }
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

    const parsed = UpdateMemorySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Validation failed.",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const repo = await repoFactory();
    const updated = await repo.update(session.userId, parsedId.data, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "Memory not found." }, { status: 404 });
    }

    return NextResponse.json({ memory: updated }, { status: 200 });
  } catch (error) {
    return mapMemoryError(error);
  }
}

export async function handleDeleteMemory(
  request: Request,
  rawId: string,
  repoFactory: () => Promise<MemoryRepository> = getMemoryRepository
): Promise<NextResponse> {
  try {
    const session = requireOperatorSession(request);

    const parsedId = MemoryIdSchema.safeParse(rawId);
    if (!parsedId.success) {
      return NextResponse.json(
        { error: parsedId.error.issues[0]?.message ?? "Invalid memory ID." },
        { status: 400 }
      );
    }

    const repo = await repoFactory();
    const deleted = await repo.delete(session.userId, parsedId.data);
    if (!deleted) {
      return NextResponse.json({ error: "Memory not found." }, { status: 404 });
    }

    return NextResponse.json({ deleted: true, id: parsedId.data }, { status: 200 });
  } catch (error) {
    return mapMemoryError(error);
  }
}
