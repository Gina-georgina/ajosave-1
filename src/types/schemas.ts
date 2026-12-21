import { z } from "zod";

/**
 * Bounds mirror the DB CHECK constraints added in migration
 * 1791300000000_circle-size-contribution-constraints.ts (issue #226 / #426).
 *
 * maxMembers:          2 – 50   (DB: circles_max_members_min / _max)
 * contributionAmount:  500 – 1,000,000 NGN  (DB: contribution_ngn_min / _max)
 *
 * Validating here before the DB call means clients receive a structured 422
 * with field-level messages instead of a raw PostgreSQL constraint error.
 */
export const createCircleSchema = z
  .object({
    name: z.string().min(3, "Circle name must be at least 3 characters").max(60),
    contributionAmount: z
      .number()
      .int("Contribution amount must be a whole number")
      .min(500, "Minimum contribution is 500 NGN")
      .max(1_000_000, "Maximum contribution is 1,000,000 NGN"),
    contributionCurrency: z.enum(["NGN", "GBP", "USD", "EUR"], {
      errorMap: () => ({ message: "Currency must be NGN, GBP, USD, or EUR" }),
    }),
    maxMembers: z.number().int().min(2, "Minimum 2 members").max(50, "Maximum 50 members"),
    cycleFrequency: z.enum(["weekly", "biweekly", "monthly"]),
    circleType: z.enum(["public", "private"]).default("public"),
    passcode: z
      .string()
      .min(4, "Passcode must be at least 4 characters")
      .max(64, "Passcode must be at most 64 characters")
      .optional(),
    gracePeriodHours: z.number().int().min(0).max(168).default(24),
    payoutMethod: z.enum(["fixed", "randomized"]).default("fixed"),
    yieldStrategy: z.enum(["none", "blend"]).default("none"),
    penaltyPercent: z.number().int().min(0).max(100).default(10),
    templateId: z.string().max(60).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.circleType === "private" && !data.passcode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["passcode"],
        message: "A passcode is required for private circles",
      });
    }
  });

export const joinCircleSchema = z.object({
  circleId: z.string().uuid(),
  stellarPublicKey: z.string().length(56, "Invalid Stellar public key"),
  token: z.string().optional(),
  passcode: z
    .string()
    .min(4, "Passcode must be at least 4 characters")
    .max(64, "Passcode must be at most 64 characters")
    .optional(),
});

/**
 * Chat reactions (issue #564). Mirrors the emoji CHECK constraint added in
 * 1791300000000_add-chat-reactions-threads.ts.
 */
export const ALLOWED_REACTIONS = ["👍", "❤️", "😂", "🎉", "😮", "🙏"] as const;

export const chatReactionSchema = z.object({
  messageId: z.string().uuid(),
  emoji: z.enum(ALLOWED_REACTIONS, {
    errorMap: () => ({ message: "Unsupported reaction emoji" }),
  }),
});

export const chatThreadReplySchema = z.object({
  circleId: z.string().uuid(),
  parentMessageId: z.string().uuid(),
  content: z.string().min(1, "Message cannot be empty").max(2000),
});

/**
 * Early exit request flow (issue #565). A member requests an exit which an
 * admin must approve or deny; pending requests auto-expire after 48 hours.
 */
export const EARLY_EXIT_EXPIRY_HOURS = 48;

export const earlyExitRequestSchema = z.object({
  circleId: z.string().uuid(),
  reason: z.string().max(500).optional(),
});

export const earlyExitDecisionSchema = z.object({
  requestId: z.string().uuid(),
  decision: z.enum(["approve", "deny"]),
  adminNote: z.string().max(500).optional(),
});

/**
 * Partial contributions (issue #566). A partial payment must cover at least
 * 20% of the circle's full contribution amount; the balance is tracked.
 */
export const PARTIAL_CONTRIBUTION_MIN_PERCENT = 20;

export const partialContributionSchema = z
  .object({
    circleId: z.string().uuid(),
    amount: z
      .number()
      .int("Contribution amount must be a whole number")
      .min(500, "Minimum contribution is 500 NGN"),
    fullAmount: z
      .number()
      .int("Full contribution amount must be a whole number")
      .min(500, "Minimum contribution is 500 NGN"),
  })
  .superRefine((data, ctx) => {
    const minAmount = Math.ceil((data.fullAmount * PARTIAL_CONTRIBUTION_MIN_PERCENT) / 100);
    if (data.amount < minAmount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["amount"],
        message: `Partial contribution must be at least ${PARTIAL_CONTRIBUTION_MIN_PERCENT}% of the full amount (${minAmount})`,
      });
    }
    if (data.amount > data.fullAmount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["amount"],
        message: "Partial contribution cannot exceed the full contribution amount",
      });
    }
  });

export const verifyOtpSchema = z.object({
  phone: z.string().regex(/^\+?[1-9]\d{9,14}$/),
  otp: z.string().length(6),
});

export const sendOtpSchema = z.object({
  phone: z.string().regex(/^\+?[1-9]\d{9,14}$/, "Invalid phone number"),
});

export const smsPreferencesSchema = z.object({
  enabled: z.boolean({ invalid_type_error: "enabled must be a boolean" }),
});

export type CreateCircleInput = z.infer<typeof createCircleSchema>;
export type JoinCircleInput = z.infer<typeof joinCircleSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
export type SendOtpInput = z.infer<typeof sendOtpSchema>;
export type SmsPreferencesInput = z.infer<typeof smsPreferencesSchema>;
export type ChatReactionInput = z.infer<typeof chatReactionSchema>;
export type ChatThreadReplyInput = z.infer<typeof chatThreadReplySchema>;
export type EarlyExitRequestInput = z.infer<typeof earlyExitRequestSchema>;
export type EarlyExitDecisionInput = z.infer<typeof earlyExitDecisionSchema>;
export type PartialContributionInput = z.infer<typeof partialContributionSchema>;
