import { z } from "zod";

export const MAX_TTS_TEXT_LENGTH = 2500;

export const TtsRequestSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Speech text cannot be empty.")
    .max(
      MAX_TTS_TEXT_LENGTH,
      `Speech text cannot exceed ${MAX_TTS_TEXT_LENGTH} characters.`
    ),
});

export type TtsRequestInput = z.infer<typeof TtsRequestSchema>;
