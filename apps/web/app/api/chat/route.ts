import { apiUrl } from "../../api-url";

const maxBodyBytes = 16 * 1024;

export async function POST(request: Request) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (Number(request.headers.get("content-length")) > maxBodyBytes) {
    return Response.json({ error: "The question is too large." }, { status: 413, headers });
  }

  try {
    const body = new Uint8Array(maxBodyBytes);
    let length = 0;
    const reader = request.body?.getReader();
    if (reader) {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (length + value.byteLength > maxBodyBytes) {
            await reader.cancel();
            return Response.json({ error: "The question is too large." }, { status: 413, headers });
          }
          body.set(value, length);
          length += value.byteLength;
        }
      } finally {
        reader.releaseLock();
      }
    }

    const forwarded = new Headers();
    for (const name of ["cookie", "origin", "content-type"]) {
      const value = request.headers.get(name);
      if (value !== null) forwarded.set(name, value);
    }
    const upstream = await fetch(apiUrl("/chat"), {
      method: "POST",
      headers: forwarded,
      body: body.subarray(0, length),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(150_000),
    });
    headers.set("Content-Type", upstream.headers.get("content-type") ?? "application/json");
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    return Response.json({ error: "Chat is temporarily unavailable." }, { status: 502, headers });
  }
}
