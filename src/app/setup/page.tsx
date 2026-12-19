"use client";
import { SetupScreen } from "@/components/setup/SetupScreen";

// One-time setup (docs/deploy.md). Public route; every action needs the SETUP_TOKEN.
export default function SetupPage() {
  return <SetupScreen />;
}
