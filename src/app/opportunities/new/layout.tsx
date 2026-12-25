import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Post opportunity",
};

export default function NewOpportunityLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
