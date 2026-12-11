import { apiUrl } from "./api-url";

const maxUploadBytes = 10 * 1024 * 1024;

function failure(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function forwardDocumentRequest(request: Request, id?: string, body?: ArrayBuffer) {
  if (id && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    return failure("Document not found.", 404);
  }
  const headers = new Headers();
  for (const name of ["cookie", "origin", "content-type", "x-pdf-filename"]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }

  try {
    const upstream = await fetch(apiUrl(id ? `/documents/${encodeURIComponent(id)}` : "/documents"), {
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
    return failure("Documents are temporarily unavailable. Refresh the list before retrying.", 502);
  }
}

export async function uploadDocument(request: Request, id?: string) {
  if (Number(request.headers.get("content-length")) > maxUploadBytes) {
    return failure("PDFs must be 10 MiB or smaller.", 413);
  }

  try {
    if (!request.body) return forwardDocumentRequest(request, id, new ArrayBuffer(0));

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
    return forwardDocumentRequest(request, id, bytes.buffer);
  } catch {
    return failure("The PDF upload could not be read.", 400);
  }
}
