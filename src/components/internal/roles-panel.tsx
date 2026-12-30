"use client";

import { useState } from "react";
import { KeyRound, ShieldCheck, UserPlus } from "lucide-react";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { RoleBadge } from "@/components/internal/internal-charts";
import type { InternalMemberStatus, InternalRole } from "@/db/schema";
import { INTERNAL_ROLE_DEFINITIONS } from "@/lib/internal-rbac";
import { formatShortWallet } from "@/lib/privy-wallet";

export interface InternalMemberRow {
  readonly id: string;
  readonly userId: string | null;
  readonly displayName: string | null;
  readonly email: string | null;
  readonly walletAddress: string | null;
  readonly role: InternalRole;
  readonly status: InternalMemberStatus;
  readonly notes: string | null;
  readonly assignedByLabel: string | null;
  readonly canManage: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface RolesPayload {
  readonly manageableRoles: readonly InternalRole[];
  readonly bootstrapOwners: ReadonlyArray<{
    readonly kind: "email" | "wallet" | "privy_id";
    readonly identifier: string;
  }>;
  readonly members: readonly InternalMemberRow[];
}

export function RolesPanel({
  data,
  currentUserRole,
  onAssignRole,
  onUpdateMember,
}: {
  data: RolesPayload;
  currentUserRole: InternalRole;
  onAssignRole: (payload: {
    email?: string;
    walletAddress?: string;
    role: InternalRole;
    notes?: string;
  }) => Promise<void>;
  onUpdateMember: (
    memberId: string,
    payload: { role?: InternalRole; status?: InternalMemberStatus }
  ) => Promise<void>;
}) {
  const [email, setEmail] = useState("");
  const [walletAddress, setWalletAddress] = useState("");
  const [role, setRole] = useState<InternalRole>(
    data.manageableRoles[0] ?? "MARKETING"
  );
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  async function handleAssign(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);
    if (!email.trim() && !walletAddress.trim()) {
      setFeedback({
        kind: "error",
        text: "Provide at least an email or a 0x wallet address.",
      });
      return;
    }

    setSubmitting(true);
    try {
      await onAssignRole({
        email: email.trim() || undefined,
        walletAddress: walletAddress.trim() || undefined,
        role,
        notes: notes.trim() || undefined,
      });
      setEmail("");
      setWalletAddress("");
      setNotes("");
      setFeedback({
        kind: "ok",
        text: `Role ${role} assigned and logged to audit trail.`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to assign role.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMemberChange(
    memberId: string,
    patch: { role?: InternalRole; status?: InternalMemberStatus }
  ) {
    setBusyId(memberId);
    setFeedback(null);
    try {
      await onUpdateMember(memberId, patch);
      setFeedback({ kind: "ok", text: "Member access updated." });
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to update member.",
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      {data.manageableRoles.length > 0 ? (
        <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-[var(--hira-ink)]">
                Grant internal access
              </h3>
              <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
                {currentUserRole === "OWNER"
                  ? "Owners can assign any internal role (Owner, Admin, Business, Growth, Marketing)."
                  : "Admins can manage team roles (Marketing, Business, Growth). Owner and Admin changes require Owner scope."}
              </p>
            </div>
            <UserPlus
              className="h-4 w-4 shrink-0 text-[var(--hira-ink-muted)]"
              aria-hidden="true"
            />
          </div>

          <form
            onSubmit={handleAssign}
            className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-4"
          >
            <div className="space-y-1">
              <label
                htmlFor="role-email"
                className="text-xs font-medium text-[var(--hira-ink)]"
              >
                Email address
              </label>
              <Input
                id="role-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="teammate@company.com"
                className="min-h-11 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="role-wallet"
                className="text-xs font-medium text-[var(--hira-ink)]"
              >
                Wallet address (optional)
              </label>
              <Input
                id="role-wallet"
                value={walletAddress}
                onChange={(e) => setWalletAddress(e.target.value)}
                placeholder="0x..."
                className="min-h-11 font-mono text-xs"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="role-select"
                className="text-xs font-medium text-[var(--hira-ink)]"
              >
                Internal role
              </label>
              <Select
                id="role-select"
                value={role}
                onChange={(e) => setRole(e.target.value as InternalRole)}
                className="min-h-11 text-sm"
              >
                {data.manageableRoles.map((r) => (
                  <option key={r} value={r}>
                    {INTERNAL_ROLE_DEFINITIONS[r].label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="role-notes"
                className="text-xs font-medium text-[var(--hira-ink)]"
              >
                Note (optional)
              </label>
              <Input
                id="role-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Q4 Growth lead"
                className="min-h-11 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 md:col-span-2 lg:col-span-4">
              <p className="text-xs text-[var(--hira-ink-muted)]">
                Scope: {INTERNAL_ROLE_DEFINITIONS[role].shortDescription}
              </p>
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting ? "Assigning..." : "Grant role"}
              </Button>
            </div>
          </form>

          {feedback ? (
            <p
              className={
                feedback.kind === "ok"
                  ? "mt-3 text-xs font-medium text-[var(--hira-accent-text)]"
                  : "mt-3 text-xs font-medium text-[var(--hira-danger-text)]"
              }
            >
              {feedback.text}
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-[var(--hira-ink)]">
              Role scope reference
            </h3>
            <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
              Strict server-side permission boundaries enforced across every
              internal API endpoint.
            </p>
          </div>
          <ShieldCheck
            className="h-4 w-4 shrink-0 text-[var(--hira-ink-muted)]"
            aria-hidden="true"
          />
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {(
            ["OWNER", "ADMIN", "BUSINESS", "GROWTH", "MARKETING"] as const
          ).map((r) => {
            const def = INTERNAL_ROLE_DEFINITIONS[r];
            return (
              <div
                key={r}
                className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3"
              >
                <RoleBadge role={r} />
                <p className="mt-2 text-xs text-[var(--hira-ink-secondary)]">
                  {def.shortDescription}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {data.bootstrapOwners.length > 0 ? (
        <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5">
          <div className="flex items-center gap-2">
            <KeyRound
              className="h-4 w-4 text-[var(--hira-accent-text)]"
              aria-hidden="true"
            />
            <h3 className="font-display text-sm font-semibold text-[var(--hira-ink)]">
              Environment bootstrap owners
            </h3>
          </div>
          <p className="mt-0.5 text-xs text-[var(--hira-ink-muted)]">
            Configured via server environment variables. Read-only here to
            prevent accidental lockout.
          </p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {data.bootstrapOwners.map((entry) => (
              <li
                key={`${entry.kind}:${entry.identifier}`}
                className="inline-flex items-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3 py-1.5 text-xs"
              >
                <RoleBadge role="OWNER" />
                <span className="font-mono text-[11px] text-[var(--hira-ink)]">
                  {entry.kind === "wallet"
                    ? formatShortWallet(entry.identifier)
                    : entry.identifier}
                </span>
                <span className="text-[11px] text-[var(--hira-ink-muted)]">
                  ({entry.kind})
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="hira-card overflow-hidden rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)]">
        <div className="border-b border-[var(--hira-border)] px-5 py-4">
          <h3 className="font-display text-sm font-semibold text-[var(--hira-ink)]">
            Database role roster ({data.members.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--hira-border)] bg-[var(--hira-canvas)] text-[11px] font-semibold tracking-wider text-[var(--hira-ink-muted)] uppercase">
                <th className="px-4 py-3">Member</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Notes / Assigned by</th>
                <th className="px-4 py-3 text-right">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--hira-border)]">
              {data.members.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-[var(--hira-ink-muted)]"
                  >
                    No database team members assigned yet. Use the form above to
                    invite teammates.
                  </td>
                </tr>
              ) : (
                data.members.map((m) => (
                  <tr key={m.id} className="hover:bg-[var(--hira-canvas)]/60">
                    <td className="px-4 py-3">
                      <p className="font-medium text-[var(--hira-ink)]">
                        {m.displayName || m.email || formatShortWallet(m.walletAddress ?? "")}
                      </p>
                      <p className="font-mono text-[11px] text-[var(--hira-ink-muted)]">
                        {m.email ? `${m.email} ` : ""}
                        {m.walletAddress
                          ? `· ${formatShortWallet(m.walletAddress)}`
                          : ""}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      {m.canManage ? (
                        <Select
                          aria-label={`Change role for ${m.email ?? m.id}`}
                          value={m.role}
                          disabled={busyId === m.id}
                          onChange={(e) =>
                            void handleMemberChange(m.id, {
                              role: e.target.value as InternalRole,
                            })
                          }
                          className="min-h-9 w-auto text-xs"
                        >
                          {data.manageableRoles.map((r) => (
                            <option key={r} value={r}>
                              {INTERNAL_ROLE_DEFINITIONS[r].label}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <RoleBadge role={m.role} />
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        tone={m.status === "ACTIVE" ? "paid" : "error"}
                      >
                        {m.status}
                      </StatusBadge>
                    </td>
                    <td className="px-4 py-3 text-[var(--hira-ink-secondary)]">
                      <p>{m.notes || "-"}</p>
                      {m.assignedByLabel ? (
                        <p className="text-[11px] text-[var(--hira-ink-muted)]">
                          by {m.assignedByLabel}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {m.canManage ? (
                        m.status === "ACTIVE" ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busyId === m.id}
                            onClick={() =>
                              void handleMemberChange(m.id, {
                                status: "REVOKED",
                              })
                            }
                          >
                            Revoke
                          </Button>
                        ) : (
                          <Button
                            variant="emerald"
                            size="sm"
                            disabled={busyId === m.id}
                            onClick={() =>
                              void handleMemberChange(m.id, {
                                status: "ACTIVE",
                              })
                            }
                          >
                            Restore
                          </Button>
                        )
                      ) : (
                        <span className="text-[11px] text-[var(--hira-ink-muted)]">
                          Owner only
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
