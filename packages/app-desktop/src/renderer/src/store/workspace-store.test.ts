import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadQueue } from "./outbox";
import { useWorkspaceStore } from "./workspace-store";

const { request, notify, uploadAttachment } = vi.hoisted(() => ({
  request: vi.fn(),
  notify: vi.fn(),
  uploadAttachment: vi.fn(),
}));
vi.mock("@/components/ui/toast", () => ({ toast: { add: notify } }));
vi.mock("@/lib/core-client", () => ({ coreClient: { request, uploadAttachment } }));

const state = useWorkspaceStore.getState;
const memory = { title: "汇报", content: "周五汇总", category: "rule" } as const;
beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("window", {
    lila: {},
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
    },
  });
  useWorkspaceStore.setState(
    {
      ...useWorkspaceStore.getInitialState(),
      coreStatus: "connected",
      coreSynced: true,
    },
    true,
  );
  vi.clearAllMocks();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it("does not simulate approval or memory writes until desktop reconnection and sync finish", async () => {
  const before = state().spaces;
  state().setCoreStatus("reconnecting");
  state().resolvePending("p-wa-1", "approved");
  state().setCoreStatus("connected");
  state().resolvePending("p-wa-1", "rejected");
  expect(await state().upsertMemory(memory)).toBeNull();
  expect(state().spaces).toBe(before);
  expect(state().spaces[0]?.pendingItems.find((p) => p.id === "p-wa-1")?.status).toBe("pending");
  expect(request).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalledWith(expect.objectContaining({ type: "success" }));
});

it("keeps the memory editor open until a valid save is acknowledged", async () => {
  state().addMemory();
  const draft = state().draftMemory;
  expect(draft).toBeTruthy();
  expect(await state().upsertMemory({ ...memory, content: "长".repeat(4200) })).toBeNull();
  expect(request).not.toHaveBeenCalled();
  request.mockRejectedValueOnce(new Error("timeout"));
  expect(await state().upsertMemory(memory)).toBeNull();
  expect(state().draftMemory).toBe(draft);
  request.mockResolvedValueOnce({ memory: { id: "saved" } });
  expect(await state().upsertMemory(memory)).toBe("saved");
  expect(state().draftMemory).toBeNull();
});

it("restores a paused follow-up with its original topic and protects the next draft", () => {
  state().setActiveTopic("bi");
  state().setComposerText("看板汇总");
  state().setActiveTopic("mall");
  state().queueMessage("看板汇总");
  const item = loadQueue().work?.[0];
  expect(item).toMatchObject({ text: "看板汇总", topicId: "bi", paused: true });
  state().setComposerText("另一件事");
  state().popQueuedMessageToDraft(item?.id);
  expect(state().draftsBySpace.work).toBe("另一件事");
  expect(loadQueue().work).toHaveLength(1);
  state().setComposerText("");
  state().popQueuedMessageToDraft(item?.id);
  expect(state().draftTopics.work).toBe("bi");
  expect(state().draftsBySpace.work).toBe("看板汇总");
});

it("pauses on abort and submits only once on explicit resume", async () => {
  state().queueMessage("稍后发送");
  state().handleCoreEvent({
    kind: "event",
    type: "message.completed",
    spaceId: "work",
    message: {
      id: "reply",
      spaceId: "work",
      topicId: null,
      senderType: "lead",
      senderBotId: "lead",
      kind: "chat",
      content: "停止",
      meta: { aborted: true },
      archivedInSummaryId: null,
      createdAt: new Date().toISOString(),
    },
  });
  const item = state().queuedMessagesBySpace.work![0]!;
  expect(item.paused).toBe(true);
  expect(request).not.toHaveBeenCalled();
  request.mockResolvedValueOnce({});
  state().retryQueuedMessage(item.id);
  state().retryQueuedMessage(item.id);
  expect(request).toHaveBeenCalledTimes(1);
  expect(loadQueue().work?.[0]?.error).toContain("结果未知");
  await Promise.resolve();
  expect(loadQueue().work).toBeUndefined();
});

it("requires a real upload ID before an offline file can enter a message", async () => {
  state().setCoreStatus("reconnecting");
  state().addComposerFiles([new File(["weekly"], "weekly.txt", { type: "text/plain" })]);
  const waiting = state().attachmentsBySpace.work![0]!;
  expect(waiting.status).toBe("waiting");
  expect(waiting.attachmentId).toBeUndefined();
  expect(uploadAttachment).not.toHaveBeenCalled();
  useWorkspaceStore.setState({ coreStatus: "connected", coreSynced: true });
  state().sendMessage();
  expect(request).not.toHaveBeenCalled();
  uploadAttachment.mockResolvedValueOnce({
    id: "uploaded",
    name: "weekly.txt",
    mediaType: "text/plain",
    size: 6,
    kind: "file",
  });
  state().retryComposerAttachment(waiting.localId);
  state().retryComposerAttachment(waiting.localId);
  await Promise.resolve();
  expect(uploadAttachment).toHaveBeenCalledTimes(1);
  expect(state().attachmentsBySpace.work?.[0]).toMatchObject({
    status: "ready",
    attachmentId: "uploaded",
  });
  request.mockResolvedValueOnce({});
  state().sendMessage();
  expect(request).toHaveBeenCalledWith(expect.objectContaining({ attachmentIds: ["uploaded"] }));
  await Promise.resolve();
});

it("keeps the skipped verification label through the settings broadcast and clears it for another model", async () => {
  const settings = {
    providers: [
      { id: "gateway", name: "Gateway", kind: "openai_compatible" as const, hasSecret: true },
    ],
    profiles: [{ profile: "lead" as const, providerId: "gateway", modelId: "chat" }],
  };
  request.mockResolvedValueOnce({ providerId: "gateway", settings });
  for (let i = 0; i < 4; i++) request.mockResolvedValueOnce(settings);
  await state().quickSetupModelProvider({
    name: "Gateway",
    kind: "openai_compatible",
    baseUrl: "http://127.0.0.1:1/v1",
    modelId: "chat",
    apiKey: "test",
    skipTest: true,
  });
  state().handleCoreEvent({ kind: "event", type: "model.settings.updated", settings });
  expect(state().leadVerification).toBe("untested");
  state().handleCoreEvent({
    kind: "event",
    type: "model.settings.updated",
    settings: {
      ...settings,
      profiles: [{ profile: "lead", providerId: "gateway", modelId: "other" }],
    },
  });
  expect(state().leadVerification).toBeNull();
});
