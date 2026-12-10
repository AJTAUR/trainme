import type { Metadata, Viewport } from "next";
import "./globals.css";
import TabBar from "@/components/TabBar";
import { SyncProvider } from "@/components/SyncProvider";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import { WakeLockProvider } from "@/components/WakeLockProvider";

export const metadata: Metadata = {
  title: "TrainMe",
  description: "Personal workout tracker",
  appleWebApp: { capable: true, title: "TrainMe", statusBarStyle: "black-translucent" },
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
  themeColor: "#0f172a",
  // Always dark, whatever the phone appearance: native controls, keyboard and scrollbars too.
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full bg-slate-950 antialiased">
      <body className="mx-auto min-h-full max-w-md bg-slate-900 text-slate-100">
        <ServiceWorkerRegister />
        <SyncProvider>
          <WakeLockProvider>
            <main className="px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[calc(4rem+env(safe-area-inset-bottom))]">
              {children}
            </main>
            <TabBar />
          </WakeLockProvider>
        </SyncProvider>
      </body>
    </html>
  );
}
