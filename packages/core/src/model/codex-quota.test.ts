import { describe, expect, it, vi } from "vitest";
import { CodexQuotaReader } from "./codex-quota.js";

const email = "me@example.com";
const personal = { type: "chatgpt", email, planType: "plus" };
const reset = Math.ceil(Date.now() / 1000) + 3600;
const week = { usedPercent: 78, windowDurationMins: 10080, resetsAt: reset };

function fixture(limits: unknown, account: unknown = personal) {
  const calls: string[] = [];
  const close = vi.fn();
  const connect = vi.fn(() => ({
    close,
    notify: vi.fn(),
    async request<T>(method: string) {
      calls.push(method);
      if (method === "account/read")
        return { account, workspaceRouting: { chatgptAccountId: "one" } } as T;
      if (method === "account/rateLimits/read") return limits as T;
      return {} as T;
    },
  }));
  return { reader: new CodexQuotaReader(connect), calls, close, connect };
}

describe("Codex 共享额度", () => {
  it("合并同一 Pro 账号的并发查询，主窗口为每周时只显示周额度", async () => {
    const { reader, connect, close } = fixture(
      {
        accountId: "one",
        rateLimits: { limitId: "other", primary: { ...week, usedPercent: 0 } },
        rateLimitsByLimitId: { codex: { planType: "pro", primary: week, secondary: null } },
      },
      { ...personal, planType: "pro" },
    );
    const [a, b] = await Promise.all([reader.read(email), reader.read(email.toUpperCase())]);
    expect(a).toEqual({
      status: "ok",
      plan: "pro",
      updatedAt: expect.any(Number),
      windows: [{ minutes: 10080, remainingPercent: 22, resetsAt: reset * 1000 }],
    });
    expect(b).toEqual(a);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledOnce();
  });

  it("Plus 同时返回 5 小时和每周窗口时分别计算剩余额度", async () => {
    const { reader } = fixture({
      rateLimits: {
        planType: "plus",
        primary: { usedPercent: 18, windowDurationMins: 300 },
        secondary: week,
      },
    });
    expect(await reader.read(email)).toMatchObject({
      status: "ok",
      plan: "plus",
      windows: [
        { minutes: 300, remainingPercent: 82 },
        { minutes: 10080, remainingPercent: 22 },
      ],
    });
  });

  it("保留用尽的窗口，忽略已重置、无效或非 Codex 窗口", async () => {
    const { reader } = fixture({
      rateLimits: {
        primary: { usedPercent: 100, windowDurationMins: 300 },
        secondary: { ...week, resetsAt: 1 },
      },
    });
    expect(await reader.read(email)).toMatchObject({
      status: "ok",
      windows: [{ minutes: 300, remainingPercent: 0 }],
    });
    for (const rateLimits of [
      { primary: { usedPercent: -1 } },
      { limitId: "other", primary: week },
    ]) {
      expect(await fixture({ rateLimits }).reader.read(email)).toEqual({ status: "empty" });
    }
  });

  it("账号不匹配、未登录或组织工作区不明时，不发起额度查询", async () => {
    for (const [account, status] of [
      [{ ...personal, email: "other@example.com" }, "mismatch"],
      [null, "login"],
      [{ type: "apiKey" }, "login"],
      [{ ...personal, planType: "business" }, "workspace"],
    ] as const) {
      const { reader, calls, close } = fixture({}, account);
      expect(await reader.read(email)).toEqual({ status });
      expect(calls).not.toContain("account/rateLimits/read");
      expect(close).toHaveBeenCalledOnce();
    }
  });

  it("拒绝工作区不符或切换工作区前的额度快照", async () => {
    const { reader } = fixture({ accountId: "two", rateLimits: { primary: week } });
    expect(await reader.read(email, "two")).toEqual({ status: "workspace" });
    expect(await reader.read(email, "one")).toEqual({ status: "workspace" });
  });
});
