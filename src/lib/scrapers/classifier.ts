import type { OpportunityCategory } from "@/db/schema";

const TECH_TERMS = [
  "software",
  "engineer",
  "developer",
  "frontend",
  "front-end",
  "backend",
  "back-end",
  "fullstack",
  "full-stack",
  "devops",
  "sre",
  "kubernetes",
  "docker",
  "terraform",
  "typescript",
  "javascript",
  "python",
  "golang",
  "rust",
  "react",
  "nextjs",
  "next.js",
  "node.js",
  "nodejs",
  "ios",
  "android",
  "flutter",
  "machine learning",
  "mlops",
  "data engineer",
  "data scientist",
  "cybersecurity",
  "infosec",
  "solidity",
  "smart contract",
  "protocol",
  "qa automation",
  "database",
  "postgresql",
  "api",
  "sdk",
  "cloud",
  "embedded",
  "firmware",
  "systems",
  "platform",
];

const NON_TECH_TERMS = [
  "marketing",
  "growth",
  "seo",
  "copywriter",
  "copywriting",
  "content writer",
  "content strategist",
  "editor",
  "designer",
  "ui/ux",
  "ux/ui",
  "graphic design",
  "brand",
  "illustrator",
  "video editor",
  "product manager",
  "project manager",
  "operations",
  "finance",
  "accountant",
  "accounting",
  "bookkeeper",
  "legal",
  "counsel",
  "recruiter",
  "human resources",
  "talent acquisition",
  "sales",
  "account executive",
  "business development",
  "customer support",
  "customer success",
  "community",
  "social media",
  "executive assistant",
  "translator",
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function countTermMatches(text: string, terms: readonly string[]): number {
  let score = 0;
  for (const term of terms) {
    const regex = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(term)}(?:$|[^a-z0-9])`, "i");
    if (regex.test(text)) {
      score += 1;
    }
  }
  return score;
}

export interface ClassificationInput {
  readonly title: string;
  readonly description?: string | null;
  readonly tags?: readonly string[];
}

export function classifyOpportunity(input: ClassificationInput): OpportunityCategory {
  const titleText = input.title.toLowerCase();
  const tagText = (input.tags ?? []).join(" ").toLowerCase();
  const descText = (input.description ?? "").slice(0, 1500).toLowerCase();

  // Title and tags carry stronger signal than long boilerplate descriptions.
  const techScore =
    countTermMatches(titleText, TECH_TERMS) * 3 +
    countTermMatches(tagText, TECH_TERMS) * 2 +
    countTermMatches(descText, TECH_TERMS);

  const nonTechScore =
    countTermMatches(titleText, NON_TECH_TERMS) * 3 +
    countTermMatches(tagText, NON_TECH_TERMS) * 2 +
    countTermMatches(descText, NON_TECH_TERMS);

  if (techScore > nonTechScore) return "TECH";
  if (nonTechScore > techScore) return "NON_TECH";
  return techScore > 0 ? "TECH" : "NON_TECH";
}
