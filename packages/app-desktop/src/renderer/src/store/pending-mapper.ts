import type {
  PendingExecutionStatus,
  PendingItem as CorePendingItem,
} from "@lila/protocol";
import type { ChannelIcon, PendingItem, PendingPreviewField } from "./workspace-store";

export function connectorIdToIcon(connectorId: string): ChannelIcon {
  switch (connectorId) {
    case "github":
      return "github";
    case "asana":
      return "asana";
    case "email":
      return "mail";
    case "whatsapp":
      return "whatsapp";
    case "mcp-bridge":
      return "plug";
    default:
      return "folder";
  }
}

export function extractPreviewFields(
  rawFields: unknown,
): PendingPreviewField[] | undefined {
  if (!Array.isArray(rawFields)) return undefined;
  const fields: PendingPreviewField[] = [];
  for (const entry of rawFields) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    if (typeof obj.label !== "string") continue;
    fields.push({
      label: obj.label,
      value: typeof obj.value === "string" ? obj.value : String(obj.value ?? ""),
      ...(obj.editable === true ? { editable: true } : {}),
      ...(typeof obj.fieldKey === "string" && obj.fieldKey.trim()
        ? { fieldKey: obj.fieldKey.trim() }
        : {}),
    });
  }
  return fields.length > 0 ? fields : undefined;
}

export function resolveConfirmLabel(
  connectorId?: string,
  actionName?: string,
  kind?: PendingItem["kind"],
): string {
  if (kind === "question") return "提交回答";
  if (kind === "command") return "允许执行";
  switch (actionName) {
    case "create_issue":
      return "创建 Issue";
    case "comment_issue":
      return "发表评论";
    case "create_pr":
      return "创建 PR";
    case "create_task":
      return "创建任务";
    case "update_task":
      return "更新任务";
    case "comment_task":
      return "发表评论";
    case "send_email":
    case "reply_email":
      return "发送邮件";
    case "send_message":
      return "确认发送";
    case "call_tool":
      return "确认调用";
    default:
      if (connectorId === "email") return "发送邮件";
      if (connectorId === "github") return "确认提交";
      if (connectorId === "asana") return "确认更新";
      return "确认发送";
  }
}

export function resolveSuccessLabel(item: PendingItem): string {
  if (item.kind === "question") return "已回复";
  if (item.kind === "command") return "已批准执行";
  switch (item.actionName) {
    case "create_issue":
      return item.receiptLabel ? `已创建 ${item.receiptLabel}` : "已创建 Issue";
    case "create_pr":
      return item.receiptLabel ? `已创建 ${item.receiptLabel}` : "已创建 PR";
    case "comment_issue":
    case "comment_task":
      return "已发表评论";
    case "create_task":
      return "已创建任务";
    case "update_task":
      return "已更新任务";
    case "send_email":
    case "reply_email":
      return "已发送邮件";
    case "call_tool":
      return "已执行工具";
    default:
      return item.kind === "pr" ? "已创建 PR" : "已发送";
  }
}

export function extractReceiptFromOutput(
  output: unknown,
  actionName?: string,
): { url?: string; label?: string } {
  if (!output || typeof output !== "object") return {};
  const obj = output as Record<string, unknown>;
  const url =
    typeof obj.url === "string"
      ? obj.url
      : typeof obj.html_url === "string"
        ? obj.html_url
        : typeof obj.permalink_url === "string"
          ? obj.permalink_url
          : undefined;
  const num =
    typeof obj.number === "number" || typeof obj.number === "string"
      ? String(obj.number)
      : undefined;
  let label: string | undefined;
  if (num) {
    label = actionName === "create_pr" ? `PR #${num}` : `#${num}`;
  } else if (typeof obj.messageId === "string" && obj.messageId) {
    label = "查看回执";
  } else if (url) {
    label = "查看外部结果";
  }
  return { url, label };
}

function buildDistinctShortMeta(params: {
  title: string;
  command?: string;
  fields?: PendingPreviewField[];
  connectorName?: string;
  accountDisplayName?: string;
  workspaceDir?: string;
  summary: string;
}): string {
  if (params.command) return params.command;
  const firstReadOnlyField = params.fields?.find(
    (f) => !f.editable && f.value.trim().length > 0,
  );
  if (firstReadOnlyField) {
    return `${firstReadOnlyField.label}：${firstReadOnlyField.value}`.slice(0, 60);
  }
  if (params.accountDisplayName) {
    return params.accountDisplayName;
  }
  if (params.connectorName && !params.title.includes(params.connectorName)) {
    return params.connectorName;
  }
  if (params.workspaceDir) {
    return params.workspaceDir;
  }
  if (params.summary && params.summary !== params.title) {
    return params.summary.slice(0, 60);
  }
  return params.connectorName ?? "等待确认";
}

export function mapCorePendingToUiPending(item: CorePendingItem): PendingItem {
  const preview = item.preview ?? {};
  const summary =
    typeof preview.summary === "string" ? preview.summary : item.title;
  const command =
    typeof preview.command === "string" ? preview.command : undefined;
  const warning =
    typeof preview.warning === "string"
      ? preview.warning
      : "请确认是否允许执行该操作。";
  const botName =
    typeof preview.botName === "string" ? preview.botName : "Lila";
  const workspaceDir =
    typeof preview.workspaceDir === "string" ? preview.workspaceDir : "";
  const connectorId =
    typeof preview.connectorId === "string" ? preview.connectorId : undefined;
  const connectorName =
    typeof preview.connectorName === "string" ? preview.connectorName : undefined;
  const actionName =
    typeof preview.actionName === "string" ? preview.actionName : undefined;
  const previewDraft =
    typeof preview.draft === "string" ? preview.draft : undefined;
  const accountId =
    typeof preview.accountId === "string" ? preview.accountId : undefined;
  const accountDisplayName =
    typeof preview.accountDisplayName === "string"
      ? preview.accountDisplayName
      : typeof preview.senderAccount === "string"
        ? preview.senderAccount
        : undefined;
  const fields = extractPreviewFields(preview.fields);

  const mappedStatus: "pending" | "approved" | "rejected" =
    item.status === "pending"
      ? "pending"
      : item.status === "rejected" || item.status === "expired"
        ? "rejected"
        : "approved";

  const isQuestion = item.kind === "question";
  const isConnectorAction = Boolean(connectorId);
  const isPrAction =
    actionName === "create_pr" || typeof preview.prTitle === "string";
  const kind: PendingItem["kind"] = isQuestion
    ? "question"
    : isPrAction
      ? "pr"
      : isConnectorAction
        ? "message"
        : "command";

  const options = Array.isArray(preview.options)
    ? preview.options.filter(
        (o): o is string => typeof o === "string" && o.trim().length > 0,
      )
    : undefined;

  const fieldEdits: Record<string, string> = {};
  if (fields) {
    for (const f of fields) {
      if (f.editable && f.fieldKey) {
        fieldEdits[f.fieldKey] = f.value;
      }
    }
  }

  const branch =
    typeof preview.branch === "string" ? preview.branch : undefined;
  const baseBranch =
    typeof preview.baseBranch === "string" ? preview.baseBranch : undefined;
  const prTitle =
    typeof preview.prTitle === "string"
      ? preview.prTitle
      : isPrAction
        ? fieldEdits.title
        : undefined;
  const diffFile =
    typeof preview.diffFile === "string" ? preview.diffFile : undefined;
  const diffAdd =
    typeof preview.diffAdd === "number" ? preview.diffAdd : undefined;
  const diffDel =
    typeof preview.diffDel === "number" ? preview.diffDel : undefined;
  const diffTests =
    typeof preview.diffTests === "string" ? preview.diffTests : undefined;
  const hasDiff = preview.hasDiff === true || Boolean(diffFile);

  const exec = item.executionResult ?? null;
  const executionStatus: PendingExecutionStatus | undefined = exec?.status;
  const receipt =
    exec?.status === "succeeded"
      ? extractReceiptFromOutput(exec.output, actionName)
      : {};

  const primaryEditableField =
    fields?.find((f) => f.editable && f.fieldKey === "body") ??
    fields?.find((f) => f.editable && f.fieldKey === "text") ??
    fields?.find((f) => f.editable);

  const targetField = fields?.find(
    (f) =>
      !f.editable &&
      /仓库|目标|收件人|接收方|项目/.test(f.label) &&
      f.value.trim().length > 0,
  );

  const shortMeta = buildDistinctShortMeta({
    title: item.title,
    command,
    fields,
    connectorName,
    accountDisplayName,
    workspaceDir,
    summary,
  });

  return {
    id: item.id,
    topic: item.topicId ?? "all",
    taskId: item.taskId,
    kind,
    icon: connectorId ? connectorIdToIcon(connectorId) : "folder",
    channel: isQuestion
      ? `${botName} · 阻塞提问`
      : connectorName
        ? `${connectorName} · 确认`
        : `${botName} · 审批`,
    title: item.title,
    shortTitle: item.title,
    shortMeta,
    target: targetField?.value || connectorName || workspaceDir || botName,
    branch,
    baseBranch,
    prTitle,
    command,
    options,
    draft: primaryEditableField?.value ?? previewDraft ?? summary,
    fields,
    fieldEdits: Object.keys(fieldEdits).length > 0 ? fieldEdits : undefined,
    actionName,
    confirmLabel: resolveConfirmLabel(connectorId, actionName, kind),
    diffFile,
    diffAdd,
    diffDel,
    diffTests,
    hasDiff,
    warning: isQuestion
      ? "回答后任务将继续；暂不回答将结束等待"
      : warning,
    status: mappedStatus,
    executionStatus,
    executionTime: exec?.updatedAt,
    executionOutput: exec?.output,
    executionError: exec?.error,
    receiptUrl: receipt.url,
    receiptLabel: receipt.label,
    connectorId,
    accountId,
    accountDisplayName,
    workspaceDir: workspaceDir || undefined,
    createdAt: item.createdAt,
  };
}

export function buildPendingResolvePayload(
  pending: PendingItem,
  extra?: { answer?: string; note?: string },
): {
  decisionSuffix: "edited" | "plain";
  payload: Record<string, unknown>;
} {
  const payload: Record<string, unknown> = {};
  let hasEdits = false;

  if (pending.fields && pending.fields.length > 0) {
    const edits: Record<string, string> = {};
    for (const f of pending.fields) {
      if (f.editable && f.fieldKey) {
        const current = pending.fieldEdits?.[f.fieldKey] ?? f.value;
        edits[f.fieldKey] = current;
        if (current !== f.value) hasEdits = true;
      }
    }
    if (Object.keys(edits).length > 0) {
      payload.edits = edits;
    }
  }

  if (pending.kind === "message" || pending.kind === "pr") {
    payload.draft = pending.draft;
    if (pending.prTitle) {
      payload.prTitle = pending.prTitle;
    }
  }
  if (extra?.answer !== undefined) {
    payload.answer = extra.answer;
  }
  if (extra?.note !== undefined) {
    payload.note = extra.note;
  }

  return {
    decisionSuffix: hasEdits ? "edited" : "plain",
    payload,
  };
}

// Only carry local edits over the same, still actionable approval.
export function mergePendingDraft(next: PendingItem, previous?: PendingItem): PendingItem {
  if (!previous?.edited || previous.status !== "pending" || next.status !== "pending" ||
      previous.id !== next.id || previous.target !== next.target || previous.actionName !== next.actionName) {
    return next;
  }
  return {
    ...next,
    edited: true,
    draft: previous.draft,
    prTitle: previous.prTitle,
    fieldEdits: previous.fieldEdits,
  };
}
