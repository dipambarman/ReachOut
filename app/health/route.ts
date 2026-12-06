import { NextResponse } from "next/server";
import { getProviderDiagnostics } from "@/lib/providers";

export const dynamic = "force-dynamic";

export async function GET() {
  const diagnostics = getProviderDiagnostics();
  return NextResponse.json({
    ok: true,
    timestamp: new Date().toISOString(),
    ...diagnostics,
    smtpHost:
      diagnostics.mode === "full"
        ? process.env.SMTP_HOST || "localhost"
        : "smtp.ethereal.email (runtime test account)",
  });
}
