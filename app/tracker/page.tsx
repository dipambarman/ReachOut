import { TrackerClient } from "@/components/TrackerClient";
import { getSeedData } from "@/lib/seed";

export default function TrackerPage() {
  const seed = getSeedData();

  return (
    <TrackerClient founders={seed.founders} startups={seed.startups} />
  );
}
