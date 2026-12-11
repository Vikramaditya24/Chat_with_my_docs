export interface Citation {
  chunkId: string;
  filename: string;
  pageNumber: number;
  excerpt: string;
}

export interface ChatResponse {
  status?: string;
  answer?: string;
  citations?: Citation[];
  error?: string;
}

export async function requestChatAnswer(
  question: string,
  signal: AbortSignal,
  readAloud?: (answer: string) => void,
  fetchChat: typeof fetch = fetch,
): Promise<ChatResponse | "sign-in" | undefined> {
  try {
    const response = await fetchChat("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question }),
      signal,
    });
    if (signal.aborted) return;
    if (response.status === 401) return "sign-in";

    const data: ChatResponse = await response.json();
    if (signal.aborted) return;
    if (!response.ok) return { error: data.error ?? "Could not answer this question." };

    if (data.status === "answered" && data.answer?.trim() && Array.isArray(data.citations) && data.citations.length > 0) {
      try {
        readAloud?.(data.answer);
      } catch {
        // Speech is optional. The grounded text answer should still be displayed.
      }
    }
    return data;
  } catch {
    if (!signal.aborted) return { error: "Chat is temporarily unavailable." };
  }
}
