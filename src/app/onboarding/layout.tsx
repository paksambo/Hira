import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Set up workspace",
};

export default function OnboardingLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
