import { redirect } from "next/navigation";

/** The workouts list lives on the Workouts tab. */
export default function Page() {
  redirect("/workouts");
}
