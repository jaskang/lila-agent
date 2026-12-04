import type { BotExecutorConfig, CodingExecutorKind } from "@lila/protocol";

export interface CodingTaskBrief {
  taskId: string;
  spaceId: string;
  topicId: string | null;
  workspaceDir: string;
  additionalDirs?: string[];
  objective: string;
  contextSummary: string;
  allowGhCli: boolean;
  resumeSessionId?: string;
  executorConfig?: BotExecutorConfig;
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

export interface CodingApprovalDecision {
  approved: boolean;
  note?: string;
}

export interface CodingExecutionResult {
  summary: string;
  changedFiles: string[];
  diffText?: string;
  externalSessionId?: string;
}

export interface CodingExecutorAvailability {
  available: boolean;
  version?: string;
  binaryPath?: string;
  reason?: string;
}

export interface CodingExecutor {
  readonly kind: CodingExecutorKind;
  checkAvailability?(config?: BotExecutorConfig): Promise<CodingExecutorAvailability>;
  runTask(
    brief: CodingTaskBrief,
    callbacks: {
      onStep: (event: CodingStepEvent) => void;
      requestApproval: (req: CodingApprovalRequest) => Promise<CodingApprovalDecision>;
      signal: AbortSignal;
    },
  ): Promise<CodingExecutionResult>;
  steer?(taskId: string, instruction: string): Promise<void>;
}
