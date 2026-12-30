import type { Metadata } from "next";
import { NOINDEX_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Wallet & Send",
  robots: NOINDEX_ROBOTS,
};

export default function SendLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
