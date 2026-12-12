"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

interface DocumentSummary {
  id: string;
  versionId: string;
  filename: string;
  status: "indexing" | "ready" | "empty" | "scanned" | "failed";
  detail: string | null;
  pageCount: number | null;
  chunkCount: number;
  replacement?: { status: "indexing" | "failed"; detail: string | null };
}

const statuses: Record<DocumentSummary["status"], string> = {
  indexing: "Indexing",
  ready: "Ready",
  empty: "No text",
  scanned: "Scanned PDF",
  failed: "Indexing failed",
};

function documentSignature(documents: DocumentSummary[]) {
  return JSON.stringify(documents.map(({ id, versionId, status }) => [id, versionId, status].join(":")).sort());
}

export function DocumentsPanel({ onDocumentsChanged }: { onDocumentsChanged: () => void }) {
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const currentDocuments = useRef<DocumentSummary[]>([]);
  const mutationRevision = useRef(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [replaceId, setReplaceId] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState("");
  const [listError, setListError] = useState("");
  const [refresh, setRefresh] = useState(0);

  const publishDocuments = useCallback((next: DocumentSummary[]) => {
    const changed = documentSignature(currentDocuments.current) !== documentSignature(next);
    currentDocuments.current = next;
    setDocuments(next);
    if (changed) onDocumentsChanged();
  }, [onDocumentsChanged]);

  useEffect(() => {
    const controller = new AbortController();
    let nextPoll: ReturnType<typeof setTimeout> | undefined;

    async function load() {
      let keepPolling = busy !== null;
      const revision = mutationRevision.current;
      try {
        const response = await fetch("/api/documents", { cache: "no-store", signal: controller.signal });
        if (response.status === 401) {
          window.location.replace("/sign-in");
          return;
        }
        if (!response.ok) throw new Error("Could not load documents.");
        const result: { documents: DocumentSummary[] } = await response.json();
        if (controller.signal.aborted || revision !== mutationRevision.current) return;
        publishDocuments(result.documents);
        setListError("");
        keepPolling ||= result.documents.some((document) =>
          document.status === "indexing" || document.replacement?.status === "indexing",
        );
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
  }, [busy, refresh, publishDocuments]);

  async function changeDocument(path: string, options: RequestInit, action: string, apply: (response: Response) => Promise<void>) {
    setMutationError("");
    setBusy(action);
    try {
      const response = await fetch(path, options);
      if (response.status === 401) {
        window.location.replace("/sign-in");
        return;
      }
      if (!response.ok) {
        const result: { error?: string } = await response.json();
        setMutationError(result.error ?? "Could not change this PDF.");
        return;
      }
      mutationRevision.current++;
      await apply(response);
    } catch {
      setMutationError("The request did not finish. Refresh your document list before retrying.");
    } finally {
      setBusy(null);
    }
  }

  async function upload(event: FormEvent<HTMLFormElement>, id?: string) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const file = (form.elements.namedItem("pdf") as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setMutationError("PDFs must be 10 MiB or smaller.");
      return;
    }

    await changeDocument(id ? `/api/documents/${id}` : "/api/documents", {
      method: id ? "PUT" : "POST",
      headers: { "Content-Type": "application/pdf", "X-PDF-Filename": encodeURIComponent(file.name) },
      body: file,
    }, id ?? "upload", async (response) => {
      const { document }: { document: DocumentSummary } = await response.json();
      publishDocuments(id
        ? currentDocuments.current.map((entry) => entry.id === id ? document : entry)
        : [document, ...currentDocuments.current.filter((entry) => entry.id !== document.id)]);
      form.reset();
      if (id) setReplaceId(null);
    });
  }

  async function remove(document: DocumentSummary) {
    if (busy || !window.confirm(`Delete "${document.filename}" and all its versions?`)) return;
    await changeDocument(`/api/documents/${document.id}`, { method: "DELETE" }, document.id, async () => {
      publishDocuments(currentDocuments.current.filter((entry) => entry.id !== document.id));
      if (replaceId === document.id) setReplaceId(null);
    });
  }

  return (
    <aside id="document-library" className="workspace-panel library-panel" aria-labelledby="documents-heading" tabIndex={-1}>
      <div className="panel-heading library-heading">
        <h2 id="documents-heading">Your documents</h2>
        <button type="button" onClick={() => setRefresh((count) => count + 1)} className="text-link">
          Refresh
        </button>
      </div>

      <div className="library-body">
        <form method="post" onSubmit={(event) => void upload(event)} className="upload-box">
          <label htmlFor="upload-pdf" className="field-label">Add a PDF</label>
          <input id="upload-pdf" type="file" name="pdf" accept=".pdf,application/pdf" required
            disabled={busy !== null} aria-describedby="pdf-limits" className="file-input" />
          <p id="pdf-limits" className="muted">Up to 10 MiB and 100 pages per PDF.</p>
          <button disabled={busy !== null} className="button button-primary">
            {busy === "upload" ? "Uploading PDF…" : "Upload PDF"}
          </button>
        </form>

        <div className="library-results" aria-live="polite">
          {mutationError && <p role="alert" className="inline-error">{mutationError}</p>}
          {listError && <p role="alert" className="inline-error">{listError}</p>}
          {loading && <p className="list-note muted">Loading documents…</p>}
          {!loading && !listError && documents.length === 0 && <p className="list-note muted">No PDFs uploaded yet.</p>}
          {documents.length > 0 && (
            <ul className="document-list">
              {documents.map((document) => (
                <li key={document.id} className="document-card">
                  <div className="document-name">{document.filename}</div>
                  <div className="document-meta">
                    <span className={`document-status status-${document.status}`}>{statuses[document.status]}</span>
                    {document.pageCount !== null && (
                      <span>{document.pageCount} {document.pageCount === 1 ? "page" : "pages"}</span>
                    )}
                  </div>
                  {document.detail && <p className="document-note">{document.detail}</p>}
                  {document.replacement && (
                    <p className="document-note">
                      {document.replacement.status === "indexing"
                        ? "Indexing replacement. The current PDF is still available."
                        : document.replacement.detail ?? "The replacement could not be indexed."}
                    </p>
                  )}
                  <div className="document-actions">
                    <button type="button" disabled={busy !== null || document.status === "indexing" || document.replacement?.status === "indexing"}
                      className="text-link" onClick={() => setReplaceId(replaceId === document.id ? null : document.id)}>
                      {replaceId === document.id ? "Cancel replacement" : "Replace"}
                    </button>
                    <button type="button" disabled={busy !== null} className="text-link text-danger"
                      onClick={() => void remove(document)}>
                      Delete
                    </button>
                  </div>
                  {replaceId === document.id && (
                    <form method="post" className="replacement-form" onSubmit={(event) => void upload(event, document.id)}>
                      <label className="field-label">
                        Replacement PDF
                        <input name="pdf" type="file" accept=".pdf,application/pdf" required
                          disabled={busy !== null} className="file-input" />
                      </label>
                      <button disabled={busy !== null} className="button button-secondary">
                        {busy === document.id ? "Indexing replacement…" : "Replace PDF"}
                      </button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
}
