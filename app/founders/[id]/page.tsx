import { notFound } from "next/navigation";
import { FounderProfileClient } from "@/components/FounderProfileClient";
import { getFounderWithStartup } from "@/lib/seed";

export default async function FounderProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const record = getFounderWithStartup(id);

  if (!record) {
    notFound();
  }

  return (
    <FounderProfileClient founder={record.founder} startup={record.startup} />
  );
}
