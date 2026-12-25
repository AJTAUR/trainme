import type { Metadata, Viewport } from "next";
import "./globals.css";
import AppShell from "@/components/shell/AppShell";
import { SyncProvider } from "@/components/SyncProvider";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import { WakeLockProvider } from "@/components/WakeLockProvider";

export const metadata: Metadata = {
  title: "TrainMe",
  description: "Personal workout tracker",
  // "default": opaque status bar with dark text, so content never sits under the clock.
  appleWebApp: { capable: true, title: "TrainMe", statusBarStyle: "default" },
  other: { "apple-mobile-web-app-capable": "yes" },
  icons: {
    icon: "/icons/icon-192.png",
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#F3F5F7",
  // Light only, whatever the phone appearance: native controls, keyboard and scrollbars too.
  colorScheme: "light",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="antialiased">
      <body>
        <ServiceWorkerRegister />
        <SyncProvider>
          <WakeLockProvider>
            <AppShell>{children}</AppShell>
          </WakeLockProvider>
        </SyncProvider>
      </body>
    </html>
  );
}
