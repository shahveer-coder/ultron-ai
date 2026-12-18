export const MEMORY_CATEGORIES = [
  "preference",
  "fact",
  "project",
  "workflow",
] as const;

export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

export interface MemoryRecord {
  id: string;
  userId: string;
  category: MemoryCategory;
  content: string;
  tags: string[];
  importance: number;
  approvedAt: string;
  createdAt: string;
  updatedAt: string;
  lastAccessedAt: string | null;
}

export interface CreateMemoryInput {
  category: MemoryCategory;
  content: string;
  tags: string[];
  importance: number;
  approved: true;
}

export interface UpdateMemoryInput {
  category?: MemoryCategory;
  content?: string;
  tags?: string[];
  importance?: number;
}

export interface ListMemoriesOptions {
  category?: MemoryCategory;
  search?: string;
  limit?: number;
}

export interface MemoryProposal {
  proposalId: string;
  category: MemoryCategory;
  content: string;
  tags: string[];
  importance: number;
  reason?: string;
}

export interface MemoryRepository {
  readonly engine: "postgres" | "sqlite";
  list(userId: string, options?: ListMemoriesOptions): Promise<MemoryRecord[]>;
  getById(userId: string, id: string): Promise<MemoryRecord | null>;
  create(userId: string, input: CreateMemoryInput): Promise<MemoryRecord>;
  update(
    userId: string,
    id: string,
    patch: UpdateMemoryInput
  ): Promise<MemoryRecord | null>;
  delete(userId: string, id: string): Promise<boolean>;
  retrieveRelevant(
    userId: string,
    queryText: string,
    limit?: number
  ): Promise<MemoryRecord[]>;
}
