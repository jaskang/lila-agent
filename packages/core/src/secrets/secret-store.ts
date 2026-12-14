import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SecretResolver } from "../model/gateway.js";

export type SecretSource = "keychain" | "encrypted_file" | "none";

export interface SecretInspection {
  exists: boolean;
  source: SecretSource;
}

export interface SecretStore extends SecretResolver {
  set(secretRef: string, value: string): Promise<void>;
  delete(secretRef: string): Promise<void>;
  inspect(secretRef: string): Promise<SecretInspection>;
}

interface EncryptedEntry {
  iv: string;
  tag: string;
  data: string;
}

type EncryptedSecretMap = Record<string, EncryptedEntry>;

const KEYCHAIN_SERVICE = "com.lila.agent";
const VALID_REF_PATTERN = /^[a-zA-Z0-9._:/-]+$/;

function assertValidSecretRef(secretRef: string): void {
  if (!secretRef || !VALID_REF_PATTERN.test(secretRef)) {
    throw new Error(`Invalid secret reference: "${secretRef}"`);
  }
}

function runSecurityCommand(args: string[], stdinText?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "/usr/bin/security",
      args,
      { timeout: 5000, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(stderr.trim() || error.message));
          return;
        }
        resolve(stdout);
      },
    );
    if (stdinText !== undefined && child.stdin) {
      child.stdin.write(stdinText);
      child.stdin.end();
    }
  });
}

class EncryptedFileSecretBackend {
  private readonly masterKeyPath: string;
  private readonly storePath: string;

  constructor(dataDir: string) {
    this.masterKeyPath = join(dataDir, "secret-master.key");
    this.storePath = join(dataDir, "secrets.enc.json");
  }

  private loadOrCreateMasterKey(): Buffer {
    if (existsSync(this.masterKeyPath)) {
      const hex = readFileSync(this.masterKeyPath, "utf8").trim();
      if (hex.length === 64) {
        return Buffer.from(hex, "hex");
      }
    }
    const key = randomBytes(32);
    writeFileSync(this.masterKeyPath, `${key.toString("hex")}\n`, { mode: 0o600 });
    try {
      chmodSync(this.masterKeyPath, 0o600);
    } catch {
      // Ignore platforms without POSIX chmod semantics.
    }
    return key;
  }

  private readMap(): EncryptedSecretMap {
    if (!existsSync(this.storePath)) {
      return {};
    }
    try {
      const parsed = JSON.parse(readFileSync(this.storePath, "utf8")) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as EncryptedSecretMap;
      }
    } catch {
      // Fall back to empty map if file is corrupted.
    }
    return {};
  }

  private writeMap(map: EncryptedSecretMap): void {
    const tmp = `${this.storePath}.${randomUUID()}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(map, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, this.storePath);
    try {
      chmodSync(this.storePath, 0o600);
    } catch {
      // Ignore platforms without POSIX chmod semantics.
    }
  }

  get(secretRef: string): string | null {
    const map = this.readMap();
    const entry = map[secretRef];
    if (!entry) return null;

    try {
      const key = this.loadOrCreateMasterKey();
      const decipher = createDecipheriv(
        "aes-256-gcm",
        key,
        Buffer.from(entry.iv, "base64"),
      );
      decipher.setAuthTag(Buffer.from(entry.tag, "base64"));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(entry.data, "base64")),
        decipher.final(),
      ]);
      return decrypted.toString("utf8");
    } catch {
      return null;
    }
  }

  has(secretRef: string): boolean {
    const map = this.readMap();
    return Boolean(map[secretRef]);
  }

  set(secretRef: string, value: string): void {
    const key = this.loadOrCreateMasterKey();
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();

    const map = this.readMap();
    map[secretRef] = {
      iv: iv.toString("base64"),
      tag: tag.toString("base64"),
      data: encrypted.toString("base64"),
    };
    this.writeMap(map);
  }

  delete(secretRef: string): void {
    const map = this.readMap();
    if (secretRef in map) {
      delete map[secretRef];
      this.writeMap(map);
    }
  }
}

export interface CoreSecretStoreOptions {
  dataDir: string;
  preferKeychain?: boolean;
}

/**
 * Stores credentials securely in the macOS Keychain when available, with an
 * AES-256-GCM 0600 encrypted file fallback for non-macOS or headless environments.
 */
export class CoreSecretStore implements SecretStore {
  private readonly fileBackend: EncryptedFileSecretBackend;
  private readonly useMacKeychain: boolean;

  constructor(options: CoreSecretStoreOptions) {
    this.fileBackend = new EncryptedFileSecretBackend(options.dataDir);
    const envPreference = process.env.LILA_SECRET_STORE;
    const preferKeychain =
      options.preferKeychain ?? (envPreference !== "file" && process.platform === "darwin");
    this.useMacKeychain = preferKeychain && process.platform === "darwin";
  }

  // OAuth token sets can exceed the macOS security CLI input limit. Keep them atomic in the encrypted file.
  async resolve(secretRef: string): Promise<string | null> {
    assertValidSecretRef(secretRef);
    if (this.useMacKeychain && !secretRef.startsWith("chatgpt:")) {
      const fromKeychain = await this.readFromKeychain(secretRef);
      if (fromKeychain !== null) {
        return fromKeychain;
      }
    }
    return this.fileBackend.get(secretRef);
  }

  async set(secretRef: string, value: string): Promise<void> {
    assertValidSecretRef(secretRef);
    if (this.useMacKeychain && !secretRef.startsWith("chatgpt:")) {
      const saved = await this.writeToKeychain(secretRef, value);
      if (saved) {
        this.fileBackend.delete(secretRef);
        return;
      }
    }
    this.fileBackend.set(secretRef, value);
  }

  async delete(secretRef: string): Promise<void> {
    assertValidSecretRef(secretRef);
    if (this.useMacKeychain && !secretRef.startsWith("chatgpt:")) {
      await this.deleteFromKeychain(secretRef);
    }
    this.fileBackend.delete(secretRef);
  }

  async inspect(secretRef: string): Promise<SecretInspection> {
    assertValidSecretRef(secretRef);
    if (this.useMacKeychain && !secretRef.startsWith("chatgpt:")) {
      const fromKeychain = await this.readFromKeychain(secretRef);
      if (fromKeychain !== null && fromKeychain.length > 0) {
        return { exists: true, source: "keychain" };
      }
    }
    if (this.fileBackend.has(secretRef)) {
      return { exists: true, source: "encrypted_file" };
    }
    return { exists: false, source: "none" };
  }

  private async readFromKeychain(secretRef: string): Promise<string | null> {
    try {
      const raw = (
        await runSecurityCommand([
          "find-generic-password",
          "-a",
          secretRef,
          "-s",
          KEYCHAIN_SERVICE,
          "-w",
        ])
      ).trim();
      if (!raw) return null;
      return Buffer.from(raw, "base64").toString("utf8");
    } catch {
      return null;
    }
  }

  private async writeToKeychain(secretRef: string, value: string): Promise<boolean> {
    const encoded = Buffer.from(value, "utf8").toString("base64");
    const stdinCmd = `add-generic-password -U -a ${secretRef} -s ${KEYCHAIN_SERVICE} -w ${encoded}\n`;
    try {
      await runSecurityCommand(["-i"], stdinCmd);
      return true;
    } catch {
      return false;
    }
  }

  private async deleteFromKeychain(secretRef: string): Promise<void> {
    try {
      await runSecurityCommand([
        "delete-generic-password",
        "-a",
        secretRef,
        "-s",
        KEYCHAIN_SERVICE,
      ]);
    } catch {
      // Ignore if item does not exist.
    }
  }
}

export class InMemorySecretStore implements SecretStore {
  private readonly store = new Map<string, string>();

  async resolve(secretRef: string): Promise<string | null> {
    return this.store.get(secretRef) ?? null;
  }

  async set(secretRef: string, value: string): Promise<void> {
    this.store.set(secretRef, value);
  }

  async delete(secretRef: string): Promise<void> {
    this.store.delete(secretRef);
  }

  async inspect(secretRef: string): Promise<SecretInspection> {
    const exists = this.store.has(secretRef);
    return { exists, source: exists ? "encrypted_file" : "none" };
  }
}
