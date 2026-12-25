import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Manage assets",
};

export default function SendLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
