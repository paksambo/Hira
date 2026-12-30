import type { Metadata } from "next";
import { NOINDEX_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Post opportunity",
  robots: NOINDEX_ROBOTS,
};

export default function NewOpportunityLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
