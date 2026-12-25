"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LibraryIcon, ProgressIcon, TodayIcon, WorkoutsIcon } from "@/components/icons";
import { activeTab, TABS, type TabDef } from "./chrome";

const ICONS: Record<TabDef["icon"], typeof TodayIcon> = {
  today: TodayIcon, workouts: WorkoutsIcon, progress: ProgressIcon, library: LibraryIcon,
};

/** Floating white pill, anchored to the bottom safe area of the fixed app container. */
export default function TabBar() {
  const pathname = usePathname();
  const current = activeTab(pathname);
  return (
    <nav
      aria-label="Primary"
      className="absolute z-40 mx-auto max-w-[480px] rounded-sheet bg-surface p-1.5 shadow-float"
      style={{
        left: "calc(var(--safe-left) + 12px)",
        right: "calc(var(--safe-right) + 12px)",
        bottom: "calc(var(--safe-bottom) + var(--tabbar-gap))",
        height: "var(--tabbar-height)",
      }}
    >
      <ul className="grid h-full grid-cols-4 gap-1">
        {TABS.map((t) => {
          const active = t.href === current;
          const Icon = ICONS[t.icon];
          return (
            <li key={t.href} className="min-w-0">
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={`flex h-full min-h-11 flex-col items-center justify-center gap-0.5 rounded-[22px] text-[11px] font-semibold leading-none ${
                  active ? "bg-primary/10 text-primary" : "text-muted"
                }`}
              >
                <Icon size={24} />
                <span>{t.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
