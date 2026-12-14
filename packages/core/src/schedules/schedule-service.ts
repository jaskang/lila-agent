import type {
  ExternalEventRecord,
  ServerEvent,
  SpaceMessage,
  SpaceScheduleRecord,
} from "@lila/protocol";
import { generateText } from "ai";
import { Cron } from "croner";
import type { ModelGateway } from "../model/gateway.js";
import type { PluginHost } from "../plugins/plugin-host.js";
import type { PluginRepository } from "../storage/plugins.js";
import type { SpaceRepository } from "../storage/spaces.js";

export interface DigestSourceMeta {
  icon: "whatsapp" | "github" | "asana" | "mail" | "folder" | "plug";
  label: string;
  count: number;
}

export interface DigestItemMeta {
  icon: "whatsapp" | "github" | "asana" | "mail" | "folder" | "plug";
  label: string;
  urgent?: boolean;
  lead?: string;
  text: string;
  rawUrl?: string;
}

export interface DigestSectionMeta {
  topic: string;
  topicName: string;
  items: DigestItemMeta[];
}

function connectorMeta(connectorId: string): {
  icon: DigestSourceMeta["icon"];
  label: string;
} {
  switch (connectorId) {
    case "github":
      return { icon: "github", label: "GitHub" };
    case "asana":
      return { icon: "asana", label: "Asana" };
    case "email":
      return { icon: "mail", label: "Email" };
    case "whatsapp":
      return { icon: "whatsapp", label: "WhatsApp" };
    case "local-workspace":
      return { icon: "folder", label: "本地工作区" };
    default:
      return { icon: "plug", label: connectorId };
  }
}

export interface ScheduleServiceOptions {
  spaces: SpaceRepository;
  plugins: PluginRepository;
  pluginHost: PluginHost;
  gateway: ModelGateway;
  emitEvent: (event: ServerEvent) => void;
  enableCronTimers?: boolean;
}

export class ScheduleService {
  private readonly spaces: SpaceRepository;
  private readonly plugins: PluginRepository;
  private readonly pluginHost: PluginHost;
  private readonly gateway: ModelGateway;
  private readonly emitEvent: (event: ServerEvent) => void;
  private readonly enableCronTimers: boolean;
  private readonly jobs = new Map<string, Cron>();

  constructor(options: ScheduleServiceOptions) {
    this.spaces = options.spaces;
    this.plugins = options.plugins;
    this.pluginHost = options.pluginHost;
    this.gateway = options.gateway;
    this.emitEvent = options.emitEvent;
    this.enableCronTimers = options.enableCronTimers !== false;
  }

  start(): void {
    for (const space of this.spaces.list()) {
      this.plugins.ensureDefaultSchedules(space.id);
    }
    if (!this.enableCronTimers) return;
    for (const schedule of this.plugins.listSchedules()) {
      if (schedule.enabled) {
        this.registerJob(schedule);
      }
    }
  }

  stop(): void {
    for (const job of this.jobs.values()) {
      job.stop();
    }
    this.jobs.clear();
  }

  validateCronExpr(cronExpr: string, timezone = "Asia/Shanghai"): void {
    try {
      const testJob = new Cron(cronExpr, { timezone, paused: true });
      testJob.stop();
    } catch (err) {
      throw new Error(
        `定时表达式格式无效（${cronExpr}）：${err instanceof Error ? err.message : "请使用标准 5 位 Cron，如 30 9 * * 1-5"}`,
      );
    }
  }

  syncScheduleTimer(schedule: SpaceScheduleRecord): void {
    this.removeJob(schedule.id);
    if (this.enableCronTimers && schedule.enabled) {
      this.registerJob(schedule);
    }
  }

  removeJob(scheduleId: string): void {
    const existing = this.jobs.get(scheduleId);
    if (existing) {
      existing.stop();
      this.jobs.delete(scheduleId);
    }
  }

  async runDigestNow(
    spaceId: string,
    scheduleId?: string,
  ): Promise<{ message: SpaceMessage; eventCount: number; remaining: number; errors: string[] }> {
    const space = this.spaces.get(spaceId);
    if (!space) {
      throw new Error(`空间不存在：${spaceId}`);
    }

    const schedule = scheduleId ? this.plugins.getSchedule(scheduleId) : null;
    if (scheduleId && (!schedule || schedule.spaceId !== spaceId))
      throw new Error("定时汇报已移除或不属于当前空间");
    const tag = schedule?.name ?? "即时汇总";

    // Pull latest external updates before digesting
    const { checkedAccounts, errors } = await this.pluginHost.syncSpace(spaceId);

    const undigested = this.plugins.listEvents(spaceId, {
      onlyUndigested: true,
      limit: 100,
    });

    if (!checkedAccounts && !undigested.length) {
      throw new Error(errors.length ? "同步失败，" + errors.join("、") : "请先在空间连接中启用外部动态来源");
    }
    if (!checkedAccounts && !errors.length) errors.push("仅汇总之前采集的动态，尚未启用新的来源");
    const topics = this.spaces.listTopics(spaceId);
    const topicNameById = new Map(topics.map((t) => [t.id, t.name]));

    const sourceCounts = new Map<string, number>();
    const sectionMap = new Map<string, DigestSectionMeta>();

    for (const ev of undigested) {
      sourceCounts.set(
        ev.connectorId,
        (sourceCounts.get(ev.connectorId) ?? 0) + 1,
      );
      const topicKey = ev.topicId ?? "general";
      const topicName =
        (ev.topicId ? topicNameById.get(ev.topicId) : null) ?? "日常通用";
      const section = sectionMap.get(topicKey) ?? {
        topic: topicKey,
        topicName,
        items: [],
      };
      const cm = connectorMeta(ev.connectorId);
      section.items.push({
        icon: cm.icon,
        label: cm.label,
        urgent: ev.isUrgent || undefined,
        lead: ev.author,
        text: ev.title
          ? `${ev.title}：${ev.body.slice(0, 140)}`
          : ev.body.slice(0, 160),
        rawUrl: ev.rawUrl ?? undefined,
      });
      sectionMap.set(topicKey, section);
    }

    const sources: DigestSourceMeta[] = Array.from(sourceCounts.entries()).map(
      ([connectorId, count]) => {
        const cm = connectorMeta(connectorId);
        return { icon: cm.icon, label: cm.label, count };
      },
    );
    const sections = Array.from(sectionMap.values());

    const summary =
      undigested.length === 0
        ? `「${tag}」已检查的 ${checkedAccounts} 个账号暂无新动态。`
        : await this.buildDigestText(
            space.name,
            tag,
            schedule?.promptTemplate,
            undigested,
            sections,
          );

    const summaryText = errors.length
      ? "部分来源未同步（" + errors.map((error) => error.split(": ")[0]).join("、") + "）。\n\n" + summary
      : summary;
    const nonUrgentCount = undigested.filter((ev) => !ev.isUrgent).length;
    const leadBot = this.spaces.ensureLeadBot(spaceId);
    const message = this.spaces.appendMessage({
      spaceId,
      topicId: null,
      senderType: "lead",
      senderBotId: leadBot.id,
      kind: undigested.length > 0 ? "digest" : "chat",
      content: summaryText,
      meta: {
        tag,
        scheduleId: schedule?.id ?? null,
        sources,
        sections,
        archivedCount: nonUrgentCount,
        totalCount: undigested.length,
        digestedEventIds: undigested.map((event) => event.id),
      },
    });

    if (undigested.length > 0) {
      this.plugins.markEventsDigested(undigested.map((e) => e.id));
    }

    if (schedule) {
      const job = this.jobs.get(schedule.id);
      const nextDate = job?.nextRun();
      this.plugins.markScheduleRun(
        schedule.id,
        nextDate ? nextDate.toISOString() : null,
      );
      const refreshed = this.plugins.getSchedule(schedule.id);
      if (refreshed) {
        this.emitEvent({
          kind: "event",
          type: "schedule.updated",
          spaceId,
          schedule: refreshed,
        });
      }
    }

    this.emitEvent({
      kind: "event",
      type: "message.created",
      spaceId,
      message,
    });

    return {
      message,
      eventCount: undigested.length,
      remaining: this.plugins.countUndigested(spaceId),
      errors,
    };
  }

  private registerJob(schedule: SpaceScheduleRecord): void {
    try {
      const job = new Cron(
        schedule.cronExpr,
        { timezone: schedule.timezone },
        () => {
          void this.runDigestNow(schedule.spaceId, schedule.id).catch(
            () => undefined,
          );
        },
      );
      this.jobs.set(schedule.id, job);
    } catch {
      // Ignore malformed cron expressions so they never crash Core
    }
  }

  private async buildDigestText(
    spaceName: string,
    tag: string,
    promptTemplate: string | undefined,
    events: ExternalEventRecord[],
    sections: DigestSectionMeta[],
  ): Promise<string> {
    const fallbackLines = [
      `「${tag}」共汇总 ${events.length} 条外部动态：`,
      ...sections.map(
        (sec) =>
          `- 【${sec.topicName}】${sec.items.map((i) => `${i.label}(${i.lead ?? ""}): ${i.text}`).join("；")}`,
      ),
    ].join("\n");

    try {
      let resolved;
      try {
        resolved = await this.gateway.resolveModel("utility");
      } catch {
        resolved = await this.gateway.resolveModel("lead");
      }
      const res = await generateText({
        model: resolved.model,
        temperature: 0.3,
        prompt: [
          `请为空间「${spaceName}」生成一份简洁清晰的中文「${tag}」简报导语（不超过 180 字，突出高优与阻塞项）。`,
          promptTemplate ? `补充要求：${promptTemplate}` : "",
          "待汇总事件：",
          fallbackLines,
        ]
          .filter(Boolean)
          .join("\n\n"),
      });
      return res.text.trim() || fallbackLines;
    } catch {
      return fallbackLines;
    }
  }
}
