"use client";

import { useCallback, useState } from "react";
import { ChatPanel } from "./chat-panel";
import { DocumentsPanel } from "./documents-panel";

export function DocumentWorkspace() {
  const [revision, setRevision] = useState(0);
  const resetChat = useCallback(() => setRevision((value) => value + 1), []);

  return (
    <div className="workspace-grid">
      <nav className="workspace-nav" aria-label="Workspace sections">
        <a href="#document-library">Documents</a>
        <a href="#document-chat">Ask a question</a>
      </nav>
      <DocumentsPanel onDocumentsChanged={resetChat} />
      <ChatPanel key={revision} />
    </div>
  );
}
