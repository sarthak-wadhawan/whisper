import { NextResponse } from "next/server";

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function ownOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const configured = process.env.NEXTAUTH_URL;
  const expected = configured ? new URL(configured).origin : new URL(request.url).origin;
  if (request.headers.get("sec-fetch-site") === "cross-site" || (origin && origin !== expected)) {
    throw new ApiError(403, "Request origin rejected.");
  }
}

export async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    throw new ApiError(415, "Expected a JSON request.");
  }
  if (Number(request.headers.get("content-length")) > 100000) throw new ApiError(413, "Request is too large.");
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "Invalid request.");
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 100000) {
      await reader.cancel();
      throw new ApiError(413, "Request is too large.");
    }
    text += decoder.decode(value, { stream: true });
  }
  let body;
  try {
    body = JSON.parse(text + decoder.decode());
  } catch {
    throw new ApiError(400, "Invalid JSON.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ApiError(400, "Invalid request.");
  return body;
}

export function responseError(error: unknown) {
  if (error instanceof ApiError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error("Whisper request failed:", error instanceof Error ? error.name : "UnknownError");
  return NextResponse.json({ error: "The server couldn’t complete this request. Try again." }, { status: 500 });
}
