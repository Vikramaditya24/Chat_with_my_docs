import { apiUrl } from "../../api-url";

const maxUploadBytes = 10 * 1024 * 1024;

function failure(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

async function forward(request: Request, body?: ArrayBuffer) {
  const headers = new Headers();
  for (const name of ["cookie", "origin", "content-type", "x-pdf-filename"]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }

  try {
    const upstream = await fetch(apiUrl("/documents"), {
      method: request.method,
      headers,
      body,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": upstream.headers.get("content-type") ?? "application/json",
      },
    });
  } catch {
    return failure("Documents are temporarily unavailable. Refresh the list before retrying an upload.", 502);
  }
}

export function GET(request: Request) {
  return forward(request);
}

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length")) > maxUploadBytes) {
    return failure("PDFs must be 10 MiB or smaller.", 413);
  }

  try {
    if (!request.body) return forward(request, new ArrayBuffer(0));

    const reader = request.body.getReader();
    const parts: Uint8Array[] = [];
    let length = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > maxUploadBytes) {
          await reader.cancel();
          return failure("PDFs must be 10 MiB or smaller.", 413);
        }
        parts.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const part of parts) {
      bytes.set(part, offset);
      offset += part.byteLength;
    }
    return forward(request, bytes.buffer);
  } catch {
    return failure("The PDF upload could not be read.", 400);
  }
}
