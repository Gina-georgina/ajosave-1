import logger from "@/lib/logger";
import { query } from "@/lib/db";
import { randomUUID } from "crypto";
import type { Contribution } from "@/types";

/** Minimum share of the full contribution amount accepted as a partial payment. */
export const MIN_PARTIAL_CONTRIBUTION_RATIO = 0.2;

/** Status value used for contributions that were only partially paid. */
export const PARTIAL_CONTRIBUTION_STATUS = "partial";

/* eslint-disable local/no-query-interpolation --
 * getContributionsByCircleFiltered builds WHERE clauses from a code-controlled
 * conditions array using only $N placeholders; all values are bound via the
 * params array. This is the same legitimate dynamic-query pattern as
 * pagination.ts and retention.ts — no user input ever reaches the SQL string.
 */

export interface ContributionRow {
  id: string;
  cycleNumber: number;
  amountUsdc: string;
  status: string;
  createdAt: string;
  memberName: string;
  memberId: string;
  /** Currency of the contribution (e.g. NGN, USD). */
  currency?: string;
  /** Timestamp of the confirmed payment (may differ from createdAt). */
  paidAt?: string | null;
  /** Amount actually paid so far (equals amountUsdc for full payments). */
  amountPaidUsdc?: string;
  /** Whether this contribution was paid partially. */
  isPartial?: boolean;
  /** Remaining balance still owed for this contribution (0 when fully paid). */
  remainingBalanceUsdc?: string;
}

/** Result returned when recording a (possibly partial) contribution. */
export interface PartialContributionResult {
  contribution: Contribution;
  /** Amount paid in this contribution. */
  amountPaidUsdc: string;
  /** Full amount expected for the cycle. */
  fullAmountUsdc: string;
  /** Remaining balance still owed (0 for full payments). */
  remainingBalanceUsdc: string;
  /** True when the payment is below the full amount. */
  isPartial: boolean;
  /** Status stored on the contribution row. */
  status: string;
}

/** Aggregate partial-contribution balance for a member within a circle. */
export interface PartialBalanceSummary {
  memberId: string;
  memberName: string;
  cycleNumber: number;
  fullAmountUsdc: string;
  amountPaidUsdc: string;
  remainingBalanceUsdc: string;
  status: string;
}

/** Query filters accepted by `getContributionsByCircleFiltered`. */
export interface ContributionFilters {
  /** Filter by cycle number (1-indexed). */
  cycle?: number;
  /** Filter by contribution status: pending, confirmed, failed, refunded. */
  status?: string;
}

/**
 * Return contributions for a circle with optional cycle/status filters and
 * cursor-based pagination.
 *
 * @param circleId  - The circle to list contributions for
 * @param filters   - Optional cycle and status filters
 * @param cursor    - Encoded cursor from a previous page (or undefined)
 * @param limit     - Page size (capped at 100 by the caller)
 */
export async function getContributionsByCircleFiltered(
  circleId: string,
  filters: ContributionFilters = {},
  cursor?: string,
  limit: number = 20
): Promise<{
  items: ContributionRow[];
  nextCursor: string | null;
  hasMore: boolean;
  total: number;
}> {
  const conditions: string[] = ["c.circle_id = $1"];
  const params: unknown[] = [circleId];
  let idx = 2;

  if (filters.cycle !== undefined) {
    conditions.push(`c.cycle_number = $${idx++}`);
    params.push(filters.cycle);
  }

  if (filters.status) {
    conditions.push(`c.status = $${idx++}`);
    params.push(filters.status);
  }

  if (cursor) {
    conditions.push(`c.created_at < $${idx++}`);
    params.push(cursor);
  }

  const whereClause = conditions.join(" AND ");

  // Fetch limit + 1 rows to detect whether a next page exists without COUNT.
  params.push(limit + 1);
  const limitPlaceholder = `$${idx++}`;

  const { rows } = await query<ContributionRow>(
    `SELECT /* eslint-disable-line local/no-query-interpolation -- whereClause and limitPlaceholder are built from code-controlled $N conditions; all values bound via params */
       c.id,
       c.cycle_number        AS "cycleNumber",
       c.amount_usdc         AS "amountUsdc",
       c.status              AS "status",
       c.created_at          AS "createdAt",
       c.paid_at             AS "paidAt",
       COALESCE(c.amount_paid_usdc, c.amount_usdc) AS "amountPaidUsdc",
       COALESCE(c.is_partial, false)               AS "isPartial",
       GREATEST(
         COALESCE(c.amount_usdc, 0) - COALESCE(c.amount_paid_usdc, c.amount_usdc, 0),
         0
       )::text                                     AS "remainingBalanceUsdc",
       COALESCE(c.contribution_currency, 'NGN') AS "currency",
       COALESCE(u.display_name, 'Unknown')     AS "memberName",
       m.id                  AS "memberId"
     FROM contributions c
     JOIN members m ON m.id = c.member_id
     JOIN users u   ON u.id = m.user_id
     WHERE ${whereClause}
     ORDER BY c.created_at DESC
     LIMIT ${limitPlaceholder}`,
    params
  );

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const lastItem = items[items.length - 1];
  const nextCursor =
    hasMore && lastItem ? (lastItem.createdAt as string) : null;

  // Total count for the filtered set (for UI pagination metadata)
  const { rows: countRows } = await query<{ count: string }>(
    `SELECT /* eslint-disable-line local/no-query-interpolation -- conditions array contains only $N placeholders; values bound via params */
     COUNT(*)::text AS count
     FROM contributions c
     WHERE ${conditions
       .filter((c) => !c.includes("c.created_at <"))
       .join(" AND ")}`,
    params.slice(0, idx - 2) // exclude limit placeholder + cursor param
  );

  const total = parseInt(countRows[0]?.count ?? "0", 10);

  return { items, nextCursor, hasMore, total };
}

/* eslint-enable local/no-query-interpolation */

/**
 * Legacy paginated contributions query (kept for backward compatibility with
 * the existing ContributionHistory component which uses page/limit).
 */
export async function getContributionsByCircle(
  circleId: string,
  page: number = 1,
  limit: number = 20
): Promise<{ data: ContributionRow[]; total: number }> {
  const offset = (page - 1) * limit;

  const { rows } = await query<ContributionRow>(
    `SELECT
       c.id,
       c.cycle_number      AS "cycleNumber",
       c.amount_usdc      AS "amountUsdc",
       c.status           AS "status",
       c.created_at       AS "createdAt",
       COALESCE(c.amount_paid_usdc, c.amount_usdc) AS "amountPaidUsdc",
       COALESCE(c.is_partial, false)               AS "isPartial",
       GREATEST(
         COALESCE(c.amount_usdc, 0) - COALESCE(c.amount_paid_usdc, c.amount_usdc, 0),
         0
       )::text                                     AS "remainingBalanceUsdc",
       COALESCE(u.display_name, 'Unknown') AS "memberName",
       m.id               AS "memberId"
     FROM contributions c
     JOIN members m ON m.id = c.member_id
     JOIN users u ON u.id = m.user_id
     WHERE c.circle_id = $1
     ORDER BY c.created_at DESC
     LIMIT $2 OFFSET $3`,
    [circleId, limit, offset]
  );

  const { rows: countRows } = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM contributions WHERE circle_id = $1`,
    [circleId]
  );

  const total = parseInt(countRows[0]?.count ?? "0", 10);
  return { data: rows, total };
}

/**
 * Create a pending contribution record for a member in a cycle.
 * Uses ON CONFLICT to be idempotent — safe to call multiple times.
 */
export async function createContribution(
  circleId: string,
  memberId: string,
  cycleNumber: number,
  amountUsdc: string,
  paystackReference: string
): Promise<Contribution> {
  const { rows } = await query<Contribution>(
    `INSERT INTO contributions (id, circle_id, member_id, cycle_number, amount_usdc, status, paystack_reference, created_at)
     VALUES ($1, $2, $3, $4, $5, 'pending', $6, NOW())
     ON CONFLICT (member_id, cycle_number) DO UPDATE
       SET paystack_reference = EXCLUDED.paystack_reference
     RETURNING id, circle_id as "circleId", member_id as "memberId",
               cycle_number as "cycleNumber", amount_usdc as "amountUsdc",
               status, tx_hash as "txHash", created_at as "createdAt"`,
    [randomUUID(), circleId, memberId, cycleNumber, amountUsdc, paystackReference]
  );
  return rows[0];
}

/**
 * Record a contribution that may be partial.
 *
 * The full amount expected for the cycle is `fullAmountUsdc`. The member may
 * pay less, but never below 20% of the full amount. When the paid amount is
 * below the full amount the row is stored with `is_partial = true` and the
 * remaining balance is returned so the UI can track and follow up on it.
 *
 * @throws Error when the paid amount is below the 20% minimum or above the full amount.
 */
export async function createPartialContribution(
  circleId: string,
  memberId: string,
  cycleNumber: number,
  fullAmountUsdc: string,
  amountPaidUsdc: string,
  paystackReference: string
): Promise<PartialContributionResult> {
  const full = Number(fullAmountUsdc);
  const paid = Number(amountPaidUsdc);

  if (!Number.isFinite(full) || full <= 0) {
    throw new Error("Invalid full contribution amount");
  }
  if (!Number.isFinite(paid) || paid <= 0) {
    throw new Error("Invalid contribution amount");
  }

  const minimum = full * MIN_PARTIAL_CONTRIBUTION_RATIO;
  if (paid < minimum) {
    throw new Error(
      `Partial contribution must be at least ${Math.round(
        MIN_PARTIAL_CONTRIBUTION_RATIO * 100
      )}% of the full amount`
    );
  }
  if (paid > full) {
    throw new Error("Contribution amount cannot exceed the full amount");
  }

  const isPartial = paid < full;
  const status = isPartial ? PARTIAL_CONTRIBUTION_STATUS : "pending";
  const remaining = Math.max(full - paid, 0);

  const { rows } = await query<Contribution>(
    `INSERT INTO contributions (
       id, circle_id, member_id, cycle_number, amount_usdc,
       amount_paid_usdc, is_partial, status, paystack_reference, created_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
     ON CONFLICT (member_id, cycle_number) DO UPDATE
       SET amount_paid_usdc   = EXCLUDED.amount_paid_usdc,
           is_partial         = EXCLUDED.is_partial,
           status             = EXCLUDED.status,
           paystack_reference = EXCLUDED.paystack_reference
     RETURNING id, circle_id as "circleId", member_id as "memberId",
               cycle_number as "cycleNumber", amount_usdc as "amountUsdc",
               status, tx_hash as "txHash", created_at as "createdAt"`,
    [
      randomUUID(),
      circleId,
      memberId,
      cycleNumber,
      fullAmountUsdc,
      amountPaidUsdc,
      isPartial,
      status,
      paystackReference,
    ]
  );

  logger.info(
    {
      circleId,
      memberId,
      cycleNumber,
      isPartial,
      amountPaidUsdc,
      remainingBalanceUsdc: remaining.toFixed(6),
    },
    "Recorded contribution"
  );

  return {
    contribution: rows[0],
    amountPaidUsdc,
    fullAmountUsdc,
    remainingBalanceUsdc: remaining.toFixed(6),
    isPartial,
    status,
  };
}

/**
 * Return the outstanding partial-contribution balance for a member in a cycle,
 * or null when the member has no partial contribution on record.
 */
export async function getRemainingBalance(
  circleId: string,
  memberId: string,
  cycleNumber: number
): Promise<{
  fullAmountUsdc: string;
  amountPaidUsdc: string;
  remainingBalanceUsdc: string;
  isPartial: boolean;
} | null> {
  const { rows } = await query<{
    fullAmountUsdc: string;
    amountPaidUsdc: string;
    remainingBalanceUsdc: string;
    isPartial: boolean;
  }>(
    `SELECT
       c.amount_usdc AS "fullAmountUsdc",
       COALESCE(c.amount_paid_usdc, c.amount_usdc) AS "amountPaidUsdc",
       GREATEST(
         COALESCE(c.amount_usdc, 0) - COALESCE(c.amount_paid_usdc, c.amount_usdc, 0),
         0
       )::text AS "remainingBalanceUsdc",
       COALESCE(c.is_partial, false) AS "isPartial"
     FROM contributions c
     WHERE c.circle_id = $1
       AND c.member_id = $2
       AND c.cycle_number = $3
     LIMIT 1`,
    [circleId, memberId, cycleNumber]
  );

  return rows[0] ?? null;
}

/**
 * List all members with an outstanding partial-contribution balance in a circle.
 * Used by the admin dashboard to surface balances that need follow-up.
 */
export async function getPartialContributionBalances(
  circleId: string
): Promise<PartialBalanceSummary[]> {
  const { rows } = await query<PartialBalanceSummary>(
    `SELECT
       m.id AS "memberId",
       COALESCE(u.display_name, 'Unknown') AS "memberName",
       c.cycle_number AS "cycleNumber",
       c.amount_usdc AS "fullAmountUsdc",
       COALESCE(c.amount_paid_usdc, c.amount_usdc) AS "amountPaidUsdc",
       GREATEST(
         COALESCE(c.amount_usdc, 0) - COALESCE(c.amount_paid_usdc, c.amount_usdc, 0),
         0
       )::text AS "remainingBalanceUsdc",
       c.status AS "status"
     FROM contributions c
     JOIN members m ON m.id = c.member_id
     JOIN users u ON u.id = m.user_id
     WHERE c.circle_id = $1
       AND COALESCE(c.is_partial, false) = true
       AND COALESCE(c.amount_paid_usdc, c.amount_usdc, 0) < COALESCE(c.amount_usdc, 0)
     ORDER BY c.cycle_number DESC, u.display_name ASC`,
    [circleId]
  );

  return rows;
}

/**
 * Return all members who have no confirmed contribution for the given cycle.
=======
 * Used by the missed-contributions cron to mark defaulters.
 */
export async function getMissedContributions(
  circleId: string,
  cycleNumber: number
): Promise<{ memberId: string; userId: string }[]> {
  const { rows } = await query<{ memberId: string; userId: string }>(
    `SELECT m.id as "memberId", m.user_id as "userId"
     FROM members m
     WHERE m.circle_id = $1
       AND m.status = 'active'
       AND NOT EXISTS (
         SELECT 1 FROM contributions c
         WHERE c.member_id = m.id
           AND c.circle_id = $1
           AND c.cycle_number = $2
           AND c.status = 'confirmed'
       )`,
    [circleId, cycleNumber]
  );
  return rows;
}

/**
 * Check whether a user is a member of a circle (any status).
 */
export async function isCircleMember(
  circleId: string,
  userId: string
): Promise<{ isMember: boolean; isAdmin: boolean }> {
  const { rows } = await query<{ is_member: boolean; is_admin: boolean }>(
    `SELECT
       EXISTS(SELECT 1 FROM members WHERE circle_id = $1 AND user_id = $2) AS is_member,
       EXISTS(SELECT 1 FROM circles WHERE id = $1 AND creator_id = $2)    AS is_admin`,
    [circleId, userId]
  );

  return {
    isMember: rows[0]?.is_member ?? false,
    isAdmin: rows[0]?.is_admin ?? false,
  };
}
