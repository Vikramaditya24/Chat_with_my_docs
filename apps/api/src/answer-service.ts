export interface Evidence {
  chunkId: string;
  filename: string;
  pageNumber: number;
  excerpt: string;
}

export interface ModelAnswer {
  status: "answered" | "insufficient_evidence";
  answer: string;
  citationIds: string[];
}

export type AnswerResult =
  | { status: "answered"; answer: string; citations: Evidence[] }
  | { status: "insufficient_evidence"; answer: string; citations: [] }
  | { status: "retrieval_error" | "answer_error" | "invalid_citations" | "sources_changed" };

interface AnswerDependencies {
  retrieve(accountId: string, question: string): Promise<Evidence[]>;
  generate(question: string, evidence: readonly Evidence[]): Promise<ModelAnswer>;
  citationsAreCurrent(accountId: string, chunkIds: string[]): Promise<boolean>;
}

function abstain(): AnswerResult {
  return {
    status: "insufficient_evidence",
    answer: "I couldn’t find enough evidence in your documents to answer that.",
    citations: [],
  };
}

export function createAnswerService({ retrieve, generate, citationsAreCurrent }: AnswerDependencies) {
  return async function answerQuestion(accountId: string, question: string): Promise<AnswerResult> {
    let evidence: Evidence[];
    try {
      evidence = await retrieve(accountId, question);
    } catch {
      return { status: "retrieval_error" };
    }
    if (evidence.length === 0) return abstain();

    let result: ModelAnswer;
    try {
      result = await generate(question, evidence);
    } catch {
      return { status: "answer_error" };
    }
    if (result.status === "insufficient_evidence") return abstain();

    const sources = new Map(evidence.map((source) => [source.chunkId, source]));
    const citations: Evidence[] = [];
    for (const id of new Set(result.citationIds)) {
      const source = sources.get(id);
      if (!source) return { status: "invalid_citations" };
      citations.push(source);
    }
    if (!result.answer.trim() || citations.length === 0) return { status: "invalid_citations" };

    try {
      if (!await citationsAreCurrent(accountId, citations.map(({ chunkId }) => chunkId))) {
        return { status: "sources_changed" };
      }
    } catch {
      return { status: "retrieval_error" };
    }
    return { status: "answered", answer: result.answer.trim(), citations };
  };
}
