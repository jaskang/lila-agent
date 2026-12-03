export interface CodingTaskBrief {
  taskId: string;
  groupId: string;
  topicId: string | null;
  workspaceDir: string;
  objective: string;
  contextSummary: string;
  allowGhCli: boolean;
}

export interface CodingStepEvent {
  type: "thought" | "tool_call" | "tool_result" | "progress";
  summary: string;
  payload?: Record<string, unknown>;
}

export interface CodingApprovalRequest {
  title: string;
  summary: string;
  command?: string;
  warning?: string;
}

export interface CodingExecutionResult {
  summary: string;
  changedFiles: string[];
  diffText?: string;
}

export interface CodingExecutor {
  readonly kind: string;
  runTask(
    brief: CodingTaskBrief,
    callbacks: {
      onStep: (event: CodingStepEvent) => void;
      requestApproval: (req: CodingApprovalRequest) => Promise<boolean>;
      signal: AbortSignal;
    },
  ): Promise<CodingExecutionResult>;
}
