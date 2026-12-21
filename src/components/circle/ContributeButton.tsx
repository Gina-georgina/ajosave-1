"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { Button } from "@/components/ui/Button";
import { track } from "@vercel/analytics";
import { useToast } from "@/components/ui/Toast";
import { useExchangeRate } from "@/hooks/useExchangeRate";
import { usePreventDuplicateSubmit } from "@/hooks/usePreventDuplicateSubmit";
import styles from "./ContributeButton.module.css";

interface Props {
  circleId: string;
  circleName: string;
  amountNgn: number;
  cycleFrequency: string;
  currentCycle: number;
  /** Optimistic: initial contribution count shown before the first API round-trip. */
  initialContributionCount?: number;
  /** Outstanding balance (NGN) from a previous partial contribution in this cycle. */
  remainingBalanceNgn?: number;
}

/** Minimum partial contribution as a fraction of the full cycle amount. */
const MIN_PARTIAL_RATIO = 0.2;

/**
 * Contribution states:
 *  idle        – default, no pending action
 *  confirming  – modal is open, waiting for user confirmation
 *  submitting  – API call in-flight (optimistic: button shows "Processing…")
 *  redirecting – API succeeded, redirecting to Paystack
 *  error       – API call failed, rolled back to idle; toast shown
 */
type ContribState = "idle" | "confirming" | "submitting" | "redirecting" | "error";

const REDIRECT_TIMEOUT_MS = 10_000; // 10 s safety-net before rollback

export function ContributeButton({
  circleId,
  circleName,
  amountNgn,
  cycleFrequency,
  currentCycle,
  initialContributionCount = 0,
  remainingBalanceNgn = 0,
}: Props) {
  const [state, setState] = useState<ContribState>("idle");
  // Partial contribution amount entered by the member (NGN). Empty string = full amount.
  const [partialAmount, setPartialAmount] = useState<string>("");
  const [partialError, setPartialError] = useState<string | null>(null);
  // Balance tracked locally so it updates after a partial payment is accepted.
  const [balanceDueNgn, setBalanceDueNgn] = useState<number>(remainingBalanceNgn);
  useEffect(() => {
    setBalanceDueNgn(remainingBalanceNgn);
  }, [remainingBalanceNgn]);

  const minPartialNgn = Math.ceil(amountNgn * MIN_PARTIAL_RATIO);
  const parsedPartial = partialAmount.trim() === "" ? null : Number(partialAmount);
  const effectiveAmountNgn =
    parsedPartial !== null && Number.isFinite(parsedPartial) && parsedPartial > 0
      ? parsedPartial
      : amountNgn;
  const isPartial = effectiveAmountNgn < amountNgn;
  const newBalanceAfterPayment = Math.max(0, amountNgn - effectiveAmountNgn);
  // Optimistic contribution count — incremented immediately on confirm click,
  // rolled back to `previousCount` if the API returns an error.
  const [contributionCount, setContributionCount] = useState(initialContributionCount);
  const previousCountRef = useRef(initialContributionCount);
  const [feeInfo, setFeeInfo] = useState<{
    authorizationUrl: string;
    platformFee: number;
  } | null>(null);
  const [networkFee, setNetworkFee] = useState<{
    baseFee: number;
    priorityFee: number;
    maxFeeCap: number;
  } | null>(null);
  const [feeError, setFeeError] = useState<string | null>(null);

  const { toast } = useToast();
  const { rate, fetchedAt, loading: rateLoading, error: rateError } = useExchangeRate("NGN");

  // Determine if the fetched rate is stale (older than 5 minutes)
  const isRateStale = (() => {
    if (!fetchedAt) return false;
    const ageMs = Date.now() - new Date(fetchedAt).getTime();
    return ageMs > 5 * 60 * 1000; // 5 min
  })();

  // Guard against setting state on an unmounted component
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Redirect timeout ref — cleared on rollback
  const redirectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearRedirectTimeout = () => {
    if (redirectTimeoutRef.current) {
      clearTimeout(redirectTimeoutRef.current);
      redirectTimeoutRef.current = null;
    }
  };

  // Rollback helper: resets to idle and surfaces the error
  const rollback = useCallback(
    (message: string) => {
      clearRedirectTimeout();
      // Revert optimistic count
      setContributionCount(previousCountRef.current);
      if (mountedRef.current) {
        setState("error");
        const display = message.includes(
          "contribution amount must equal required amount"
        )
          ? `Contribution must be exactly ₦${amountNgn.toLocaleString("en-NG")} — please do not modify the amount.`
          : message;
        toast(display, "error");
        // Return to idle after showing error so the user can try again
        setTimeout(() => {
          if (mountedRef.current) setState("idle");
        }, 300);
      }
    },
    [amountNgn, toast]
  );

  const usdcEquivalent = rate ? (effectiveAmountNgn / rate).toFixed(4) : null;
  const feeEstimate = networkFee
    ? `${networkFee.priorityFee} stroops (${(networkFee.priorityFee / 1e7).toFixed(7)} XLM)`
    : "Fetching current Stellar fee…";

  // Fetch Stellar network fee when the modal opens
  useEffect(() => {
    if (state !== "confirming" || networkFee || feeError) return;

    let isMounted = true;
    fetch("/api/stellar/fee")
      .then((res) => res.json())
      .then((json) => {
        if (!isMounted) return;
        if (json.success) {
          setNetworkFee(json.data);
          setFeeError(null);
        } else {
          throw new Error(json.error || "Unable to load network fee");
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        setFeeError(
          "Unable to fetch current Stellar fee. Using a conservative estimate."
        );
        console.warn("[ContributeButton] fee fetch failed:", err);
      });

    return () => {
      isMounted = false;
    };
  }, [state, networkFee, feeError]);

  // usePreventDuplicateSubmit guards against double-clicks and replay within
  // the same session. The idempotency key is forwarded as a request header so
  // the server can deduplicate concurrent submissions.
  const { isSubmitting: isDuplicateGuarded, handleSubmit: guardedSubmit } =
    usePreventDuplicateSubmit(
      async (idempotencyKey) => {
        // Optimistic update: increment count before the round-trip
        previousCountRef.current = contributionCount;
        setContributionCount((c) => c + 1);
        setState("submitting");

        try {
          const res = await fetch(`/api/circles/${circleId}/contribute`, {
            method: "POST",
            headers: {
              "Idempotency-Key": idempotencyKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(
              isPartial
                ? { amountNgn: effectiveAmountNgn, isPartial: true }
                : {}
            ),
          });
          const json = await res.json();

          if (!json.success) throw new Error(json.error);

          try {
            track("contribution_made", {
              circleId,
              amountNgn: effectiveAmountNgn,
              isPartial,
            });
          } catch {
            /* analytics failure must never block the UX */
          }

          if (isPartial) {
            const serverBalance =
              typeof json.data?.remainingBalanceNgn === "number"
                ? json.data.remainingBalanceNgn
                : newBalanceAfterPayment;
            setBalanceDueNgn(serverBalance);
            if (serverBalance > 0) {
              toast(
                `Partial contribution received. ₦${serverBalance.toLocaleString("en-NG")} balance due.`,
                "info"
              );
            }
          }

          if (!mountedRef.current) return;

          if (json.data.platformFee > 0) {
            setFeeInfo(json.data);
            setState("confirming");
            return;
          }

          setState("redirecting");
          toast("Redirecting to payment…", "info");

          redirectTimeoutRef.current = setTimeout(() => {
            if (mountedRef.current) {
              rollback(
                "Redirect timed out. Please try again or contact support if the issue persists."
              );
            }
          }, REDIRECT_TIMEOUT_MS);

          window.location.href = json.data.authorizationUrl;
        } catch (err) {
          rollback(err instanceof Error ? err.message : "Failed to initiate payment");
          throw err; // re-throw so usePreventDuplicateSubmit can remove the key
        }
      },
      {
        onError: () => {
          /* rollback already handled above */
        },
      }
    );

  const validatePartial = (): boolean => {
    if (parsedPartial === null) {
      setPartialError(null);
      return true;
    }
    if (!Number.isFinite(parsedPartial) || parsedPartial <= 0) {
      setPartialError("Enter a valid amount.");
      return false;
    }
    if (parsedPartial > amountNgn) {
      setPartialError(
        `Amount cannot exceed the full contribution of ₦${amountNgn.toLocaleString("en-NG")}.`
      );
      return false;
    }
    if (parsedPartial < minPartialNgn) {
      setPartialError(
        `Minimum partial contribution is ₦${minPartialNgn.toLocaleString("en-NG")} (20% of the full amount).`
      );
      return false;
    }
    setPartialError(null);
    return true;
  };

  const handleConfirm = () => {
    if (!validatePartial()) return;
    guardedSubmit();
  };

  const handleProceedWithFee = () => {
    if (!feeInfo) return;
    setState("redirecting");
    toast("Redirecting to payment…", "info");

    redirectTimeoutRef.current = setTimeout(() => {
      if (mountedRef.current) {
        rollback(
          "Redirect timed out. Please try again or contact support if the issue persists."
        );
      }
    }, REDIRECT_TIMEOUT_MS);

    window.location.href = feeInfo.authorizationUrl;
  };

  // Fee disclosure panel (shown after API success when platform fee > 0)
  if (feeInfo && state === "confirming") {
    const feeNgn = (feeInfo.platformFee / 100).toFixed(2);
    return (
      <div
        role="region"
        aria-label="Payment fee disclosure"
        style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}
      >
        <p style={{ fontSize: "0.875rem", color: "var(--color-text-muted)" }}>
          A platform fee of <strong>₦{feeNgn}</strong> (0.5%) will be added to
          your contribution.
        </p>
        <Button variant="accent" onClick={handleProceedWithFee}>
          Proceed to Payment
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setFeeInfo(null);
            setState("idle");
          }}
        >
          Cancel
        </Button>
      </div>
    );
  }

  const isSubmitting = state === "submitting" || state === "redirecting" || isDuplicateGuarded;

  return (
    <>
      {/* Inline exchange rate display shown before the modal */}
      <div
        className={styles.rateDisplay}
        aria-live="polite"
        aria-atomic="true"
      >
        {rateLoading ? (
          <span className={styles.rateLoading}>Loading exchange rate…</span>
        ) : rateError ? (
          <span className={styles.rateError} role="alert">
            ⚠ Exchange rate unavailable
          </span>
        ) : rate && usdcEquivalent ? (
          <>
            <span className={styles.rateValue}>
              ≈ {usdcEquivalent} USDC
            </span>
            {isRateStale && (
              <span className={styles.rateStale} role="alert" title={`Rate last fetched at ${fetchedAt}`}>
                ⚠ Rate may be outdated
              </span>
            )}
          </>
        ) : null}
      </div>

      {/* Remaining balance from a prior partial contribution */}
      {balanceDueNgn > 0 && (
        <p
          className={styles.contribCount}
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          Remaining balance: ₦{balanceDueNgn.toLocaleString("en-NG")}
        </p>
      )}

      {/* Optimistic contribution count — increments immediately on submit */}
      {contributionCount > 0 && (
        <p
          className={styles.contribCount}
          aria-live="polite"
          aria-atomic="true"
        >
          {contributionCount} contribution{contributionCount !== 1 ? "s" : ""} this cycle
        </p>
      )}

      {/* Trigger button — disabled while any async action is in-flight */}
      <Button
        variant="accent"
        onClick={() => setState("confirming")}
        disabled={isSubmitting}
        aria-haspopup="dialog"
      >
        {isSubmitting ? (
          <>
            <span className={styles.spinner} aria-hidden="true" />
            {state === "redirecting" ? "Redirecting…" : "Processing…"}
          </>
        ) : (
          "Contribute Now"
        )}
      </Button>

      {/* Confirmation modal */}
      {state === "confirming" && (
        <div
          className={styles.overlay}
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
          // Allow Escape to cancel
          onKeyDown={(e) => {
            if (e.key === "Escape" && !isSubmitting) setState("idle");
          }}
        >
          <div className={styles.modal}>
            <h2 id="confirm-title" className={styles.title}>
              Confirm Contribution
            </h2>

            <dl className={styles.details}>
              <div className={styles.row}>
                <dt>Circle</dt>
                <dd>{circleName}</dd>
              </div>
              <div className={styles.row}>
                <dt>Amount</dt>
                <dd>₦{amountNgn.toLocaleString("en-NG")}</dd>
              </div>
              {balanceDueNgn > 0 && (
                <div className={styles.row}>
                  <dt>Remaining Balance</dt>
                  <dd>₦{balanceDueNgn.toLocaleString("en-NG")}</dd>
                </div>
              )}
              <div className={styles.row}>
                <dt>Pay Now</dt>
                <dd>
                  <label htmlFor="partial-amount" className="sr-only">
                    Contribution amount in Naira
                  </label>
                  <input
                    id="partial-amount"
                    type="number"
                    inputMode="numeric"
                    min={minPartialNgn}
                    max={amountNgn}
                    step={1}
                    value={partialAmount}
                    placeholder={String(amountNgn)}
                    onChange={(e) => {
                      setPartialAmount(e.target.value);
                      setPartialError(null);
                    }}
                    disabled={isSubmitting}
                    aria-invalid={partialError ? true : undefined}
                    aria-describedby={partialError ? "partial-amount-error" : undefined}
                    style={{
                      width: "100%",
                      padding: "0.4rem 0.5rem",
                      borderRadius: "0.375rem",
                      border: "1px solid var(--color-border, #d1d5db)",
                      background: "transparent",
                      color: "inherit",
                    }}
                  />
                  <span
                    style={{
                      display: "block",
                      color: "var(--color-text-muted)",
                      fontSize: "0.8rem",
                      marginTop: "0.25rem",
                    }}
                  >
                    Leave blank to pay the full amount. Minimum partial payment:
                    ₦{minPartialNgn.toLocaleString("en-NG")} (20%).
                  </span>
                  {partialError && (
                    <span
                      id="partial-amount-error"
                      role="alert"
                      style={{
                        display: "block",
                        color: "var(--color-danger, #dc2626)",
                        fontSize: "0.8rem",
                        marginTop: "0.25rem",
                      }}
                    >
                      {partialError}
                    </span>
                  )}
                </dd>
              </div>
              {isPartial && (
                <div className={styles.row}>
                  <dt>Balance After Payment</dt>
                  <dd>₦{newBalanceAfterPayment.toLocaleString("en-NG")}</dd>
                </div>
              )}
              <div className={styles.row}>
                <dt>≈ USDC</dt>
                <dd>
                  {rateLoading ? (
                    "Loading…"
                  ) : rateError ? (
                    <span className={styles.rateError}>Rate unavailable</span>
                  ) : usdcEquivalent ? (
                    <>
                      {usdcEquivalent} USDC
                      {isRateStale && (
                        <span
                          className={styles.rateStale}
                          role="alert"
                          title={`Rate last fetched at ${fetchedAt}`}
                        >
                          {" "}⚠ Stale
                        </span>
                      )}
                    </>
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              <div className={styles.row}>
                <dt>Cycle</dt>
                <dd>
                  Cycle {currentCycle} ({cycleFrequency})
                </dd>
              </div>
              <div className={styles.row}>
                <dt>Network Fee</dt>
                <dd>
                  {networkFee ? (
                    <>
                      {networkFee.priorityFee} stroops (
                      {(networkFee.priorityFee / 1e7).toFixed(7)} XLM)
                      <span
                        style={{
                          display: "block",
                          color: "var(--color-text-muted)",
                          fontSize: "0.8rem",
                        }}
                      >
                        Current base fee {networkFee.baseFee} stroops; capped
                        at {networkFee.maxFeeCap} stroops.
                      </span>
                    </>
                  ) : feeError ? (
                    feeError
                  ) : (
                    feeEstimate
                  )}
                </dd>
              </div>
            </dl>

            <p className={styles.disclaimer}>
              ⚠ Exchange rate is indicative and refreshes every 60 seconds.
              Rates older than 5 minutes are flagged as stale.
              Final USDC amount may vary slightly at settlement.
            </p>

            <div className={styles.actions}>
              <Button
                variant="ghost"
                onClick={() => setState("idle")}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button
                variant="accent"
                onClick={handleConfirm}
                loading={isSubmitting}
                aria-busy={isSubmitting}
              >
                {isSubmitting
                  ? "Processing…"
                  : isPartial
                    ? `Pay ₦${effectiveAmountNgn.toLocaleString("en-NG")} Now`
                    : "Confirm Payment"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Inline processing overlay when submitting (modal already closed) */}
      {isSubmitting && state !== "confirming" && (
        <div
          role="status"
          aria-live="polite"
          aria-label="Processing your contribution…"
          style={{ fontSize: "0.875rem", color: "var(--color-text-muted)", marginTop: "0.5rem" }}
        >
          <span className="sr-only">Processing your contribution, please wait…</span>
        </div>
      )}
    </>
  );
}
