import { BackgroundClient } from "@/components/BackgroundClient";
import { getAppMode } from "@/lib/providers";

export const dynamic = "force-dynamic";

export default function BackgroundPage() {
  return <BackgroundClient appMode={getAppMode()} />;
}
