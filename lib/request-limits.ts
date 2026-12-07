import type { NextRequest } from "next/server";

export class PayloadTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PayloadTooLargeError";
  }
}

export class InvalidJsonError extends Error {
  constructor(message = "Malformed JSON request body.") {
    super(message);
    this.name = "InvalidJsonError";
  }
}

/**
 * Extracts client IP from proxy headers for best-effort rate limiting.
 */
export function getClientIp(req: NextRequest): string {
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0]?.trim();
    if (first) return first;
  }
  return "local";
}

/**
 * Enforces a hard Content-Length and raw byte cap before JSON parsing.
 */
export async function parseJsonWithLimit(
  req: NextRequest,
  maxBytes: number
): Promise<unknown> {
  const headerLen = req.headers.get("content-length");
  if (headerLen !== null) {
    const parsedLen = Number(headerLen);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      throw new PayloadTooLargeError(
        `Request payload exceeds ${maxBytes.toLocaleString()} byte limit.`
      );
    }
  }

  const rawText = await req.text();
  if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
    throw new PayloadTooLargeError(
      `Request payload exceeds ${maxBytes.toLocaleString()} byte limit.`
    );
  }

  try {
    return JSON.parse(rawText);
  } catch {
    throw new InvalidJsonError();
  }
}
