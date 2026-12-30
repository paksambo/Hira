import type { Metadata } from "next";
import { INDEX_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Global Remote Opportunities",
  description:
    "Browse active remote jobs, milestone contracts, and bounties aggregated from RemoteOK, Remotive, WeWorkRemotely, and direct Hira postings.",
  robots: INDEX_ROBOTS,
  alternates: {
    canonical: "/opportunities",
  },
  openGraph: {
    type: "website",
    url: "/opportunities",
    title: "Global Remote Opportunities | Hira",
    description:
      "Browse active remote jobs, milestone contracts, and bounties aggregated from RemoteOK, Remotive, WeWorkRemotely, and direct Hira postings.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Global Remote Opportunities | Hira",
    description:
      "Browse active remote jobs, milestone contracts, and bounties aggregated from RemoteOK, Remotive, WeWorkRemotely, and direct Hira postings.",
  },
};

export default function OpportunitiesLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
