import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata: Metadata = {
  title: "AgentHarbor",
  description:
    "A one-command, self-hosted 24/7 AI agent template: Next.js dashboard, cron heartbeat loop, Blob-backed memory.",
};

// Applied before paint so the persisted theme never flashes.
const themeBootstrap = `(function(){try{var t=localStorage.getItem("ah-theme");var d=t?t==="dark":window.matchMedia("(prefers-color-scheme: dark)").matches;if(d){document.documentElement.classList.add("dark");}}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <body className="min-h-screen antialiased">
        <header className="border-b border-line">
          <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
            <Link href="/" className="flex items-baseline gap-3 no-underline">
              <span className="display text-xl text-ink">AgentHarbor</span>
              <span className="micro hidden sm:inline">24/7 agent ops</span>
            </Link>
            <nav className="flex items-center gap-2 sm:gap-4">
              <Link href="/" className="micro no-underline hover:text-ink">
                Dashboard
              </Link>
              <Link href="/onboarding" className="micro no-underline hover:text-ink">
                Onboard
              </Link>
              <ThemeToggle />
            </nav>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">{children}</main>
        <footer className="border-t border-line">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-5 sm:px-6">
            <span className="micro">AGENTHARBOR · SELF-HOSTED AGENT OPERATIONS</span>
            <span className="micro">CRON HEARTBEATS · BLOB MEMORY · LIBSQL</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
