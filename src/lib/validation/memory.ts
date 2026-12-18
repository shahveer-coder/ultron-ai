import { z } from "zod";
import { MEMORY_CATEGORIES } from "@/lib/memory/types";

export const MemoryIdSchema = z.string().uuid("Invalid memory ID format.");

const TagsSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1, "Tag cannot be empty.")
      .max(32, "Tag cannot exceed 32 characters.")
  )
  .max(8, "A memory can have at most 8 tags.");

export const CreateMemorySchema = z.object({
  category: z.enum(MEMORY_CATEGORIES),
  content: z
    .string()
    .trim()
    .min(3, "Memory content must be at least 3 characters.")
    .max(1000, "Memory content cannot exceed 1000 characters."),
  tags: TagsSchema.default([]),
  importance: z.number().int().min(1).max(5).default(3),
  approved: z.literal(true, {
    errorMap: () => ({
      message: "Explicit user approval (approved: true) is required to store a memory.",
    }),
  }),
});

export const UpdateMemorySchema = z
  .object({
    category: z.enum(MEMORY_CATEGORIES).optional(),
    content: z
      .string()
      .trim()
      .min(3, "Memory content must be at least 3 characters.")
      .max(1000, "Memory content cannot exceed 1000 characters.")
      .optional(),
    tags: TagsSchema.optional(),
    importance: z.number().int().min(1).max(5).optional(),
  })
  .refine(
    (data) =>
      data.category !== undefined ||
      data.content !== undefined ||
      data.tags !== undefined ||
      data.importance !== undefined,
    "At least one field must be provided for update."
  );

export const ListMemoriesQuerySchema = z.object({
  category: z.enum(MEMORY_CATEGORIES).optional(),
  q: z.string().trim().max(120).optional(),
});
