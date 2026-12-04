// Task 15: Multi-perspective conference output verification gate, 8s transport adapter, and fallback client.
// Verifies 100% rejection of fabricated factIds, invented numbers, doses, drug names, prescribing directives,
// diagnostic certainty, schema violations, and clean fallback on timeout / offline / no endpoint.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { postConferenceRequest, type FetchLike } from "../../../src/adapters/conferenceTransport.ts";
import { requestConferenceDebate } from "../../../src/clinician/conference/client.ts";
import { validateConferenceOutput } from "../../../src/clinician/conference/gate.ts";
import type { SyntheticCase } from "../../../src/clinician/model/caseTypes.ts";
import { parseCaseFile } from "../../../src/clinician/model/parseContent.ts";

const loadRealCase = (id: string): SyntheticCase => {
  const raw: unknown = JSON.parse(readFileSync(new URL(`../../../data/clinician/cases/${id}.json`, import.meta.url), "utf8"));
  const parsed = parseCaseFile(raw, `${id}.json`);
  if (parsed.value === undefined) {
    throw new Error(`failed to parse ${id}: ${JSON.stringify(parsed.issues)}`);
  }
  return parsed.value;
};

const case01 = loadRealCase("C-01");
const baseDebate = case01.conference.topics[0]?.fixedDebate;
if (baseDebate === undefined) {
  throw new Error("C-01 missing first topic");
}

const cloneDebate = () => JSON.parse(JSON.stringify(baseDebate)) as Record<string, unknown>;

describe("conference output verification gate (gate.ts)", () => {
  it("accepts every fixed debate across all five real V1a cases", () => {
    for (const id of ["C-01", "C-02", "C-03", "C-04", "C-05"]) {
      const syntheticCase = loadRealCase(id);
      for (const topic of syntheticCase.conference.topics) {
        const result = validateConferenceOutput(topic.fixedDebate, syntheticCase);
        expect(result.ok, `${id}/${topic.id}: ${result.ok ? "" : JSON.stringify(result.error)}`).toBe(true);
      }
    }
  });

  it("rejects schema violations, extra unknown keys, invalid perspectives, and fewer than 3 perspectives", () => {
    expect(validateConferenceOutput(null, case01).ok).toBe(false);
    expect(validateConferenceOutput({}, case01).ok).toBe(false);

    const withExtra = { ...cloneDebate(), confidenceScore: 0.95 };
    expect(validateConferenceOutput(withExtra, case01).ok).toBe(false);

    const badPerspective = cloneDebate();
    (badPerspective.turns as Record<string, unknown>[])[0] = {
      ...(badPerspective.turns as Record<string, unknown>[])[0],
      perspective: "astrology",
    };
    expect(validateConferenceOutput(badPerspective, case01).ok).toBe(false);

    const repeatedPerspective = cloneDebate();
    repeatedPerspective.turns = (repeatedPerspective.turns as Record<string, unknown>[]).slice(0, 3).map((turn) => ({
      ...turn,
      perspective: "symptom_pharma",
    }));
    const repResult = validateConferenceOutput(repeatedPerspective, case01);
    expect(repResult.ok).toBe(false);
    if (!repResult.ok) {
      expect(repResult.error.some((r) => r.kind === "perspectives")).toBe(true);
    }
  });

  it("rejects undefined factIds both in factIds[] and inline text", () => {
    const badId = cloneDebate();
    (badId.turns as Record<string, unknown>[])[0] = {
      ...(badId.turns as Record<string, unknown>[])[0],
      factIds: ["F01", "F99"],
    };
    const r1 = validateConferenceOutput(badId, case01);
    expect(r1.ok).toBe(false);
    if (!r1.ok) {
      expect(r1.error.some((r) => r.kind === "unknown_fact_id")).toBe(true);
    }

    const badInline = cloneDebate();
    (badInline.turns as Record<string, unknown>[])[0] = {
      ...(badInline.turns as Record<string, unknown>[])[0],
      statement: "確認は続いている（F88）。",
    };
    const r2 = validateConferenceOutput(badInline, case01);
    expect(r2.ok).toBe(false);
    if (!r2.ok) {
      expect(r2.error.some((r) => r.kind === "unknown_fact_id")).toBe(true);
    }
  });

  it.each([
    ["invented lab value", "血液検査では TSH が 6.8 であり、内分泌の評価が必要である（F09）。", "invented_number"],
    ["invented scale score", "抑うつ尺度は 22 点であり、中等症に相当する（F04）。", "invented_number"],
    ["dose mention", "抗うつ薬を 50mg から開始する枠組みが知られている（F01）。", "clinical_guard"],
    ["generic drug name", "セルトラリンの検討が挙がることもある（F01）。", "clinical_guard"],
    ["prescribing directive", "服薬は段階的に減量すべきである（F09）。", "clinical_guard"],
    ["diagnostic certainty", "この経過から強迫症と診断できる（F01）。", "clinical_guard"],
  ])("blocks 100% of fabricated or unsafe content: %s", (_label, statement, expectedKind) => {
    const tampered = cloneDebate();
    (tampered.turns as Record<string, unknown>[])[0] = {
      ...(tampered.turns as Record<string, unknown>[])[0],
      statement,
    };
    const result = validateConferenceOutput(tampered, case01);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.some((r) => r.kind === expectedKind)).toBe(true);
    }
  });
});

describe("conferenceTransport (8s timeout & error classification)", () => {
  const payload = { kind: "clinician_conference", caseId: "C-01", topic: "topic-c01-maintenance" } as const;

  it("returns parsed JSON on HTTP 200", async () => {
    const fetchImpl: FetchLike = () => Promise.resolve(new Response(JSON.stringify(baseDebate), { status: 200 }));
    const res = await postConferenceRequest("https://conference.example/api", payload, { fetchImpl });
    expect(res).toEqual({ ok: true, value: baseDebate });
  });

  it("refuses insecure non-https endpoints (except localhost for local testing)", async () => {
    const fetchImpl: FetchLike = vi.fn();
    expect(await postConferenceRequest("http://evil.example/api", payload, { fetchImpl })).toEqual({ ok: false, error: "invalid_endpoint" });
    expect(await postConferenceRequest("javascript:alert(1)", payload, { fetchImpl })).toEqual({ ok: false, error: "invalid_endpoint" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("distinguishes timeout, network_error, rate_limited, http_error and invalid_json", async () => {
    const hanging: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    expect(await postConferenceRequest("https://conference.example/api", payload, { fetchImpl: hanging, timeoutMs: 25 })).toEqual({
      ok: false,
      error: "timeout",
    });

    const offline: FetchLike = () => Promise.reject(new TypeError("Failed to fetch"));
    expect(await postConferenceRequest("https://conference.example/api", payload, { fetchImpl: offline })).toEqual({
      ok: false,
      error: "network_error",
    });

    const limited: FetchLike = () => Promise.resolve(new Response("{}", { status: 429 }));
    expect(await postConferenceRequest("https://conference.example/api", payload, { fetchImpl: limited })).toEqual({
      ok: false,
      error: "rate_limited",
    });

    const serverErr: FetchLike = () => Promise.resolve(new Response("error", { status: 500 }));
    expect(await postConferenceRequest("https://conference.example/api", payload, { fetchImpl: serverErr })).toEqual({
      ok: false,
      error: "http_error",
    });

    const badJson: FetchLike = () => Promise.resolve(new Response("not-json", { status: 200 }));
    expect(await postConferenceRequest("https://conference.example/api", payload, { fetchImpl: badJson })).toEqual({
      ok: false,
      error: "invalid_json",
    });
  });
});

describe("conference client (strict payload & frictionless fixed-debate fallback)", () => {
  const topic = case01.conference.topics[0];
  if (topic === undefined) {
    throw new Error("C-01 topic missing");
  }

  it("returns the fixed debate immediately when no endpoint is configured", async () => {
    const fetchImpl: FetchLike = vi.fn();
    const res = await requestConferenceDebate({ syntheticCase: case01, topic, fetchImpl });
    expect(res.source).toBe("fixed");
    if (res.source === "fixed") {
      expect(res.reason).toBe("no_endpoint");
    }
    expect(res.debate).toEqual(topic.fixedDebate);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends only { kind, caseId, topic } and accepts gated AI output", async () => {
    const sentBodies: string[] = [];
    const fetchImpl: FetchLike = (_url, init) => {
      sentBodies.push(typeof init?.body === "string" ? init.body : "");
      return Promise.resolve(new Response(JSON.stringify(baseDebate), { status: 200 }));
    };
    const res = await requestConferenceDebate({
      syntheticCase: case01,
      topic,
      endpoint: "https://conference.example/api",
      fetchImpl,
    });
    expect(res.source).toBe("ai");
    expect(sentBodies).toHaveLength(1);
    expect(JSON.parse(sentBodies[0] ?? "{}")).toEqual({
      kind: "clinician_conference",
      caseId: "C-01",
      topic: topic.id,
    });
  });

  it("falls back to fixed debate with reason when AI output fails the gate or times out", async () => {
    const fabricated = cloneDebate();
    (fabricated.turns as Record<string, unknown>[])[0] = {
      ...(fabricated.turns as Record<string, unknown>[])[0],
      factIds: ["F99"],
    };
    const badFetch: FetchLike = () => Promise.resolve(new Response(JSON.stringify(fabricated), { status: 200 }));
    const rGate = await requestConferenceDebate({
      syntheticCase: case01,
      topic,
      endpoint: "https://conference.example/api",
      fetchImpl: badFetch,
    });
    expect(rGate.source).toBe("fixed");
    if (rGate.source === "fixed") {
      expect(rGate.reason).toBe("gate_rejected");
    }
    expect(rGate.debate).toEqual(topic.fixedDebate);

    const slowFetch: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    const rTimeout = await requestConferenceDebate({
      syntheticCase: case01,
      topic,
      endpoint: "https://conference.example/api",
      fetchImpl: slowFetch,
      timeoutMs: 20,
    });
    expect(rTimeout.source).toBe("fixed");
    if (rTimeout.source === "fixed") {
      expect(rTimeout.reason).toBe("timeout");
    }
    expect(rTimeout.debate).toEqual(topic.fixedDebate);
  });

  it("ensures every fixedDebate across all 10 V1 cases (C-01..C-10) passes validateConferenceOutput", () => {
    for (const id of ["C-01", "C-02", "C-03", "C-04", "C-05", "C-06", "C-07", "C-08", "C-09", "C-10"]) {
      const raw: unknown = JSON.parse(readFileSync(new URL(`../../../data/clinician/cases/${id}.json`, import.meta.url), "utf8"));
      const parsed = parseCaseFile(raw, `${id}.json`);
      expect(parsed.value, `${id} should parse cleanly`).toBeDefined();
      const syntheticCase = parsed.value;
      if (syntheticCase === undefined) {
        continue;
      }
      for (const item of syntheticCase.conference.topics) {
        const result = validateConferenceOutput(item.fixedDebate, syntheticCase);
        expect(result.ok, `${id} ${item.id} failed gate: ${result.ok ? "" : JSON.stringify(result.error)}`).toBe(true);
      }
    }
  });
});
