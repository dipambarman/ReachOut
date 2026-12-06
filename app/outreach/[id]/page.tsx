import { notFound } from "next/navigation";
import { OutreachReviewClient } from "@/components/OutreachReviewClient";
import { getAppMode } from "@/lib/providers";
import { getFounderWithStartup } from "@/lib/seed";

export const dynamic = "force-dynamic";

export default async function OutreachReviewPage({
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
    <OutreachReviewClient
      founder={record.founder}
      startup={record.startup}
      appMode={getAppMode()}
    />
  );
}
