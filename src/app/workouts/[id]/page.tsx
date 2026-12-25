import WorkoutPreview from "@/components/workouts/WorkoutPreview";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <WorkoutPreview key={id} id={id} />;
}
