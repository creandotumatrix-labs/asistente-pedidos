import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import { runAgent } from "../src/agent.ts";
import { newSession } from "../src/session.ts";

test("OpenRouter uses only its key and receives the result of a catalog tool", async (t) => {
  process.env.DATABASE_URL = "postgres://unused/unused";
  process.env.OPENROUTER_API_KEY = "router-test-key";
  process.env.ANTHROPIC_API_KEY = "direct-test-key";
  process.env.ANTHROPIC_AUTH_TOKEN = "direct-test-token";
  process.env.MODEL = "direct-test-model";
  delete process.env.OPENROUTER_MODEL;

  t.mock.method(pg.Pool.prototype, "query", async () => ({ rows: [] }));
  const requests: Array<{ url: string; headers: Headers; body: Record<string, unknown> }> = [];
  const fetchStub: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const body = await request.json() as Record<string, unknown>;
    requests.push({ url: request.url, headers: request.headers, body });

    const first = requests.length === 1;
    return Response.json({
      role: "assistant",
      stop_reason: first ? "tool_use" : "end_turn",
      content: first
        ? [{ type: "tool_use", id: "menu-call", name: "get_menu", input: {} }]
        : [{ type: "text", text: "Consulté el menú." }],
    });
  };
  t.mock.method(globalThis, "fetch", fetchStub);

  const session = newSession("provider-test", "taqueria-el-pastor", "Test");
  const replies = await runAgent(session, "¿Qué hay en el menú?", () => {});

  assert.deepEqual(replies, ["Consulté el menú."]);
  assert.equal(requests.length, 2);
  for (const request of requests) {
    assert.equal(request.url, "https://openrouter.ai/api/v1/messages");
    assert.equal(request.headers.get("authorization"), "Bearer router-test-key");
    assert.equal(request.headers.has("x-api-key"), false);
    assert.equal(request.body.model, "google/gemini-3.1-flash-lite");
  }
  const messages = requests[1].body.messages as Array<{ content: Array<Record<string, unknown>> }>;
  assert.equal(messages.at(-1)?.content[0].type, "tool_result");
  assert.equal(messages.at(-1)?.content[0].tool_use_id, "menu-call");
});
