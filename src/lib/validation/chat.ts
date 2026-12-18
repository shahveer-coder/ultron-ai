import { z } from "zod";

export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_HISTORY_MESSAGES = 30;
export const MAX_ATTACHMENTS_PER_MESSAGE = 4;
/** ~2 MB binary image payload (base64 is ~1.37x larger). */
export const MAX_IMAGE_BASE64_LENGTH = 2_800_000;
export const MAX_TEXT_ATTACHMENT_LENGTH = 60_000;

export const ImageAttachmentSchema = z.object({
  type: z.literal("image"),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif"]),
  data: z
    .string()
    .min(1, "Image data cannot be empty.")
    .max(MAX_IMAGE_BASE64_LENGTH, "Image is too large."),
  name: z.string().trim().min(1).max(120).optional(),
});

export const TextAttachmentSchema = z.object({
  type: z.literal("text"),
  mimeType: z.string().trim().max(120).optional(),
  name: z.string().trim().min(1).max(120),
  text: z
    .string()
    .max(
      MAX_TEXT_ATTACHMENT_LENGTH,
      `Text file cannot exceed ${MAX_TEXT_ATTACHMENT_LENGTH} characters.`
    ),
});

export const ChatAttachmentSchema = z.discriminatedUnion("type", [
  ImageAttachmentSchema,
  TextAttachmentSchema,
]);

export const ChatMessageSchema = z
  .object({
    role: z.enum(["user", "assistant"]),
    content: z
      .string()
      .trim()
      .max(
        MAX_MESSAGE_LENGTH,
        `Message cannot exceed ${MAX_MESSAGE_LENGTH} characters.`
      ),
    attachments: z
      .array(ChatAttachmentSchema)
      .max(
        MAX_ATTACHMENTS_PER_MESSAGE,
        `A message can have at most ${MAX_ATTACHMENTS_PER_MESSAGE} attachments.`
      )
      .optional(),
  })
  .refine(
    (msg) => msg.content.length > 0 || (msg.attachments?.length ?? 0) > 0,
    {
      message: "Message content cannot be empty.",
      path: ["content"],
    }
  );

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

export type ChatAttachmentInput = z.infer<typeof ChatAttachmentSchema>;
export type ChatMessageInput = z.infer<typeof ChatMessageSchema>;
export type ChatRequestInput = z.infer<typeof ChatRequestSchema>;
