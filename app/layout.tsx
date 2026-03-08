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
  title: "EkoAI Structured Intelligence and Competitive EkoArena",
  description:
    "EkoAI delivers structured AI conversations and real time competitive duels in EkoArena including quiz battles and flag challenges.",
  keywords: [
    "EkoAI",
    "EkoArena",
    "structured AI workspace",
    "AI chat SaaS",
    "multiplayer quiz duels",
    "flag duels",
  ],
  openGraph: {
    title: "EkoAI Structured Intelligence and Competitive EkoArena",
    description:
      "EkoAI delivers structured AI conversations and real time competitive duels in EkoArena including quiz battles and flag challenges.",
    type: "website",
    siteName: "EkoAI",
    url: "https://echo4.vercel.app",
  },
  twitter: {
    card: "summary_large_image",
    title: "EkoAI Structured Intelligence and Competitive EkoArena",
    description:
      "EkoAI delivers structured AI conversations and real time competitive duels in EkoArena including quiz battles and flag challenges.",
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
