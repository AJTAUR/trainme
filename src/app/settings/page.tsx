import Link from "next/link";

export default function Page() {
  return (
    <div>
      <h1 className="text-xl font-semibold">Settings</h1>
      <Link href="/templates" className="mt-4 flex min-h-11 items-center rounded-lg border border-slate-700 px-3">
        Workout templates
      </Link>
    </div>
  );
}
