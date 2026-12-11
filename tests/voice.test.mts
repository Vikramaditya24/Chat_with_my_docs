import assert from "node:assert/strict";
import test from "node:test";
import { createAnswerService, type Evidence } from "../apps/api/src/answer-service.ts";
import { requestChatAnswer } from "../apps/web/app/chat-request.ts";
import { createVoiceCapture, shouldFinishVoicePress, type BrowserRecognition, type VoiceOutcome } from "../apps/web/app/voice-capture.ts";

function recognitionStub() {
  const events: string[] = [];
  const recognition: BrowserRecognition = {
    lang: "en",
    continuous: true,
    interimResults: true,
    onstart: null,
    onresult: null,
    onerror: null,
    onend: null,
    start: () => events.push("start"),
    stop: () => events.push("stop"),
    abort: () => events.push("abort"),
  };
  return { recognition, events };
}

test("tap starts recording, a second tap finishes it, and a hold finishes on release", () => {
  assert.equal(shouldFinishVoicePress(80, false), false);
  assert.equal(shouldFinishVoicePress(80, true), true);
  assert.equal(shouldFinishVoicePress(800, false), true);
});

test("push-to-talk combines finalized phrases across pauses into one transcript", () => {
  const { recognition, events } = recognitionStub();
  const outcomes: VoiceOutcome[] = [];
  const capture = createVoiceCapture(recognition, (result) => outcomes.push(result));
  capture.start();
  assert.equal(recognition.continuous, true);
  assert.equal(recognition.interimResults, false);
  recognition.onstart?.();
  recognition.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: "How many" } }] });
  const first = { isFinal: true, 0: { transcript: "  How many Harbor lanterns  " } };
  const second = { isFinal: true, 0: { transcript: "  are on hand?  " } };
  recognition.onresult?.({ resultIndex: 0, results: [first] });
  assert.deepEqual(events, ["start"]);
  assert.deepEqual(outcomes, []);
  recognition.onresult?.({ resultIndex: 1, results: [first, second] });
  recognition.onresult?.({ resultIndex: 0, results: [first, second] });
  capture.stop();
  capture.stop();
  assert.deepEqual(events, ["start", "stop"]);
  assert.deepEqual(outcomes, []);
  recognition.onend?.();
  assert.deepEqual(outcomes, [{ kind: "transcript", text: "How many Harbor lanterns are on hand?" }]);
});

test("a quick release waits for start, then treats a blank final transcript as empty", () => {
  const { recognition, events } = recognitionStub();
  const outcomes: VoiceOutcome[] = [];
  const capture = createVoiceCapture(recognition, (result) => outcomes.push(result));
  capture.start();
  capture.stop();
  assert.deepEqual(events, ["start"]);
  recognition.onstart?.();
  assert.deepEqual(events, ["start", "stop"]);
  recognition.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "  " } }] });
  recognition.onend?.();
  assert.deepEqual(outcomes, [{ kind: "empty" }]);
});

test("permission failure and cancellation discard any transcript", () => {
  const denied = recognitionStub();
  const outcomes: VoiceOutcome[] = [];
  createVoiceCapture(denied.recognition, (result) => outcomes.push(result)).start();
  denied.recognition.onerror?.({ error: "not-allowed" });
  denied.recognition.onend?.();

  const allowed = recognitionStub();
  const capture = createVoiceCapture(allowed.recognition, (result) => outcomes.push(result));
  capture.start();
  allowed.recognition.onstart?.();
  allowed.recognition.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "Discard me" } }] });
  capture.cancel();
  allowed.recognition.onend?.();
  assert.deepEqual(allowed.events, ["start", "abort"]);
  assert.deepEqual(outcomes, [{ kind: "permission" }, { kind: "cancelled" }]);
});

const evidence: Evidence = {
  chunkId: "lanterns",
  filename: "north-jetty-inventory.pdf",
  pageNumber: 2,
  excerpt: "Equipment | Units on hand\nHarbor lantern | 37",
};
const question = "How many Harbor lanterns?";
const accountId = "signed-in-account";

function stubChatEndpoint(answer: ReturnType<typeof createAnswerService>): typeof fetch {
  return async (input, options) => {
    assert.equal(input, "/api/chat");
    assert.equal(options?.method, "POST");
    assert.deepEqual(JSON.parse(String(options?.body)), { question });
    const result = await answer(accountId, question);
    return result.status === "retrieval_error"
      ? Response.json({ ...result, error: "Evidence could not be retrieved." }, { status: 503 })
      : Response.json(result);
  };
}

test("speech waits for retrieval, generation and validation on the shared chat path", async () => {
  const retrieval = Promise.withResolvers<Evidence[]>();
  const validationStarted = Promise.withResolvers<void>();
  const validation = Promise.withResolvers<boolean>();
  const spoken: string[] = [];
  let modelCalls = 0;
  const answer = createAnswerService({
    retrieve(account, input) {
      assert.equal(account, accountId);
      assert.equal(input, question);
      return retrieval.promise;
    },
    async generate(input, evidenceFromRetrieval) {
      modelCalls++;
      assert.equal(input, question);
      assert.deepEqual(evidenceFromRetrieval, [evidence]);
      return { status: "answered", answer: "37 units.", citationIds: [evidence.chunkId] };
    },
    citationsAreCurrent(account, ids) {
      assert.equal(account, accountId);
      assert.deepEqual(ids, [evidence.chunkId]);
      validationStarted.resolve();
      return validation.promise;
    },
  });

  const response = requestChatAnswer(question, new AbortController().signal, (text) => spoken.push(text), stubChatEndpoint(answer));
  await Promise.resolve();
  assert.equal(modelCalls, 0, "Retrieval is pending.");
  assert.deepEqual(spoken, []);
  retrieval.resolve([evidence]);

  await Promise.race([validationStarted.promise, response.then(() => assert.fail("The response finished before validation."))]);
  assert.equal(modelCalls, 1);
  assert.deepEqual(spoken, [], "Citation validation is still pending.");
  validation.resolve(true);

  assert.deepEqual(await response, { status: "answered", answer: "37 units.", citations: [evidence] });
  assert.deepEqual(spoken, ["37 units."]);
});

test("failed retrieval produces neither a model call nor a factual spoken answer", async () => {
  const retrieval = Promise.withResolvers<Evidence[]>();
  const spoken: string[] = [];
  let modelCalls = 0;
  const answer = createAnswerService({
    retrieve: () => retrieval.promise,
    async generate() {
      modelCalls++;
      throw new Error("The model must not run after failed retrieval.");
    },
    async citationsAreCurrent() {
      return assert.fail("No citations should be validated.");
    },
  });
  const response = requestChatAnswer(question, new AbortController().signal, (text) => spoken.push(text), stubChatEndpoint(answer));
  assert.equal(modelCalls, 0);
  retrieval.reject(new Error("Retrieval unavailable."));
  assert.deepEqual(await response, { error: "Evidence could not be retrieved." });
  assert.equal(modelCalls, 0);
  assert.deepEqual(spoken, []);
});

test("abstentions, stale sources and aborted requests stay silent", async () => {
  const spoken: string[] = [];
  const say = (text: string) => spoken.push(text);
  const controller = new AbortController();
  const abstain = await requestChatAnswer(question, controller.signal, say, async () =>
    Response.json({ status: "insufficient_evidence", answer: "I couldn’t find enough evidence.", citations: [] }));
  assert.equal(typeof abstain === "object" ? abstain.status : undefined, "insufficient_evidence");
  const stale = await requestChatAnswer(question, controller.signal, say, async () =>
    Response.json({ status: "sources_changed", error: "Ask again." }, { status: 409 }));
  assert.deepEqual(stale, { error: "Ask again." });

  const aborted = await requestChatAnswer(question, controller.signal, say, async () => {
    controller.abort();
    return Response.json({ status: "answered", answer: "37 units.", citations: [evidence] });
  });
  assert.equal(aborted, undefined);
  assert.deepEqual(spoken, []);
});
