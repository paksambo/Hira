import type { InternalRole } from "@/db/schema";

export const INTERNAL_METRICS_DOMAINS = [
  "overview",
  "operations",
  "business",
  "growth",
  "marketing",
] as const;

export type InternalMetricsDomain = (typeof INTERNAL_METRICS_DOMAINS)[number];

export const INTERNAL_TABS = [
  "overview",
  "operations",
  "business",
  "growth",
  "marketing",
  "roles",
  "audit",
] as const;

export type InternalTab = (typeof INTERNAL_TABS)[number];

export const INTERNAL_TIME_RANGES = ["7d", "30d", "90d", "all"] as const;
export type InternalTimeRange = (typeof INTERNAL_TIME_RANGES)[number];

export const INTERNAL_SCOPES = [
  "domain:overview",
  "domain:operations",
  "domain:business",
  "domain:growth",
  "domain:marketing",
  "domain:audit",
  "action:roles.read",
  "action:roles.manage_all",
  "action:roles.manage_team",
  "action:opportunities.moderate",
  "action:export.csv",
] as const;

export type InternalScope = (typeof INTERNAL_SCOPES)[number];

export interface InternalRoleDefinition {
  readonly role: InternalRole;
  readonly label: string;
  readonly shortDescription: string;
  readonly defaultTab: InternalTab;
  readonly scopes: readonly InternalScope[];
  readonly allowedDomains: readonly InternalMetricsDomain[];
  readonly allowedTabs: readonly InternalTab[];
  readonly manageableRoles: readonly InternalRole[];
  readonly piiAllowed: boolean;
}

export const INTERNAL_ROLE_DEFINITIONS: Record<
  InternalRole,
  InternalRoleDefinition
> = {
  OWNER: {
    role: "OWNER",
    label: "Owner",
    shortDescription:
      "Full platform visibility, revenue & ops control, audit trail, and full role administration.",
    defaultTab: "overview",
    scopes: [
      "domain:overview",
      "domain:operations",
      "domain:business",
      "domain:growth",
      "domain:marketing",
      "domain:audit",
      "action:roles.read",
      "action:roles.manage_all",
      "action:opportunities.moderate",
      "action:export.csv",
    ],
    allowedDomains: [
      "overview",
      "operations",
      "business",
      "growth",
      "marketing",
    ],
    allowedTabs: [
      "overview",
      "operations",
      "business",
      "growth",
      "marketing",
      "roles",
      "audit",
    ],
    manageableRoles: ["OWNER", "ADMIN", "MARKETING", "BUSINESS", "GROWTH"],
    piiAllowed: true,
  },
  ADMIN: {
    role: "ADMIN",
    label: "Admin",
    shortDescription:
      "Operations monitoring, opportunity moderation, payment health, audit logs, and team role management.",
    defaultTab: "operations",
    scopes: [
      "domain:operations",
      "domain:audit",
      "action:roles.read",
      "action:roles.manage_team",
      "action:opportunities.moderate",
      "action:export.csv",
    ],
    allowedDomains: ["operations"],
    allowedTabs: ["operations", "roles", "audit"],
    manageableRoles: ["MARKETING", "BUSINESS", "GROWTH"],
    piiAllowed: true,
  },
  BUSINESS: {
    role: "BUSINESS",
    label: "Business",
    shortDescription:
      "GMV, 0.3% swap/bridge fee revenue, chain & token volume breakdown, and invoice economics.",
    defaultTab: "business",
    scopes: ["domain:business", "action:export.csv"],
    allowedDomains: ["business"],
    allowedTabs: ["business"],
    manageableRoles: [],
    piiAllowed: false,
  },
  GROWTH: {
    role: "GROWTH",
    label: "Growth",
    shortDescription:
      "Activation funnel, weekly cohorts, bounty & contract conversion rates, and Agent/Telegram adoption.",
    defaultTab: "growth",
    scopes: ["domain:growth", "action:export.csv"],
    allowedDomains: ["growth"],
    allowedTabs: ["growth"],
    manageableRoles: [],
    piiAllowed: false,
  },
  MARKETING: {
    role: "MARKETING",
    label: "Marketing",
    shortDescription:
      "PII-free acquisition velocity, opportunity supply channels, category mix, and demand tags.",
    defaultTab: "marketing",
    scopes: ["domain:marketing", "action:export.csv"],
    allowedDomains: ["marketing"],
    allowedTabs: ["marketing"],
    manageableRoles: [],
    piiAllowed: false,
  },
};

export const DOMAIN_REQUIRED_SCOPE: Record<
  InternalMetricsDomain,
  InternalScope
> = {
  overview: "domain:overview",
  operations: "domain:operations",
  business: "domain:business",
  growth: "domain:growth",
  marketing: "domain:marketing",
};

export function normalizeInternalRoleInput(
  raw: string | null | undefined
): InternalRole | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase();
  if (cleaned === "BUSSINESS") return "BUSINESS";
  if (
    cleaned === "OWNER" ||
    cleaned === "ADMIN" ||
    cleaned === "MARKETING" ||
    cleaned === "BUSINESS" ||
    cleaned === "GROWTH"
  ) {
    return cleaned;
  }
  return null;
}

export function getRoleDefinition(role: InternalRole): InternalRoleDefinition {
  return INTERNAL_ROLE_DEFINITIONS[role];
}

export function hasInternalScope(
  role: InternalRole,
  scope: InternalScope
): boolean {
  return INTERNAL_ROLE_DEFINITIONS[role].scopes.includes(scope);
}

export function hasAnyInternalScope(
  role: InternalRole,
  scopes: readonly InternalScope[]
): boolean {
  return scopes.some((scope) => hasInternalScope(role, scope));
}

export function canAccessMetricsDomain(
  role: InternalRole,
  domain: InternalMetricsDomain
): boolean {
  return hasInternalScope(role, DOMAIN_REQUIRED_SCOPE[domain]);
}

export function canManageTargetRole(
  actorRole: InternalRole,
  targetRole: InternalRole
): boolean {
  return INTERNAL_ROLE_DEFINITIONS[actorRole].manageableRoles.includes(
    targetRole
  );
}

export function parseMetricsDomain(
  raw: string | null | undefined
): InternalMetricsDomain | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase();
  if (
    cleaned === "overview" ||
    cleaned === "operations" ||
    cleaned === "business" ||
    cleaned === "growth" ||
    cleaned === "marketing"
  ) {
    return cleaned;
  }
  return null;
}

export function parseTimeRange(
  raw: string | null | undefined
): InternalTimeRange {
  const cleaned = raw?.trim().toLowerCase();
  if (
    cleaned === "7d" ||
    cleaned === "30d" ||
    cleaned === "90d" ||
    cleaned === "all"
  ) {
    return cleaned;
  }
  return "30d";
}

export function resolveRangeStartDate(
  range: InternalTimeRange,
  now: Date = new Date()
): Date | null {
  if (range === "all") return null;
  const days = range === "7d" ? 7 : range === "30d" ? 30 : 90;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

/**
 * Escapes a single CSV cell per RFC 4180 and neutralizes spreadsheet formula
 * injection (=, +, -, @, tab, CR) so exported reports are safe in Excel/Sheets.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvDocument(
  headers: readonly string[],
  rows: readonly (readonly unknown[])[]
): string {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}
