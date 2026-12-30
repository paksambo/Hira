"use client";

import { History } from "lucide-react";
import { Select } from "@/components/ui/select";
import { RoleBadge } from "@/components/internal/internal-charts";
import type { InternalRole } from "@/db/schema";

export interface AuditLogRow {
  readonly id: string;
  readonly actorUserId: string | null;
  readonly actorEmail: string | null;
  readonly actorRole: InternalRole;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string | null;
  readonly summary: string;
  readonly ipAddress: string | null;
  readonly createdAt: string;
}

export function AuditPanel({
  logs,
  actionFilter,
  roleFilter,
  onFilterChange,
}: {
  logs: readonly AuditLogRow[];
  actionFilter: string;
  roleFilter: string;
  onFilterChange: (next: { actionFilter?: string; roleFilter?: string }) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <History
            className="h-4 w-4 text-[var(--hira-ink-muted)]"
            aria-hidden="true"
          />
          <p className="text-xs text-[var(--hira-ink-secondary)]">
            Append-only log of role grants, revocations, opportunity moderations,
            and CSV exports.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Select
            aria-label="Filter by action"
            value={actionFilter}
            onChange={(e) => onFilterChange({ actionFilter: e.target.value })}
            className="min-h-10 w-auto text-xs"
          >
            <option value="ALL">All actions</option>
            <option value="role.assign">role.assign</option>
            <option value="role.update">role.update</option>
            <option value="role.revoke">role.revoke</option>
            <option value="opportunity.moderate">opportunity.moderate</option>
            <option value="export.csv">export.csv</option>
          </Select>

          <Select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => onFilterChange({ roleFilter: e.target.value })}
            className="min-h-10 w-auto text-xs"
          >
            <option value="ALL">All roles</option>
            <option value="OWNER">Owner</option>
            <option value="ADMIN">Admin</option>
            <option value="BUSINESS">Business</option>
            <option value="GROWTH">Growth</option>
            <option value="MARKETING">Marketing</option>
          </Select>
        </div>
      </div>

      <section className="hira-card overflow-hidden rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--hira-border)] bg-[var(--hira-canvas)] text-[11px] font-semibold tracking-wider text-[var(--hira-ink-muted)] uppercase">
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Actor &amp; Role</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Summary</th>
                <th className="px-4 py-3">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--hira-border)]">
              {logs.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-[var(--hira-ink-muted)]"
                  >
                    No audit entries match this filter.
                  </td>
                </tr>
              ) : (
                logs.map((row) => (
                  <tr key={row.id} className="hover:bg-[var(--hira-canvas)]/60">
                    <td className="px-4 py-3 tabular-money whitespace-nowrap text-[var(--hira-ink-muted)]">
                      {new Date(row.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <RoleBadge role={row.actorRole} />
                        <span className="truncate text-[var(--hira-ink)]">
                          {row.actorEmail || row.actorUserId || "System"}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[var(--hira-ink-secondary)]">
                      {row.action}
                    </td>
                    <td className="px-4 py-3 text-[var(--hira-ink)]">
                      {row.summary}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[var(--hira-ink-muted)]">
                      {row.ipAddress || "-"}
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
