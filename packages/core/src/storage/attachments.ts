import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type {
  MessageAttachment,
  MessageAttachmentKind,
  ModelProviderKind,
} from "@lila/protocol";
import type { FilePart, ImagePart, TextPart, UserContent } from "ai";

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024; // 25 MiB
export const MAX_INLINE_TEXT_CHARS = 80_000;

export const SUPPORTED_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

// DeepSeek serves both older model IDs through the current Flash model.
const DEEPSEEK_VISION_MODELS = new Set([
  "deepseek-flash",
  "deepseek-v4-flash",
  "deepseek-v4-flash-vision-exp",
]);

const EXT_TO_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".csv": "text/csv",
  ".tsv": "text/tab-separated-values",
  ".json": "application/json",
  ".jsonl": "application/x-ndjson",
  ".yaml": "application/yaml",
  ".yml": "application/yaml",
  ".toml": "application/toml",
  ".xml": "application/xml",
  ".html": "text/html",
  ".htm": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".cjs": "text/javascript",
  ".ts": "text/typescript",
  ".tsx": "text/tsx",
  ".jsx": "text/jsx",
  ".py": "text/x-python",
  ".go": "text/x-go",
  ".rs": "text/x-rust",
  ".java": "text/x-java-source",
  ".kt": "text/x-kotlin",
  ".swift": "text/x-swift",
  ".c": "text/x-c",
  ".h": "text/x-c",
  ".cpp": "text/x-c++",
  ".hpp": "text/x-c++",
  ".cs": "text/x-csharp",
  ".rb": "text/x-ruby",
  ".php": "text/x-php",
  ".sh": "text/x-shellscript",
  ".zsh": "text/x-shellscript",
  ".bash": "text/x-shellscript",
  ".sql": "application/sql",
  ".log": "text/plain",
  ".ini": "text/plain",
  ".conf": "text/plain",
  ".env": "text/plain",
  ".diff": "text/x-diff",
  ".patch": "text/x-diff",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".zip": "application/zip",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".mp4": "video/mp4",
};

const TEXT_MIME_PREFIXES = ["text/"];
const TEXT_MIME_EXACT = new Set([
  "application/json",
  "application/x-ndjson",
  "application/xml",
  "application/yaml",
  "application/x-yaml",
  "application/toml",
  "application/sql",
  "application/javascript",
  "application/typescript",
  "application/x-sh",
  "image/svg+xml",
]);

const TEXT_EXTENSIONS = new Set([
  ".txt",
  ".md",
  ".markdown",
  ".csv",
  ".tsv",
  ".json",
  ".jsonl",
  ".yaml",
  ".yml",
  ".toml",
  ".xml",
  ".svg",
  ".html",
  ".htm",
  ".css",
  ".scss",
  ".less",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".jsx",
  ".py",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".swift",
  ".c",
  ".h",
  ".cpp",
  ".hpp",
  ".cs",
  ".rb",
  ".php",
  ".sh",
  ".zsh",
  ".bash",
  ".sql",
  ".log",
  ".ini",
  ".conf",
  ".cfg",
  ".env",
  ".gitignore",
  ".dockerfile",
  ".diff",
  ".patch",
  ".graphql",
  ".prisma",
]);

interface AttachmentRow {
  id: string;
  space_id: string;
  message_id: string | null;
  name: string;
  media_type: string;
  size: number;
  kind: MessageAttachmentKind;
  storage_path: string;
  created_at: string;
}

export interface StoredAttachment extends MessageAttachment {
  spaceId: string;
  messageId: string | null;
  storagePath: string;
  createdAt: string;
}

export function sanitizeFileName(rawName: string): string {
  const base = basename(rawName || "attachment")
    .replace(/[\r\n\0/\\]+/g, "_")
    .trim();
  const safe = base.length > 0 ? base : "attachment";
  return safe.length > 180 ? safe.slice(0, 180) : safe;
}

export function inferMediaType(name: string, provided?: string | null): string {
  const cleaned = (provided ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  const ext = extname(name).toLowerCase();
  if (cleaned && cleaned !== "application/octet-stream") {
    return cleaned;
  }
  if (ext && EXT_TO_MIME[ext]) {
    return EXT_TO_MIME[ext]!;
  }
  return cleaned || "application/octet-stream";
}

export function classifyAttachmentKind(mediaType: string): MessageAttachmentKind {
  return SUPPORTED_IMAGE_MIME_TYPES.has(mediaType.toLowerCase()) ? "image" : "file";
}

export function formatBytesCompact(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function isProbablyUtf8Text(data: Buffer): boolean {
  const sampleLen = Math.min(data.length, 4096);
  if (sampleLen === 0) return true;
  let suspicious = 0;
  for (let i = 0; i < sampleLen; i += 1) {
    const byte = data[i]!;
    if (byte === 0) return false;
    if (byte < 7 || (byte > 14 && byte < 32 && byte !== 27)) {
      suspicious += 1;
    }
  }
  return suspicious / sampleLen < 0.05;
}

export function isTextLikeAttachment(
  name: string,
  mediaType: string,
  data?: Buffer,
): boolean {
  const lowerMime = mediaType.toLowerCase();
  if (TEXT_MIME_PREFIXES.some((p) => lowerMime.startsWith(p))) return true;
  if (TEXT_MIME_EXACT.has(lowerMime)) return true;
  const ext = extname(name).toLowerCase();
  if (ext && TEXT_EXTENSIONS.has(ext)) return true;
  if (lowerMime === "application/octet-stream" && data && data.length <= 2 * 1024 * 1024) {
    return isProbablyUtf8Text(data);
  }
  return false;
}

export function isInlineSafeMediaType(mediaType: string): boolean {
  const lower = mediaType.toLowerCase();
  return SUPPORTED_IMAGE_MIME_TYPES.has(lower) || lower === "application/pdf";
}

export function toPublicAttachment(record: StoredAttachment): MessageAttachment {
  return {
    id: record.id,
    name: record.name,
    mediaType: record.mediaType,
    size: record.size,
    kind: record.kind,
  };
}

function mapAttachmentRow(row: AttachmentRow): StoredAttachment {
  return {
    id: row.id,
    spaceId: row.space_id,
    messageId: row.message_id,
    name: row.name,
    mediaType: row.media_type,
    size: row.size,
    kind: row.kind === "image" ? "image" : "file",
    storagePath: row.storage_path,
    createdAt: row.created_at,
  };
}

export class AttachmentRepository {
  private readonly db: DatabaseSync;
  private readonly attachmentsDir: string;

  constructor(db: DatabaseSync, attachmentsDir: string) {
    this.db = db;
    this.attachmentsDir = attachmentsDir;
    mkdirSync(this.attachmentsDir, { recursive: true });
  }

  save(input: {
    spaceId: string;
    name: string;
    mediaType?: string | null;
    data: Buffer;
  }): StoredAttachment {
    if (input.data.length === 0) {
      throw new Error("附件内容为空，无法上传。");
    }
    if (input.data.length > MAX_ATTACHMENT_BYTES) {
      throw new Error(
        `单个附件不能超过 ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB。`,
      );
    }

    const id = randomUUID();
    const safeName = sanitizeFileName(input.name);
    const mediaType = inferMediaType(safeName, input.mediaType);
    const kind = classifyAttachmentKind(mediaType);
    const rawExt = extname(safeName).toLowerCase().replace(/[^a-z0-9.]/g, "");
    const safeExt = rawExt.length > 0 && rawExt.length <= 16 ? rawExt : "";
    const spaceDir = join(this.attachmentsDir, input.spaceId);
    mkdirSync(spaceDir, { recursive: true });
    const storagePath = join(spaceDir, `${id}${safeExt}`);
    writeFileSync(storagePath, input.data, { mode: 0o600 });

    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO chat_attachments
           (id, space_id, message_id, name, media_type, size, kind, storage_path, created_at)
         VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.spaceId,
        safeName,
        mediaType,
        input.data.length,
        kind,
        storagePath,
        createdAt,
      );

    return {
      id,
      spaceId: input.spaceId,
      messageId: null,
      name: safeName,
      mediaType,
      size: input.data.length,
      kind,
      storagePath,
      createdAt,
    };
  }

  get(id: string): StoredAttachment | null {
    const row = this.db
      .prepare(
        `SELECT id, space_id, message_id, name, media_type, size, kind, storage_path, created_at
         FROM chat_attachments
         WHERE id = ?`,
      )
      .get(id) as unknown as AttachmentRow | undefined;
    return row ? mapAttachmentRow(row) : null;
  }

  getManyForSpace(ids: string[], spaceId: string): StoredAttachment[] {
    const uniqueIds = Array.from(new Set(ids.filter((id) => id.trim().length > 0)));
    const result: StoredAttachment[] = [];
    for (const id of uniqueIds) {
      const record = this.get(id);
      if (record && record.spaceId === spaceId) {
        result.push(record);
      }
    }
    return result;
  }

  bindToMessage(ids: string[], messageId: string, spaceId: string): void {
    if (ids.length === 0) return;
    const stmt = this.db.prepare(
      `UPDATE chat_attachments
       SET message_id = ?
       WHERE id = ? AND space_id = ? AND message_id IS NULL`,
    );
    for (const id of ids) {
      stmt.run(messageId, id, spaceId);
    }
  }

  deleteUnbound(id: string): boolean {
    const existing = this.get(id);
    if (!existing || existing.messageId !== null) {
      return false;
    }
    this.db
      .prepare(`DELETE FROM chat_attachments WHERE id = ? AND message_id IS NULL`)
      .run(id);
    try {
      if (existsSync(existing.storagePath)) {
        rmSync(existing.storagePath, { force: true });
      }
    } catch {
      // ignore cleanup error
    }
    return true;
  }

  readBytes(record: StoredAttachment): Buffer | null {
    try {
      if (!existsSync(record.storagePath)) return null;
      return readFileSync(record.storagePath);
    } catch {
      return null;
    }
  }
}

export function buildMultimodalUserContent(params: {
  text: string;
  attachments: MessageAttachment[];
  includePayloads: boolean;
  providerKind?: ModelProviderKind;
  modelId?: string;
  resolveAttachment?: (
    id: string,
  ) => { record: StoredAttachment; data: Buffer } | null;
}): UserContent {
  const { text, attachments, includePayloads, providerKind, modelId, resolveAttachment } = params;
  if (attachments.length === 0) {
    return text;
  }

  const textBlocks: string[] = [];
  if (text.trim().length > 0) {
    textBlocks.push(text);
  }

  if (!includePayloads || !resolveAttachment) {
    for (const att of attachments) {
      const label = att.kind === "image" ? "历史附件图片" : "历史附件文件";
      textBlocks.push(
        `[${label}: ${att.name} (${att.mediaType}, ${formatBytesCompact(att.size)})]`,
      );
    }
    return textBlocks.join("\n\n");
  }

  const mediaParts: Array<ImagePart | FilePart> = [];
  const supportsImages =
    providerKind !== "deepseek" || (modelId !== undefined && DEEPSEEK_VISION_MODELS.has(modelId));

  for (const att of attachments) {
    const resolved = resolveAttachment(att.id);
    if (!resolved) {
      textBlocks.push(
        `[附件缺失: ${att.name} (${att.mediaType}, ${formatBytesCompact(att.size)})]`,
      );
      continue;
    }

    const { record, data } = resolved;

    if (record.kind === "image" && SUPPORTED_IMAGE_MIME_TYPES.has(record.mediaType)) {
      if (supportsImages) {
        mediaParts.push({
          type: "image",
          image: data,
          mediaType: record.mediaType,
        });
        textBlocks.push(
          `[附件图片: ${record.name} (${record.mediaType}, ${formatBytesCompact(record.size)})]`,
        );
      } else {
        textBlocks.push(
          `[用户发送了图片附件: ${record.name} (${record.mediaType}, ${formatBytesCompact(record.size)})，本地路径: ${record.storagePath}；当前所选模型 (${modelId ?? providerKind}) 不支持直接看图，请提示用户切换到支持视觉的模型（如 DeepSeek Flash / GPT-4o / Claude / Gemini）]`,
        );
      }
      continue;
    }

    if (isTextLikeAttachment(record.name, record.mediaType, data)) {
      const rawText = data.toString("utf8");
      const truncated = rawText.length > MAX_INLINE_TEXT_CHARS;
      const body = truncated ? rawText.slice(0, MAX_INLINE_TEXT_CHARS) : rawText;
      const ext = extname(record.name).replace(/^\./, "").toLowerCase();
      const fenceLang = /^[a-z0-9_-]{1,16}$/.test(ext) ? ext : "";
      textBlocks.push(
        `[附件文件: ${record.name} (${record.mediaType}, ${formatBytesCompact(record.size)})${truncated ? `，已截取前 ${MAX_INLINE_TEXT_CHARS} 字符` : ""}]\n\`\`\`${fenceLang}\n${body}\n\`\`\``,
      );
      continue;
    }

    if (record.mediaType === "application/pdf") {
      if (providerKind !== "deepseek") {
        mediaParts.push({
          type: "file",
          data,
          mediaType: "application/pdf",
          filename: record.name,
        });
        textBlocks.push(
          `[附件 PDF: ${record.name} (${formatBytesCompact(record.size)})]`,
        );
      } else {
        textBlocks.push(
          `[用户发送了 PDF 文件: ${record.name} (${formatBytesCompact(record.size)})，本地路径: ${record.storagePath}；当前所选模型 (${providerKind}) 不支持直接读取 PDF，请提示用户切换支持文档解析的模型或派发给后台工具处理]`,
        );
      }
      continue;
    }

    if (
      providerKind === "google" &&
      (record.mediaType.startsWith("audio/") || record.mediaType.startsWith("video/"))
    ) {
      mediaParts.push({
        type: "file",
        data,
        mediaType: record.mediaType,
        filename: record.name,
      });
      textBlocks.push(
        `[附件媒体: ${record.name} (${record.mediaType}, ${formatBytesCompact(record.size)})]`,
      );
      continue;
    }

    textBlocks.push(
      `[附件文件: ${record.name} (${record.mediaType}, ${formatBytesCompact(record.size)})，本地保存路径: ${record.storagePath}；该二进制格式暂无法直接作为纯文本内联，如空间已配置本地编码成员可按路径进一步处理]`,
    );
  }

  const combinedText = textBlocks.join("\n\n").trim();
  if (mediaParts.length === 0) {
    return combinedText || "（用户发送了附件）";
  }

  const parts: Array<TextPart | ImagePart | FilePart> = [];
  if (combinedText) {
    parts.push({ type: "text", text: combinedText });
  }
  parts.push(...mediaParts);
  return parts;
}
