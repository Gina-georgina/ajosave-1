"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { useCircleInvalidation } from "@/lib/queryInvalidation";

interface EarlyExitRequest {
  id: string;
  status: "pending" | "approved" | "denied" | "cancelled" | "expired";
  expiresAt?: string;
}

interface EarlyExitButtonProps {
  circleId: string;
  initialRequest?: EarlyExitRequest | null;
}

const EXPIRY_HOURS = 48;

function formatExpiry(expiresAt?: string): string | null {
  if (!expiresAt) return null;
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString();
}

export function EarlyExitButton({ circleId, initialRequest = null }: EarlyExitButtonProps) {
  const router = useRouter();
  const { invalidateCircle } = useCircleInvalidation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [request, setRequest] = useState<EarlyExitRequest | null>(initialRequest);
  const [showConfirm, setShowConfirm] = useState(false);

  const handleRequest = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/circles/${circleId}/early-exit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to submit exit request");
      setRequest(
        data.request ?? {
          id: data.requestId ?? "",
          status: "pending",
          expiresAt: data.expiresAt,
        }
      );
      setShowConfirm(false);
      invalidateCircle(circleId);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = async () => {
    if (!request) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/circles/${circleId}/early-exit`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to cancel exit request");
      setRequest({ ...request, status: "cancelled" });
      invalidateCircle(circleId);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
    } finally {
      setLoading(false);
    }
  };

  if (request?.status === "pending") {
    const expiryLabel = formatExpiry(request.expiresAt);
    return (
      <div style={{ border: "1px solid var(--color-warning, #f59e0b)", borderRadius: "var(--radius-md)", padding: "var(--space-4)", background: "rgba(245,158,11,0.08)" }}>
        <p style={{ fontSize: "var(--text-sm)", marginBottom: "var(--space-2)" }}>
          ⏳ Early exit request pending admin approval.
        </p>
        <p style={{ fontSize: "var(--text-xs)", color: "var(--color-text-secondary)", marginBottom: "var(--space-3)" }}>
          {expiryLabel
            ? `This request expires on ${expiryLabel} (${EXPIRY_HOURS} h) and will be auto-cancelled.`
            : `This request expires after ${EXPIRY_HOURS} h and will be auto-cancelled.`}
        </p>
        {error && <p style={{ color: "var(--color-error)", fontSize: "var(--text-sm)", marginBottom: "var(--space-2)" }}>{error}</p>}
        <Button size="sm" variant="ghost" onClick={handleCancel} loading={loading}>
          Cancel Request
        </Button>
      </div>
    );
  }

  if (request?.status === "approved") {
    return (
      <p style={{ color: "var(--color-success)", fontSize: "var(--text-sm)" }}>
        ✓ Your early exit request was approved. The exit and penalty have been processed.
      </p>
    );
  }

  if (request?.status === "denied") {
    return (
      <p style={{ color: "var(--color-error)", fontSize: "var(--text-sm)" }}>
        Your early exit request was denied. You remain an active member of this circle.
      </p>
    );
  }

  if (request?.status === "expired") {
    return (
      <p style={{ color: "var(--color-text-secondary)", fontSize: "var(--text-sm)" }}>
        Your early exit request expired after {EXPIRY_HOURS} h without admin approval and was auto-cancelled. You can submit a new request.
      </p>
    );
  }

  if (request?.status === "cancelled") {
    return (
      <p style={{ color: "var(--color-text-secondary)", fontSize: "var(--text-sm)" }}>
        Your early exit request was cancelled. You remain an active member of this circle.
      </p>
    );
  }

  return (
    <div>
      {!showConfirm ? (
        <Button variant="ghost" size="sm" onClick={() => setShowConfirm(true)}>
          Request Early Exit
        </Button>
      ) : (
        <div style={{ border: "1px solid var(--color-warning, #f59e0b)", borderRadius: "var(--radius-md)", padding: "var(--space-4)", background: "rgba(245,158,11,0.08)" }}>
          <p style={{ fontSize: "var(--text-sm)", marginBottom: "var(--space-3)" }}>
            <strong>Warning:</strong> Your request will be sent to an admin for approval. If approved, a 10% penalty will be deducted from your total contributions and the remaining balance will be refunded to your Stellar wallet. The circle will continue with remaining members. Requests expire after {EXPIRY_HOURS} h if not reviewed.
          </p>
          {error && <p style={{ color: "var(--color-error)", fontSize: "var(--text-sm)", marginBottom: "var(--space-2)" }}>{error}</p>}
          <div style={{ display: "flex", gap: "var(--space-2)" }}>
            <Button size="sm" variant="accent" onClick={handleRequest} loading={loading}>
              Submit Request
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowConfirm(false)} disabled={loading}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
