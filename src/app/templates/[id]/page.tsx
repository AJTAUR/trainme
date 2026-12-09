import { TemplateBuilder } from "@/components/templates/TemplateBuilder";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TemplateBuilder key={id} id={id} />;
}
