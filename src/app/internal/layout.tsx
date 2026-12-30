import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Internal Monitoring | Hira",
  description: "Role-scoped internal monitoring dashboard for Hira operations.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function InternalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
