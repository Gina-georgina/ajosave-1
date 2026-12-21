"use client";

import { useState, useEffect, useCallback, lazy, Suspense } from "react";
import type { AdminCircleRow, AdminPayoutRow } from "@/server/services/admin.service";
import type { Dispute } from "@/types";
import type { SupportTicketSlaRow } from "@/server/services/support.service";
import { DisputeList } from "./DisputeList";
import { ConnectionStatus } from "@/components/ui/ConnectionStatus";
import { usePolling } from "@/hooks/usePolling";
import styles from "./admin.module.css";

const LazyCirclesTable = lazy(() => import("./CirclesTable").then((mod) => ({ default: mod.CirclesTable })));
const LazyPayoutsTable = lazy(() => import("./PayoutsTable").then((mod) => ({ default: mod.PayoutsTable })));
const LazyAnalyticsDashboard = lazy(() => import("./AnalyticsDashboard").then((mod) => ({ default: mod.AnalyticsDashboard })));

type Tab = "circles" | "payouts" | "disputes" | "support" | "users" | "analytics" | "early-exit" | "partials";

interface EarlyExitRequestRow {
  id: string;
  circleId: string;
  circleName?: string;
  memberId: string;
  memberName?: string;
  reason?: string | null;
  status: string;
  expiresAt?: string | null;
  createdAt: string;
}

interface PartialContributionRow {
  id: string;
  circleId: string;
  circleName?: string;
  memberId: string;
  memberName?: string;
  fullAmount: string;
  paidAmount: string;
  remainingBalance: string;
  status: string;
}

interface PlatformStats {
  totalCircles: number;
  activeCircles: number;
  totalUsers: number;
  totalSavedUsdc: string;
  openDisputes: number;
}

interface AdminUser {
  id: string;
  displayName: string;
  phone: string;
  email: string | null;
  role: string;
  reputationScore: number;
  createdAt: string;
}

export function AdminDashboard() {
  const [tab, setTab] = useState<Tab>("circles");
  const [circles, setCircles] = useState<AdminCircleRow[]>([]);
  const [payouts, setPayouts] = useState<AdminPayoutRow[]>([]);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [tickets, setTickets] = useState<SupportTicketSlaRow[]>([]);
  const [earlyExitRequests, setEarlyExitRequests] = useState<EarlyExitRequestRow[]>([]);
  const [partialContributions, setPartialContributions] = useState<PartialContributionRow[]>([]);
  const [actionPendingId, setActionPendingId] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState("");
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);
  const [newItemsCount, setNewItemsCount] = useState(0);

  // Fetch functions
  const fetchCircles = useCallback(async () => {
    const res = await fetch("/api/admin/circles");
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    return json.data as AdminCircleRow[];
  }, []);

  const fetchPayouts = useCallback(async () => {
    const res = await fetch("/api/admin/payouts");
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    return json.data as AdminPayoutRow[];
  }, []);

  const fetchDisputes = useCallback(async () => {
    const res = await fetch("/api/admin/disputes");
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    return json.data as Dispute[];
  }, []);

  const fetchTickets = useCallback(async () => {
    const res = await fetch("/api/v1/admin/support/sla");
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    return json.data as SupportTicketSlaRow[];
  }, []);

  const fetchStats = useCallback(async () => {
    const res = await fetch("/api/admin/stats");
    const json = await res.json();
    if (json.success) setStats(json.data);
  }, []);

  const fetchUsers = useCallback(async (search: string) => {
    const url = search ? `/api/admin/users?search=${encodeURIComponent(search)}` : "/api/admin/users";
    const res = await fetch(url);
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    return json.data as AdminUser[];
  }, []);

  const fetchEarlyExitRequests = useCallback(async () => {
    const res = await fetch("/api/admin/early-exit-requests");
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    return json.data as EarlyExitRequestRow[];
  }, []);

  const fetchPartialContributions = useCallback(async () => {
    const res = await fetch("/api/admin/partial-contributions");
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    return json.data as PartialContributionRow[];
  }, []);

  const handleEarlyExitAction = useCallback(async (id: string, action: "approve" | "deny") => {
    setActionPendingId(id);
    try {
      const res = await fetch(`/api/admin/early-exit-requests/${encodeURIComponent(id)}/${action}`, {
        method: "POST",
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      setEarlyExitRequests((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update early exit request");
    } finally {
      setActionPendingId(null);
    }
  }, []);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  // Polling for circles
  const { isConnected: circlesConnected, error: circlesError } = usePolling({
    fetchFn: fetchCircles,
    interval: 5000,
    enabled: tab === "circles",
    onSuccess: (data) => {
      const prevCount = circles.length;
      if (prevCount > 0 && data.length > prevCount) {
        setNewItemsCount(data.length - prevCount);
        setTimeout(() => setNewItemsCount(0), 3000);
      }
      setCircles(data);
      setLastUpdate(new Date());
      setLoading(false);
    },
    onError: (err) => { setError(err.message); setLoading(false); },
  });

  // Polling for payouts
  const { isConnected: payoutsConnected, error: payoutsError } = usePolling({
    fetchFn: fetchPayouts,
    interval: 5000,
    enabled: tab === "payouts",
    onSuccess: (data) => {
      const prevCount = payouts.length;
      if (prevCount > 0 && data.length > prevCount) {
        setNewItemsCount(data.length - prevCount);
        setTimeout(() => setNewItemsCount(0), 3000);
      }
      setPayouts(data);
      setLastUpdate(new Date());
      setLoading(false);
    },
    onError: (err) => { setError(err.message); setLoading(false); },
  });

  // Polling for disputes
  const { isConnected: disputesConnected, error: disputesError } = usePolling({
    fetchFn: fetchDisputes,
    interval: 10000,
    enabled: tab === "disputes",
    onSuccess: (data) => {
      setDisputes(data);
      setLastUpdate(new Date());
      setLoading(false);
    },
    onError: (err) => { setError(err.message); setLoading(false); },
  });

  // Polling for support tickets (SLA status)
  const { isConnected: supportConnected, error: supportError } = usePolling({
    fetchFn: fetchTickets,
    interval: 30000,
    enabled: tab === "support",
    onSuccess: (data) => {
      setTickets(data);
      setLastUpdate(new Date());
      setLoading(false);
    },
    onError: (err) => { setError(err.message); setLoading(false); },
  });

  // Polling for early exit requests
  const { isConnected: earlyExitConnected, error: earlyExitError } = usePolling({
    fetchFn: fetchEarlyExitRequests,
    interval: 10000,
    enabled: tab === "early-exit",
    onSuccess: (data) => {
      setEarlyExitRequests(data);
      setLastUpdate(new Date());
      setLoading(false);
    },
    onError: (err) => { setError(err.message); setLoading(false); },
  });

  // Polling for partial contribution balances
  const { isConnected: partialsConnected, error: partialsError } = usePolling({
    fetchFn: fetchPartialContributions,
    interval: 15000,
    enabled: tab === "partials",
    onSuccess: (data) => {
      setPartialContributions(data);
      setLastUpdate(new Date());
      setLoading(false);
    },
    onError: (err) => { setError(err.message); setLoading(false); },
  });

  // Load users when tab switches to users
  useEffect(() => {
    if (tab !== "users") return;
    setLoading(true);
    fetchUsers(userSearch)
      .then((data) => {
        setUsers(data);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, [tab, userSearch, fetchUsers]);

  const isConnected =
    tab === "circles" ? circlesConnected :
    tab === "payouts" ? payoutsConnected :
    tab === "disputes" ? disputesConnected :
    tab === "support" ? supportConnected :
    tab === "early-exit" ? earlyExitConnected :
    tab === "partials" ? partialsConnected : true;

  const currentError =
    tab === "circles" ? circlesError :
    tab === "payouts" ? payoutsError :
    tab === "disputes" ? disputesError :
    tab === "support" ? supportError :
    tab === "early-exit" ? earlyExitError :
    tab === "partials" ? partialsError : null;

  useEffect(() => {
    if (currentError) {
      setError(currentError.message);
    } else {
      setError(null);
    }
  }, [currentError]);

  return (
    <div className={styles.adminContainer}>
      {/* Platform Stats */}
      {stats && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "var(--space-4)", marginBottom: "var(--space-8)" }}>
          {[
            { label: "Total Circles", value: stats.totalCircles },
            { label: "Active Circles", value: stats.activeCircles },
            { label: "Total Users", value: stats.totalUsers },
            { label: "Total Saved (USDC)", value: parseFloat(stats.totalSavedUsdc).toFixed(2) },
            { label: "Open Disputes", value: stats.openDisputes },
          ].map(({ label, value }) => (
            <div key={label} className="card" style={{ textAlign: "center", padding: "var(--space-4)" }}>
              <div style={{ fontSize: "var(--text-2xl)", fontWeight: "var(--font-bold)", color: "var(--color-brand-primary)" }}>{value}</div>
              <div style={{ fontSize: "var(--text-xs)", color: "var(--color-text-secondary)", marginTop: "var(--space-1)" }}>{label}</div>
            </div>
          ))}
        </div>
      )}

      <div className={styles.topBar}>
        <div className={styles.tabs} role="tablist" aria-label="Admin sections">
          {(["circles", "payouts", "disputes", "support", "early-exit", "partials", "users", "analytics"] as Tab[]).map((t) => (
            <button
              key={t}
              className={styles.tab}
              role="tab"
              aria-selected={tab === t}
              onClick={() => { setTab(t); setLoading(true); setError(null); }}
            >
              {t === "circles" ? `Circles (${circles.length})` :
               t === "payouts" ? `Payouts (${payouts.length})` :
               t === "disputes" ? `Disputes (${disputes.length})` :
               t === "support" ? `Support (${tickets.filter((x) => x.slaStatus === "breached").length} breached)` :
               t === "early-exit" ? `Early Exits (${earlyExitRequests.length})` :
               t === "partials" ? `Partial Balances (${partialContributions.length})` :
               t === "users" ? "Users" :
               "Analytics"}
            </button>
          ))}
        </div>
        <ConnectionStatus isConnected={isConnected} lastUpdate={lastUpdate || undefined} />
      </div>

      {newItemsCount > 0 && (
        <div className={styles.newItemsBanner} role="status" aria-live="polite">
          🎉 {newItemsCount} new {tab === "circles" ? "circle" : "payout"}
          {newItemsCount !== 1 ? "s" : ""} added!
        </div>
      )}

      {error && <div className={styles.error} role="alert">{error}</div>}

      <div className={styles.tableCard}>
        {loading && circles.length === 0 && payouts.length === 0 && disputes.length === 0 && users.length === 0 ? (
          <div className={styles.loadingState}>
            <div className="btn-spinner" />
            <span>Loading admin data...</span>
          </div>
        ) : tab === "analytics" ? (
          <Suspense fallback={<div className={styles.loadingState}><div className="btn-spinner" /><span>Loading analytics...</span></div>}>
            <LazyAnalyticsDashboard />
          </Suspense>
        ) : tab === "circles" ? (
          <Suspense fallback={<div className={styles.loadingState}><div className="btn-spinner" /><span>Loading circles...</span></div>}>
            <LazyCirclesTable circles={circles} />
          </Suspense>
        ) : tab === "payouts" ? (
          <Suspense fallback={<div className={styles.loadingState}><div className="btn-spinner" /><span>Loading payouts...</span></div>}>
            <LazyPayoutsTable payouts={payouts} />
          </Suspense>
        ) : tab === "disputes" ? (
          <DisputeList disputes={disputes} />
        ) : tab === "early-exit" ? (
          <div role="tabpanel" className={styles.tableContainer}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Circle</th>
                  <th>Member</th>
                  <th>Reason</th>
                  <th>Requested</th>
                  <th>Expires</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {earlyExitRequests.map((r) => (
                  <tr key={r.id}>
                    <td>{r.circleName ?? r.circleId}</td>
                    <td>{r.memberName ?? r.memberId}</td>
                    <td>{r.reason ?? "—"}</td>
                    <td>{new Date(r.createdAt).toLocaleString()}</td>
                    <td>{r.expiresAt ? new Date(r.expiresAt).toLocaleString() : "—"}</td>
                    <td>
                      <button
                        type="button"
                        disabled={actionPendingId === r.id}
                        onClick={() => handleEarlyExitAction(r.id, "approve")}
                      >
                        Approve
                      </button>{" "}
                      <button
                        type="button"
                        disabled={actionPendingId === r.id}
                        onClick={() => handleEarlyExitAction(r.id, "deny")}
                      >
                        Deny
                      </button>
                    </td>
                  </tr>
                ))}
                {earlyExitRequests.length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--color-text-secondary)" }}>No pending early exit requests.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        ) : tab === "partials" ? (
          <div role="tabpanel" className={styles.tableContainer}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Circle</th>
                  <th>Member</th>
                  <th>Full Amount</th>
                  <th>Paid</th>
                  <th>Remaining Balance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {partialContributions.map((p) => (
                  <tr key={p.id}>
                    <td>{p.circleName ?? p.circleId}</td>
                    <td>{p.memberName ?? p.memberId}</td>
                    <td>{p.fullAmount}</td>
                    <td>{p.paidAmount}</td>
                    <td>{p.remainingBalance}</td>
                    <td>{p.status}</td>
                  </tr>
                ))}
                {partialContributions.length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--color-text-secondary)" }}>No partial contribution balances.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        ) : tab === "support" ? (
          <div role="tabpanel" className={styles.tableContainer}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Priority</th>
                  <th>Subject</th>
                  <th>Status</th>
                  <th>Assigned to</th>
                  <th>SLA due</th>
                  <th>SLA</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map((t) => (
                  <tr key={t.id}>
                    <td>{t.priority}</td>
                    <td>{t.subject}</td>
                    <td>{t.status}</td>
                    <td>{t.assignedTo ?? "Unassigned"}</td>
                    <td>{t.slaDueAt ? new Date(t.slaDueAt).toLocaleString() : "—"}</td>
                    <td>{t.slaStatus.replace("_", " ")}</td>
                  </tr>
                ))}
                {tickets.length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--color-text-secondary)" }}>No support tickets.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div role="tabpanel">
            <div style={{ marginBottom: "var(--space-4)" }}>
              <input
                type="search"
                placeholder="Search by name, phone, or email…"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                style={{ padding: "var(--space-3)", border: "1px solid var(--color-border)", borderRadius: "var(--radius-md)", width: "100%", maxWidth: 400, background: "var(--color-bg)", color: "var(--color-text-primary)", fontSize: "var(--text-sm)" }}
              />
            </div>
            <div className={styles.tableContainer}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Phone</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Reputation</th>
                    <th>Joined</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>{u.displayName}</td>
                      <td>{u.phone}</td>
                      <td>{u.email ?? "—"}</td>
                      <td>{u.role}</td>
                      <td>{u.reputationScore}</td>
                      <td>{new Date(u.createdAt).toLocaleDateString()}</td>
                    </tr>
                  ))}
                  {users.length === 0 && (
                    <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--color-text-secondary)" }}>No users found.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
