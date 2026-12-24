"use client";
import { SetupScreen } from "@/components/setup/SetupScreen";

// One-time setup (docs/deploy.md). Public route; every action needs the database password (or SETUP_TOKEN).
export default function SetupPage() {
  return <SetupScreen />;
}
