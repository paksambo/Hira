import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Wallet & Send",
};

export default function SendLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
