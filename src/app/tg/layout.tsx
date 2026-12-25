import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Telegram Mini App",
};

export default function TelegramMiniAppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
