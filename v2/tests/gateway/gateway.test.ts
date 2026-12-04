// Task 15: Cloudflare Workers-style relay gateway tested with stub AI providers (no live API or billing).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildGroundedContext } from "../../gateway/context.ts";
import type { ConferenceAiProvider, GatewayMetricEvent } from "../../gateway/types.ts";
import gatewayDefault, { createGatewayHandler, createMemoryRateLimiter } from "../../gateway/worker.ts";
import type { SyntheticCase } from "../../src/clinician/model/caseTypes.ts";
import { parseCaseFile } from "../../src/clinician/model/parseContent.ts";

const loadRealCase = (id: string): SyntheticCase => {
  const raw: unknown = JSON.parse(readFileSync(new URL(`../../data/clinician/cases/${id}.json`, import.meta.url), "utf8"));
  const parsed = parseCaseFile(raw, `${id}.json`);
  if (parsed.value === undefined) {
    throw new Error(`failed to parse ${id}`);
  }
  return parsed.value;
};

const cases = ["C-01", "C-02", "C-03", "C-04", "C-05"].map(loadRealCase);
const case01 = cases[0];
if (case01 === undefined) {
  throw new Error("missing C-01");
}
const topic01 = case01.conference.topics[0];
if (topic01 === undefined) {
  throw new Error("missing topic");
}

const makeRequest = (body: unknown, method = "POST", clientIp = "198.51.100.1"): Request =>
  new Request("https://gateway.example/conference", {
    method,
    headers: { "content-type": "application/json", "cf-connecting-ip": clientIp },
    ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  });

describe("gateway context builder", () => {
  it("builds grounding strictly from the synthetic case facts, baseline, lenses, forbiddenLeaps and chosen topic", () => {
    const context = buildGroundedContext(case01, topic01);
    expect(context.caseId).toBe("C-01");
    expect(context.topicId).toBe(topic01.id);
    expect(context.facts).toHaveLength(case01.facts.length);
    expect(context.forbiddenLeaps).toEqual(case01.forbiddenLeaps);
    expect(context.promptText).toContain("F01");
    expect(context.promptText).toContain(topic01.question);
  });
});

describe("gateway worker handler (with stub AI provider)", () => {
  it("returns 200 with gated debate on a valid stub AI response and logs anonymous metrics without body text", async () => {
    const metrics: GatewayMetricEvent[] = [];
    const okProvider: ConferenceAiProvider = {
      generate: () => Promise.resolve(topic01.fixedDebate),
    };
    const handler = createGatewayHandler({
      cases,
      provider: okProvider,
      rateLimiter: createMemoryRateLimiter({ maxRequests: 5, windowMs: 60_000 }),
      onMetric: (event) => metrics.push(event),
    });

    const response = await handler.fetch(makeRequest({ kind: "clinician_conference", caseId: "C-01", topic: topic01.id }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(topic01.fixedDebate);
    expect(metrics).toHaveLength(1);
    expect(metrics[0]?.outcome).toBe("ok");
    expect(metrics[0]?.caseId).toBe("C-01");
    expect(JSON.stringify(metrics[0])).not.toContain("確認");
  });

  it("blocks fabricated AI output at the gateway with 502 and records anonymous rejection reasons", async () => {
    const metrics: GatewayMetricEvent[] = [];
    const badProvider: ConferenceAiProvider = {
      generate: () =>
        Promise.resolve({
          ...topic01.fixedDebate,
          turns: topic01.fixedDebate.turns.map((turn, idx) =>
            idx === 0 ? { ...turn, statement: "セルトラリン 50mg を開始すべき（F99）。", factIds: ["F99"] } : turn,
          ),
        }),
    };
    const handler = createGatewayHandler({
      cases,
      provider: badProvider,
      rateLimiter: createMemoryRateLimiter({ maxRequests: 5, windowMs: 60_000 }),
      onMetric: (event) => metrics.push(event),
    });

    const response = await handler.fetch(makeRequest({ kind: "clinician_conference", caseId: "C-01", topic: topic01.id }));
    expect(response.status).toBe(502);
    expect(metrics[0]?.outcome).toBe("gate_rejected");
    expect(metrics[0]?.rejectionKinds).toContain("unknown_fact_id");
    expect(metrics[0]?.rejectionKinds).toContain("clinical_guard");
    expect(JSON.stringify(metrics[0])).not.toContain("セルトラリン");
  });

  it("rejects non-POST, forbidden/personal payload fields, and unknown cases or topics", async () => {
    const okProvider: ConferenceAiProvider = { generate: () => Promise.resolve(topic01.fixedDebate) };
    const handler = createGatewayHandler({
      cases,
      provider: okProvider,
      rateLimiter: createMemoryRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
    });

    expect((await handler.fetch(makeRequest(undefined, "GET"))).status).toBe(405);
    expect((await handler.fetch(makeRequest("not-json"))).status).toBe(400);
    expect(
      (
        await handler.fetch(
          makeRequest({
            kind: "clinician_conference",
            caseId: "C-01",
            topic: topic01.id,
            personalResource: { origin: "personal_resource", title: "秘密" },
          }),
        )
      ).status,
    ).toBe(400);
    expect((await handler.fetch(makeRequest({ kind: "clinician_conference", caseId: "C-06", topic: "topic-x" }))).status).toBe(404);
    expect((await handler.fetch(makeRequest({ kind: "clinician_conference", caseId: "C-01", topic: "topic-unknown" }))).status).toBe(404);
  });

  it("enforces rate limits with 429 and default unconfigured worker returns 503 without external calls", async () => {
    const okProvider: ConferenceAiProvider = { generate: () => Promise.resolve(topic01.fixedDebate) };
    const handler = createGatewayHandler({
      cases,
      provider: okProvider,
      rateLimiter: createMemoryRateLimiter({ maxRequests: 2, windowMs: 60_000 }),
    });
    const body = { kind: "clinician_conference", caseId: "C-01", topic: topic01.id };
    expect((await handler.fetch(makeRequest(body, "POST", "203.0.113.5"))).status).toBe(200);
    expect((await handler.fetch(makeRequest(body, "POST", "203.0.113.5"))).status).toBe(200);
    expect((await handler.fetch(makeRequest(body, "POST", "203.0.113.5"))).status).toBe(429);

    const unconfigured = await gatewayDefault.fetch(makeRequest(body));
    expect(unconfigured.status).toBe(503);
  });
});
