import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAppMode, getLLMProvider } from "@/lib/providers";

const ParseCvTextSchema = z.object({
  text: z.string().trim().min(1, "No readable text found in CV."),
  provider: z.enum(["template", "ollama"]).optional(),
});

/**
 * Lightweight CV text-to-profile endpoint.
 * PDF binary parsing runs client-side in lib/browser-pdf.ts (never uploaded here).
 * In hosted mode, always uses deterministic TemplateProvider (rules + dictionary).
 * In full mode, uses OllamaProvider when available.
 */
export async function POST(req: NextRequest) {
  try {
    const json = await req.json();
    const parsed = ParseCvTextSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid CV text payload." },
        { status: 400 }
      );
    }

    const mode = getAppMode();
    const provider = getLLMProvider(parsed.data.provider);
    const profile = await provider.extractProfileFromText(parsed.data.text);

    return NextResponse.json({
      mode,
      profile,
      providerUsed: provider.name,
      rawTextPreview: parsed.data.text.slice(0, 600),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to parse CV text.",
      },
      { status: 500 }
    );
  }
}
