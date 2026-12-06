import { rankFoundersForUser } from "@/lib/matching";
import { getSeedData } from "@/lib/seed";
import { MatchesClient } from "@/components/MatchesClient";

export default function MatchesPage() {
  const seed = getSeedData();

  return (
    <MatchesClient
      startups={seed.startups}
      founders={seed.founders}
      isSampleData={seed.isSampleData}
      defaultRankerAvailable={typeof rankFoundersForUser === "function"}
    />
  );
}
