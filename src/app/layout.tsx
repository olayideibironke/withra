import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";

import "./globals.css";

/**
 * One typeface, two weights in practice. Inter's UI-optimised metrics suit both
 * the marketing pages and the messenger, and a single family keeps the two
 * halves of the product visually continuous.
 */
const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://withra.us"),
  title: {
    default: "WITHRA — Conversation, with intelligence when you want it",
    template: "%s — WITHRA",
  },
  description:
    "WITHRA is a private messenger for real conversations between people. Send messages, photos and files. No AI in your conversations unless you choose to add it.",
  applicationName: "WITHRA",
  openGraph: {
    type: "website",
    siteName: "WITHRA",
    url: "https://withra.us",
    title: "WITHRA — Conversation, with intelligence when you want it",
    description:
      "A private messenger for real conversations between people. No AI in your conversations unless you choose to add it.",
  },
  twitter: {
    card: "summary_large_image",
    title: "WITHRA",
    description:
      "A private messenger for real conversations between people.",
  },
  // The product is in private beta; keeping it out of search results until it
  // opens up is deliberate rather than an oversight.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#5E5CE6",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} h-full`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
