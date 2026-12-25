import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Opportunity details",
};

export default function OpportunityDetailLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
