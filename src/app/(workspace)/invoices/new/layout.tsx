import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Create invoice",
};

export default function NewInvoiceLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
