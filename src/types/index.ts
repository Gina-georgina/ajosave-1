// ─── User ─────────────────────────────────────────────────────────────────────
export interface User {
  id: string;
  phone: string;
  displayName: string;
  email?: string;
  stellarPublicKey?: string;
  reputationScore: number; // 0–100, built from on-time contributions
  createdAt: Date;
}

// ─── Circle ───────────────────────────────────────────────────────────────────
export type CircleStatus = "open" | "active" | "completed" | "cancelled";
export type CycleFrequency = "weekly" | "biweekly" | "monthly";

export interface Circle {
  id: string;
  name: string;
  creatorId: string;
  contributionUsdc: string; // per-member per-cycle amount
  contributionNgn: number;
  maxMembers: number;
  cycleFrequency: CycleFrequency;
  status: CircleStatus;
  contractId?: string; // deployed Soroban circle contract
  currentCycle: number; // 1-indexed
  nextPayoutAt?: Date;
  /** Whether the circle is private (hidden from public browse, join requires passcode/invite). */
  isPrivate?: boolean;
  /** Hashed passcode for private circles — never exposed to clients. */
  passcodeHash?: string;
  /** Invite token for private circles (join via invite link). */
  inviteToken?: string;
  createdAt: Date;
  updatedAt: Date;
}

// ─── Membership ───────────────────────────────────────────────────────────────
export type MemberStatus = "pending" | "active" | "defaulted" | "completed";

export interface Member {
  id: string;
  circleId: string;
  userId: string;
  displayName?: string;
  position: number; // payout order (1 = first to receive)
  status: MemberStatus;
  hasReceivedPayout: boolean;
  contributionStreak?: number; // consecutive on-time contribution cycles
  joinedAt: Date;
}

// ─── Contribution ─────────────────────────────────────────────────────────────
export type ContributionStatus = "pending" | "confirmed" | "missed" | "partial";

export interface Contribution {
  id: string;
  circleId: string;
  memberId: string;
  cycleNumber: number;
  amountUsdc: string;
  status: ContributionStatus;
  txHash?: string;
  /** Amount still owed when a partial contribution was made (in USDC). */
  remainingBalanceUsdc?: string;
  /** Whether this contribution was made as a partial payment. */
  isPartial?: boolean;
  createdAt: Date;
}

/** Minimum fraction of the full contribution accepted as a partial payment (20%). */
export const MIN_PARTIAL_CONTRIBUTION_RATIO = 0.2;

/** A tracked partial contribution with its outstanding balance. */
export interface PartialContribution {
  id: string;
  circleId: string;
  memberId: string;
  cycleNumber: number;
  fullAmountUsdc: string;
  paidAmountUsdc: string;
  remainingBalanceUsdc: string;
  /** When the remaining balance is due. */
  balanceDueAt?: Date;
  status: "outstanding" | "settled";
  createdAt: Date;
}

// ─── Early exit ───────────────────────────────────────────────────────────────
export type EarlyExitRequestStatus = "pending" | "approved" | "denied" | "cancelled";

export interface EarlyExitRequest {
  id: string;
  circleId: string;
  memberId: string;
  userId: string;
  reason?: string;
  status: EarlyExitRequestStatus;
  /** Requests auto-cancel after 48 hours. */
  expiresAt: Date;
  reviewedBy?: string;
  reviewedAt?: Date;
  createdAt: Date;
}

// ─── Payout ───────────────────────────────────────────────────────────────────
export interface Payout {
  id: string;
  circleId: string;
  recipientMemberId: string;
  cycleNumber: number;
  amountUsdc: string;
  txHash: string;
  paidAt: Date;
}

// ─── Chat ─────────────────────────────────────────────────────────────────────

/** Allowed emoji reactions (at minimum the 4 required by issue #211, 5 for issue #564). */
export const ALLOWED_REACTIONS = ["👍", "❤️", "😂", "🙏", "🎉"] as const;
export type ReactionEmoji = (typeof ALLOWED_REACTIONS)[number];

export interface MessageReaction {
  id: string;
  messageId: string;
  userId: string;
  emoji: ReactionEmoji;
  createdAt: Date;
}

/** Aggregated reaction count for one emoji on a message. */
export interface ReactionCount {
  emoji: ReactionEmoji;
  count: number;
  /** Whether the currently-authenticated user has reacted with this emoji. */
  reacted: boolean;
}

export interface CircleMessage {
  id: string;
  circleId: string;
  userId: string;
  displayName: string;
  content: string;
  createdAt: Date;
  /** null = top-level message; set = a reply inside a thread */
  parentMessageId?: string | null;
  /** Aggregated reaction counts for this message (populated by API). */
  reactions?: ReactionCount[];
  /** Number of direct replies to this message (populated by API). */
  replyCount?: number;
}

// ─── Circle discovery filters ─────────────────────────────────────────────────

/**
 * Filter parameters accepted by GET /api/v1/circles.
 *
 * All fields are optional — omitting a field means "no constraint".
 * - `status`            Filter by circle lifecycle status.
 * - `frequency`         Filter by contribution cycle frequency.
 * - `minAmount`         Minimum contributionNgn (inclusive).
 * - `maxAmount`         Maximum contributionNgn (inclusive).
 * - `maxMembers`        Exact maximum-member count (e.g. show only 5-person circles).
 * - `search`            Case-insensitive substring match against circle name.
 */
export interface CircleFilters {
  status?: CircleStatus;
  frequency?: CycleFrequency;
  minAmount?: number;
  maxAmount?: number;
  maxMembers?: number;
  search?: string;
}

// ─── Admin dashboard ──────────────────────────────────────────────────────────

/** Row shown in the admin dashboard for pending early-exit requests. */
export interface AdminEarlyExitRow {
  requestId: string;
  circleId: string;
  circleName: string;
  memberId: string;
  displayName: string;
  reason?: string;
  status: EarlyExitRequestStatus;
  expiresAt: Date;
  createdAt: Date;
}

/** Row shown in the admin dashboard for outstanding partial contribution balances. */
export interface AdminPartialBalanceRow {
  contributionId: string;
  circleId: string;
  circleName: string;
  memberId: string;
  displayName: string;
  cycleNumber: number;
  fullAmountUsdc: string;
  paidAmountUsdc: string;
  remainingBalanceUsdc: string;
  balanceDueAt?: Date;
}

// ─── API ──────────────────────────────────────────────────────────────────────
export interface ApiSuccess<T> {
  success: true;
  data: T;
}
export interface ApiError {
  success: false;
  error: string;
  code?: string;
}
export type ApiResponse<T> = ApiSuccess<T> | ApiError;
