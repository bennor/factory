import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { ReactNode } from "react";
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
    "Operational view of automated software factory runs, GitHub pull requests, Vercel preview deployments, and Agent Runs traces.",
  title: "Software factory",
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
      <head>
        <link href="/vercel-brand.css" rel="stylesheet" />
      </head>
      <body className="vbg-report">{children}</body>
    </html>
  );
}
