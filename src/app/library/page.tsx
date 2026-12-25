import { ExerciseBrowser } from "@/components/ExerciseBrowser";
import PageHeader from "@/components/shell/PageHeader";

export default function Page() {
  return (
    <>
      <PageHeader title="Library" subtitle="Search and browse every exercise." />
      <ExerciseBrowser />
    </>
  );
}
