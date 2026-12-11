"use client";

import { useEffect, useState, type FormEvent } from "react";

interface DocumentSummary {
  id: string;
  versionId: string;
  filename: string;
  status: "indexing" | "ready" | "empty" | "scanned" | "failed";
  detail: string | null;
  pageCount: number | null;
  chunkCount: number;
}

const statuses: Record<DocumentSummary["status"], string> = {
  indexing: "Indexing",
  ready: "Ready",
  empty: "No text",
  scanned: "Scanned PDF",
  failed: "Indexing failed",
};

export function DocumentsPanel() {
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [listError, setListError] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let nextPoll: ReturnType<typeof setTimeout> | undefined;

    async function load() {
      let keepPolling = uploading;
      try {
        const response = await fetch("/api/documents", { cache: "no-store", signal: controller.signal });
        if (response.status === 401) {
          window.location.replace("/sign-in");
          return;
        }
        if (!response.ok) throw new Error("Could not load documents.");
        const result: { documents: DocumentSummary[] } = await response.json();
        if (controller.signal.aborted) return;
        setDocuments(result.documents);
        setListError("");
        keepPolling ||= result.documents.some((document) => document.status === "indexing");
      } catch {
        if (!controller.signal.aborted) setListError("Could not load documents. Try refreshing.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          if (keepPolling) nextPoll = setTimeout(load, 1_500);
        }
      }
    }

    void load();
    return () => {
      controller.abort();
      if (nextPoll) clearTimeout(nextPoll);
    };
  }, [uploading, refresh]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = form.elements.namedItem("pdf") as HTMLInputElement;
    const file = input.files?.[0];
    setUploadError("");
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setUploadError("PDFs must be 10 MiB or smaller.");
      return;
    }

    setUploading(true);
    try {
      const response = await fetch("/api/documents", {
        method: "POST",
        headers: { "Content-Type": "application/pdf", "X-PDF-Filename": encodeURIComponent(file.name) },
        body: file,
      });
      if (response.status === 401) {
        window.location.replace("/sign-in");
        return;
      }
      if (!response.ok) {
        const result: { error?: string } = await response.json();
        setUploadError(result.error ?? "Could not upload this PDF.");
        return;
      }
      form.reset();
    } catch {
      setUploadError("The upload did not finish. Check your document list before trying again.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <section className="mt-8" aria-labelledby="documents-heading">
      <div className="flex items-center justify-between gap-3">
        <h2 id="documents-heading" className="text-xl font-semibold">Your documents</h2>
        <button type="button" onClick={() => setRefresh((count) => count + 1)} className="text-sm underline">
          Refresh
        </button>
      </div>
      <form method="post" onSubmit={upload} className="mt-3 grid gap-3 rounded-xl border border-stone-200 bg-white p-4">
        <label className="grid gap-1 text-sm font-medium">
          Upload a PDF
          <input type="file" name="pdf" accept=".pdf,application/pdf" required disabled={uploading}
            aria-describedby="pdf-limits"
            className="w-full rounded-md border border-stone-300 p-2 text-sm file:mr-2 file:font-medium" />
        </label>
        <p id="pdf-limits" className="text-sm text-stone-600">Up to 10 MiB and 100 pages per PDF.</p>
        <button disabled={uploading} className="w-fit rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
          {uploading ? "Uploading and indexing…" : "Upload PDF"}
        </button>
        {uploadError && <p role="alert" className="text-sm text-red-700">{uploadError}</p>}
      </form>

      <div className="mt-4" aria-live="polite">
        {listError && <p role="alert" className="text-sm text-red-700">{listError}</p>}
        {loading && <p className="text-sm text-stone-600">Loading documents…</p>}
        {!loading && !listError && documents.length === 0 && <p className="text-sm text-stone-600">No PDFs uploaded yet.</p>}
        {documents.length > 0 && (
          <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white px-4">
            {documents.map((document) => (
              <li key={document.id} className="py-3 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="min-w-0 break-all font-medium">{document.filename}</span>
                  <span className="text-stone-600">{statuses[document.status]}</span>
                </div>
                {document.status === "ready" && (
                  <p className="mt-1 text-stone-600">{document.pageCount} pages · {document.chunkCount} chunks</p>
                )}
                {document.detail && <p className="mt-1 text-stone-600">{document.detail}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
