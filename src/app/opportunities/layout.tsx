import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Opportunities",
};

export default function OpportunitiesLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
