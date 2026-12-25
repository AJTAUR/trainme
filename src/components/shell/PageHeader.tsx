import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeftIcon } from "@/components/icons";

/** Large-title header for tab screens. Adds the top safe area itself. */
export default function PageHeader({ title, subtitle, actions, backHref }: {
  title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; backHref?: string;
}) {
  return (
    <header className="px-5 pb-3" style={{ paddingTop: "calc(var(--safe-top) + 14px)" }}>
      {backHref && (
        <Link href={backHref} aria-label="Back" className="-ml-2 mb-1 flex h-11 w-11 items-center justify-center rounded-full text-ink">
          <ChevronLeftIcon />
        </Link>
      )}
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h1 className="min-w-0 truncate text-[28px] font-bold leading-9 tracking-tight">{title}</h1>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {subtitle && <p className="mt-1 text-[15px] text-muted">{subtitle}</p>}
    </header>
  );
}
