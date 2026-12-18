import { z } from "zod";

export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_HISTORY_MESSAGES = 30;

export const ChatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z
    .string()
    .trim()
    .min(1, "Message content cannot be empty.")
    .max(
      MAX_MESSAGE_LENGTH,
      `Message cannot exceed ${MAX_MESSAGE_LENGTH} characters.`
    ),
});

export const ChatRequestSchema = z.object({
  messages: z
    .array(ChatMessageSchema)
    .min(1, "At least one message is required.")
    .max(
      MAX_HISTORY_MESSAGES,
      `Conversation history cannot exceed ${MAX_HISTORY_MESSAGES} messages.`
    )
    .refine(
      (msgs) => msgs[msgs.length - 1]?.role === "user",
      "The final message in the request must come from the user."
    ),
});

export type ChatMessageInput = z.infer<typeof ChatMessageSchema>;
export type ChatRequestInput = z.infer<typeof ChatRequestSchema>;
