export const AGENT_SCOPES = [
  "opportunities:read",
  "invoices:read",
  "invoices:write",
  "proposals:write",
] as const;

export type AgentScope = (typeof AGENT_SCOPES)[number];
