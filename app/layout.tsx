import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import AppChrome from "@/components/app-chrome";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://echo4.vercel.app"),
  title: "EkoAI | Intelligent Workspace with EkoArena",
  description:
    "EkoAI is a GPT-4o powered AI workspace with a custom interaction engine and EkoArena real time competitive duels.",
  keywords: [
    "EkoAI",
    "EkoArena",
    "GPT-4o workspace",
    "AI chat SaaS",
    "multiplayer quiz duels",
    "flag duels",
  ],
  openGraph: {
    title: "EkoAI | Intelligent Workspace with EkoArena",
    description:
      "Work smarter with EkoAI and compete in EkoArena multiplayer quiz and flag duels.",
    type: "website",
    siteName: "EkoAI",
    url: "https://echo4.vercel.app",
  },
  twitter: {
    card: "summary_large_image",
    title: "EkoAI | Intelligent Workspace with EkoArena",
    description:
      "EkoAI combines GPT-4o productivity with EkoArena competitive multiplayer duels.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <AppChrome>{children}</AppChrome>
      </body>
    </html>
  );
}
