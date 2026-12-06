import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { ReactNode } from "react";
import "./vercel-brand.css";
import "./dashboard.css";

const geistSans = Geist({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-geist-sans",
});

const geistMono = Geist_Mono({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-geist-mono",
});

export const metadata: Metadata = {
  description:
    "Automated runs from GitHub issue to signed draft pull request, preview deployment, and Agent Runs trace.",
  title: "Factory",
};

export const viewport: Viewport = {
  colorScheme: "light dark",
};

export default function RootLayout({
  children,
}: {
  readonly children: ReactNode;
}) {
  return (
    <html
      className={`vbg-report ${geistSans.variable} ${geistMono.variable}`}
      lang="en"
    >
      <body className="vbg-report">{children}</body>
    </html>
  );
}
