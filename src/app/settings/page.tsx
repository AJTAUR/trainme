import lock from "../../../exercise-db.lock.json";
import { SettingsScreen } from "@/components/settings/SettingsScreen";

export default function Page() {
  return <SettingsScreen lockSha={lock.sha} />;
}
