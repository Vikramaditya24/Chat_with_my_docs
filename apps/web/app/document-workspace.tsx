"use client";

import { useCallback, useState } from "react";
import { ChatPanel } from "./chat-panel";
import { DocumentsPanel } from "./documents-panel";

export function DocumentWorkspace() {
  const [revision, setRevision] = useState(0);
  const resetChat = useCallback(() => setRevision((value) => value + 1), []);

  return (
    <>
      <DocumentsPanel onDocumentsChanged={resetChat} />
      <ChatPanel key={revision} />
    </>
  );
}
