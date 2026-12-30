import type { Metadata } from "next";
import { NOINDEX_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Telegram Mini App",
  robots: NOINDEX_ROBOTS,
};

export default function TelegramMiniAppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
