import type { Metadata } from "next";

import { SessionProvider } from "@/lib/session";

export const metadata: Metadata = {
  title: "Messages",
  robots: {
    index: false,
    follow: false,
  },
};

/**
 * The authenticated WITHRA messenger.
 *
 * Everything under /app is client-rendered and authenticated in the browser
 * against the same Supabase project and row-level security as the mobile app.
 *
 * The app shell is locked to the dynamic browser viewport. Individual panes
 * manage their own scrolling, so message history can never push the composer
 * below the visible screen.
 */
export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SessionProvider>
      <div className="h-dvh min-h-0 overflow-hidden bg-canvas">
        {children}
      </div>
    </SessionProvider>
  );
}