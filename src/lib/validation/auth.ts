import { z } from "zod";

export const LoginRequestSchema = z.object({
  passcode: z
    .string()
    .min(1, "Operator passcode is required.")
    .max(256, "Passcode exceeds maximum length."),
});

export type LoginRequestInput = z.infer<typeof LoginRequestSchema>;
