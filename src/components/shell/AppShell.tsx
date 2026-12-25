"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { DatabaseUpdateBanner } from "@/components/settings/DatabaseUpdate";
import { chromeFor } from "./chrome";
import TabBar from "./TabBar";
import UpdateNotice from "./UpdateNotice";

/**
 * The fixed, non-scrolling app container. Tab screens get one scrolling page body plus the
 * floating tab bar; frame routes (see chrome.ts) render a ScreenFrame that fills the container.
 */
export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { tabBar } = chromeFor(pathname);
  return (
    <div className="app" data-chrome={tabBar ? "tabs" : "frame"}>
      {tabBar ? (
        <>
          <div className="status-scrim" aria-hidden="true" />
          <main className="page-body has-tabbar" id="main">{children}</main>
          {/* Settings has its own update row. */}
          {pathname !== "/settings" && <DatabaseUpdateBanner />}
          <TabBar />
        </>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {children}
          {pathname !== "/login" && pathname !== "/setup" && <UpdateNotice />}
        </div>
      )}
    </div>
  );
}
