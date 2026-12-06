import type { Metadata } from "next";
import {
  JetBrains_Mono,
  Newsreader,
  Plus_Jakarta_Sans,
} from "next/font/google";
import "./globals.css";
import { NavShell } from "@/components/NavShell";
import { getProviderDiagnostics } from "@/lib/providers";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const newsreader = Newsreader({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-serif",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Reachout — Precision Founder Outreach",
  description:
    "Match your background with startup founders, inspect verified email evidence, and draft claims-checked cold outreach.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const diagnostics = getProviderDiagnostics();

  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${newsreader.variable} ${jetbrainsMono.variable}`}
    >
      <body>
        <NavShell
          appMode={diagnostics.mode}
          modeLabel={diagnostics.modeLabel}
        >
          {children}
        </NavShell>
      </body>
    </html>
  );
}
