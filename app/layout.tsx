import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import AuthNav from "@/components/auth-nav";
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
  title: "ECHO4",
  description: "ECHO4 : Powered by GPT-4o",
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
        <div className="min-h-screen text-[var(--foreground)]">
          <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[color:var(--surface)]/95 backdrop-blur">
            <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
              <Link href="/" className="group inline-flex items-center gap-3">
                <span className="logo-mark inline-flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold transition group-hover:scale-105">
                  E4
                </span>
                <span>
                  <span className="block text-sm font-semibold tracking-[0.14em] text-[var(--primary)]">
                    ECHO4
                  </span>
                  <span className="block text-[11px] text-[var(--muted)]">
                    Powered by GPT-4o
                  </span>
                </span>
              </Link>

              <AuthNav />
            </div>
          </header>

          {children}

          <footer className="border-t border-[var(--border)] bg-[color:var(--surface)]/90">
            <div className="mx-auto max-w-7xl px-4 py-3 text-center text-xs text-[var(--muted)] sm:px-6">
              ECHO4 : Powered by GPT-4o
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
