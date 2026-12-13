import type { PendingItem as CorePendingItem } from "@lila/protocol";
import { describe, expect, it } from "vitest";
import {
  buildPendingResolvePayload,
  mapCorePendingToUiPending,
  mergePendingDraft,
  resolveSuccessLabel,
} from "./pending-mapper";

describe("pending-mapper (shared Core -> UI approval mapping)", () => {
  it("maps GitHub create_issue multi-field preview, action label, edits payload, and execution receipt", () => {
    const coreItem: CorePendingItem = {
      id: "pend-gh-1",
      spaceId: "work",
      topicId: "mall",
      taskId: null,
      botId: "lead",
      kind: "action_approval",
      title: "在 GitHub 仓库 acme/app 创建 Issue",
      status: "pending",
      createdAt: "2026-12-11T10:00:00.000Z",
      preview: {
        summary: "在 GitHub 仓库 acme/app 创建 Issue",
        connectorId: "github",
        connectorName: "GitHub",
        actionName: "create_issue",
        fields: [
          { label: "目标仓库", value: "acme/app" },
          { label: "标题", value: "修复并发登录掉线", editable: true, fieldKey: "title" },
          { label: "正文", value: "详细复现步骤与预期行为", editable: true, fieldKey: "body" },
        ],
        warning: "将在远程 GitHub 仓库公开发布新 Issue。",
      },
    };

    const uiItem = mapCorePendingToUiPending(coreItem);
    const localDraft = { ...uiItem, edited: true, draft: "重连前的修改" };
    expect(mergePendingDraft(uiItem, localDraft).draft).toBe(localDraft.draft);
    const approved = mapCorePendingToUiPending({ ...coreItem, status: "approved" });
    expect(mergePendingDraft(approved, localDraft)).toBe(approved);
    expect(uiItem.confirmLabel).toBe("创建 Issue");
    expect(uiItem.fields).toHaveLength(3);
    expect(uiItem.shortMeta).toBe("目标仓库：acme/app");
    expect(uiItem.fieldEdits).toEqual({
      title: "修复并发登录掉线",
      body: "详细复现步骤与预期行为",
    });

    // Simulate user editing body before approval
    const editedItem = {
      ...uiItem,
      fieldEdits: {
        ...uiItem.fieldEdits,
        body: "补充：需要在今天 16:00 前合入",
      },
    };
    const built = buildPendingResolvePayload(editedItem);
    expect(built.decisionSuffix).toBe("edited");
    expect(built.payload.edits).toEqual({
      title: "修复并发登录掉线",
      body: "补充：需要在今天 16:00 前合入",
    });

    // Succeeded execution result exposes receipt link and label
    const succeededUi = mapCorePendingToUiPending({
      ...coreItem,
      status: "approved",
      executionResult: {
        status: "succeeded",
        ok: true,
        output: { number: 42, url: "https://github.com/acme/app/issues/42" },
      },
    });
    expect(succeededUi.executionStatus).toBe("succeeded");
    expect(succeededUi.receiptUrl).toBe("https://github.com/acme/app/issues/42");
    expect(succeededUi.receiptLabel).toBe("#42");
    expect(resolveSuccessLabel(succeededUi)).toBe("已创建 #42");

    // Failed execution result preserves error message
    const failedUi = mapCorePendingToUiPending({
      ...coreItem,
      status: "approved",
      executionResult: {
        status: "failed",
        ok: false,
        error: "403 Forbidden",
      },
    });
    expect(failedUi.executionStatus).toBe("failed");
    expect(failedUi.executionError).toBe("403 Forbidden");
  });
});
