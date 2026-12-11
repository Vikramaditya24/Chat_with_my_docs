import { apiUrl } from "../../../api-url";
import type { NextRequest } from "next/server";

const postActions = new Set(["sign-up", "sign-in", "sign-out"]);
const bodyLimit = 16 * 1024;

async function forward(request: NextRequest, action: string) {
  const headers = new Headers();
  for (const name of ["cookie", "content-type", "origin"]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }

  const origin = request.headers.get("origin");
  // Express validates this origin against its configured public URL before setting a cookie.
  if (origin?.startsWith("https://")) headers.set("x-forwarded-proto", "https");

  let body: Uint8Array<ArrayBuffer> | undefined;
  if (request.body) {
    const reader = request.body.getReader();
    const buffer = new Uint8Array(bodyLimit);
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (size + value.byteLength > bodyLimit) {
          await reader.cancel();
          return Response.json({ error: "Request body is too large." }, { status: 413 });
        }
        buffer.set(value, size);
        size += value.byteLength;
      }
    } finally {
      reader.releaseLock();
    }
    body = buffer.subarray(0, size);
  }

  try {
    const upstream = await fetch(apiUrl(`/auth/${action}`), {
      method: request.method,
      headers,
      body,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    const responseHeaders = new Headers({ "Cache-Control": "no-store" });
    const contentType = upstream.headers.get("content-type");
    if (contentType) responseHeaders.set("Content-Type", contentType);
    for (const cookie of upstream.headers.getSetCookie()) {
      responseHeaders.append("Set-Cookie", cookie);
    }
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch {
    return Response.json({ error: "Authentication is temporarily unavailable." }, {
      status: 502,
      headers: { "Cache-Control": "no-store" },
    });
  }
}

type Context = { params: Promise<{ action: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  const { action } = await params;
  return action === "session" ? forward(request, action) : new Response(null, { status: 404 });
}

export async function POST(request: NextRequest, { params }: Context) {
  const { action } = await params;
  return postActions.has(action) ? forward(request, action) : new Response(null, { status: 404 });
}
