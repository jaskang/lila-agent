import type {
  ActionContext,
  ActionPreviewCard,
  ActionRiskLevel,
  ConnectorAction,
} from "@lila/protocol";
import type { z } from "zod";

export function defineConnectorAction<
  TSchema extends z.ZodType,
  TOutput = unknown,
>(spec: {
  name: string;
  description: string;
  riskLevel: ActionRiskLevel;
  inputSchema: TSchema;
  formatPreview?: (
    input: z.infer<TSchema>,
    ctx: ActionContext,
  ) => Promise<ActionPreviewCard>;
  execute: (input: z.infer<TSchema>, ctx: ActionContext) => Promise<TOutput>;
}): ConnectorAction {
  return spec as unknown as ConnectorAction;
}
