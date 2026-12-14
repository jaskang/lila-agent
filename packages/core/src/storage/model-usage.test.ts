import { describe, expect, it } from "vitest";
import { createUsageTrackingMiddleware, type ModelUsageEvent } from "../model/gateway.js";
import { openCoreDatabase } from "./db.js";
import { ModelUsageRepository } from "./model-usage.js";

describe("ModelUsageRepository", () => {
  it("aggregates totals, daily buckets, providers, and profiles within range", () => {
    const db = openCoreDatabase(":memory:");
    const repo = new ModelUsageRepository(db);
    const now = new Date(2026, 11, 14, 15, 0, 0); // 2026-12-14 15:00 local

    const today = new Date(2026, 11, 14, 10, 0, 0).toISOString();
    const twoDaysAgo = new Date(2026, 11, 12, 11, 0, 0).toISOString();
    const tenDaysAgo = new Date(2026, 11, 4, 11, 0, 0).toISOString();

    repo.record({
      profile: "lead",
      providerId: "chatgpt-1",
      providerName: "ChatGPT · user@example.com · 2c827",
      providerKind: "chatgpt",
      modelId: "gpt-6.3-astra",
      inputTokens: 1000,
      outputTokens: 200,
      cachedInputTokens: 400,
      latencyMs: 800,
      createdAt: today,
    });
    repo.record({
      profile: "worker_coding",
      providerId: "deepseek",
      providerName: "DeepSeek",
      providerKind: "deepseek",
      modelId: "deepseek-chat",
      inputTokens: 2000,
      outputTokens: 500,
      cachedInputTokens: 1000,
      latencyMs: 1200,
      createdAt: twoDaysAgo,
    });
    repo.record({
      profile: "utility",
      providerId: "deepseek",
      providerName: "DeepSeek",
      providerKind: "deepseek",
      modelId: "deepseek-chat",
      inputTokens: 5000,
      outputTokens: 500,
      latencyMs: 600,
      createdAt: tenDaysAgo,
    });

    const summary7d = repo.getSummary("7d", now);
    expect(summary7d.daily).toHaveLength(7);
    expect(summary7d.totals).toEqual({
      inputTokens: 3000,
      outputTokens: 700,
      cachedInputTokens: 1400,
      totalTokens: 3700,
      requests: 2,
      avgLatencyMs: 1000,
    });
    expect(summary7d.byProvider.map((p) => p.modelId)).toEqual(["deepseek-chat", "gpt-6.3-astra"]);
    expect(summary7d.byProfile.map((p) => p.profile)).toEqual(["worker_coding", "lead"]);

    const summaryToday = repo.getSummary("today", now);
    expect(summaryToday.daily).toHaveLength(1);
    expect(summaryToday.totals.requests).toBe(1);
    expect(summaryToday.totals.totalTokens).toBe(1200);

    db.close();
  });
});

describe("createUsageTrackingMiddleware", () => {
  it("records token usage from both generate and stream finish events", async () => {
    const events: ModelUsageEvent[] = [];
    const middleware = createUsageTrackingMiddleware(
      {
        profile: "lead",
        providerId: "deepseek",
        providerName: "DeepSeek",
        providerKind: "deepseek",
        modelId: "deepseek-chat",
      },
      (event) => events.push(event),
    );

    const usagePayload = {
      inputTokens: { total: 120, noCache: 80, cacheRead: 40, cacheWrite: 0 },
      outputTokens: { total: 30, text: 30, reasoning: 0 },
    };

    await middleware.wrapGenerate!({
      doGenerate: async () => ({ usage: usagePayload }) as never,
      doStream: async () => ({}) as never,
      params: {} as never,
      model: {} as never,
    });

    const streamRes = await middleware.wrapStream!({
      doGenerate: async () => ({}) as never,
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: "text-delta", id: "1", delta: "hi" });
            controller.enqueue({
              type: "finish",
              usage: usagePayload,
              finishReason: { unified: "stop", raw: "stop" },
            });
            controller.close();
          },
        }),
      }) as never,
      params: {} as never,
      model: {} as never,
    });

    const reader = streamRes.stream.getReader();
    while (!(await reader.read()).done) {
      // drain stream
    }

    expect(events).toHaveLength(2);
    for (const ev of events) {
      expect(ev.inputTokens).toBe(120);
      expect(ev.outputTokens).toBe(30);
      expect(ev.cachedInputTokens).toBe(40);
      expect(ev.totalTokens).toBe(150);
    }
  });
});
