import type { ConnectorAccountView } from "@lila/protocol";
import {
  AlertCircleIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  ExternalLinkIcon,
  GlobeIcon,
  KeyRoundIcon,
  TerminalIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PasswordInput } from "@/components/overlays/password-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { useWorkspaceStore } from "@/store/workspace-store";

export type AuthDialogConnectorId = "github" | "asana" | "email" | "mcp-bridge";

export function getConnectorAuthTitle(connectorId: AuthDialogConnectorId): string {
  switch (connectorId) {
    case "github":
      return "授权连接 GitHub";
    case "asana":
      return "授权连接 Asana";
    case "mcp-bridge":
      return "授权连接 MCP Server";
    case "email":
      return "授权连接 Email 邮箱";
  }
}

const MCP_QUICK_PRESETS = [
  {
    id: "asana-mcp",
    name: "Asana 官方 MCP",
    url: "https://mcp.asana.com/v2/mcp",
  },
  {
    id: "linear-mcp",
    name: "Linear 官方 MCP",
    url: "https://mcp.linear.app/mcp",
  },
  {
    id: "notion-mcp",
    name: "Notion 官方 MCP",
    url: "https://mcp.notion.com/mcp",
  },
] as const;

const DEFAULT_ASANA_CALLBACK = "http://localhost:3334/oauth/callback";

export function ConnectorAuthForm({
  connectorId,
  layout = "dialog",
  onCancel,
  onConnected,
}: {
  connectorId: AuthDialogConnectorId;
  layout?: "dialog" | "page";
  onCancel: () => void;
  onConnected?: (account: ConnectorAccountView) => void;
}) {
  const startConnectorAuth = useWorkspaceStore((s) => s.startConnectorAuth);
  const cancelConnectorAuth = useWorkspaceStore((s) => s.cancelConnectorAuth);
  const clearConnectorAuthProgress = useWorkspaceStore(
    (s) => s.clearConnectorAuthProgress,
  );
  const authProgress = useWorkspaceStore((s) => s.connectorAuthProgress);

  const [githubMode, setGithubMode] = useState<"gh_cli" | "device_flow" | "pat">(
    "gh_cli",
  );
  const [asanaMode, setAsanaMode] = useState<"oauth_pkce" | "pat">("oauth_pkce");
  const [mcpMode, setMcpMode] = useState<"oauth" | "http" | "stdio">("oauth");
  const [emailMode, setEmailMode] = useState<"oauth_pkce" | "password">(
    "oauth_pkce",
  );

  const [authToken, setAuthToken] = useState("");
  const [authBaseUrl, setAuthBaseUrl] = useState("");
  const [oauthClientId, setOauthClientId] = useState("");
  const [oauthClientSecret, setOauthClientSecret] = useState("");
  const [asanaRedirectUri, setAsanaRedirectUri] = useState(
    DEFAULT_ASANA_CALLBACK,
  );

  const [emailPreset, setEmailPreset] = useState("outlook");
  const [emailUser, setEmailUser] = useState("");
  const [emailPass, setEmailPass] = useState("");
  const [emailImapHost, setEmailImapHost] = useState("");
  const [emailSmtpHost, setEmailSmtpHost] = useState("");

  const [mcpName, setMcpName] = useState("");
  const [mcpUrl, setMcpUrl] = useState("");
  const [mcpBearerToken, setMcpBearerToken] = useState("");
  const [mcpCommand, setMcpCommand] = useState("");
  const [mcpArgs, setMcpArgs] = useState("");
  const [mcpReadOnlyTools, setMcpReadOnlyTools] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    submittingRef.current = submitting;
  }, [submitting]);

  useEffect(() => {
    setGithubMode("gh_cli");
    setAsanaMode("oauth_pkce");
    setMcpMode("oauth");
    setEmailMode("oauth_pkce");
    setAuthToken("");
    setAuthBaseUrl("");
    setOauthClientId("");
    setOauthClientSecret("");
    setAsanaRedirectUri(DEFAULT_ASANA_CALLBACK);
    setEmailPreset("outlook");
    setEmailUser("");
    setEmailPass("");
    setEmailImapHost("");
    setEmailSmtpHost("");
    setMcpName("");
    setMcpUrl("");
    setMcpBearerToken("");
    setMcpCommand("");
    setMcpArgs("");
    setMcpReadOnlyTools("");
    setSubmitting(false);
    setShowAdvanced(false);
    clearConnectorAuthProgress();

    return () => {
      if (submittingRef.current) {
        void cancelConnectorAuth(connectorId);
      } else {
        clearConnectorAuthProgress();
      }
    };
  }, [connectorId, cancelConnectorAuth, clearConnectorAuthProgress]);

  const supportsEmailOAuth =
    emailPreset === "outlook" || emailPreset === "gmail";
  const effectiveEmailMode = supportsEmailOAuth ? emailMode : "password";

  const activeProgress =
    authProgress && connectorId && authProgress.connectorId === connectorId
      ? authProgress
      : null;

  const copyValue = (key: string, value: string, label: string) => {
    void navigator.clipboard
      .writeText(value)
      .then(() => {
        setCopiedKey(key);
        toast.add({ title: `已复制${label}`, type: "success" });
        setTimeout(() => setCopiedKey(null), 1800);
      })
      .catch(() => undefined);
  };

  const openExternalUrl = (url: string) => {
    if (window.lila?.openExternal) {
      void window.lila.openExternal(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const getPrimaryLabel = () => {
    if (connectorId === "github") {
      if (githubMode === "gh_cli") return "一键导入本机 gh";
      if (githubMode === "device_flow") return "打开浏览器授权";
      return "验证并保存";
    }
    if (connectorId === "asana") {
      return asanaMode === "oauth_pkce" ? "打开浏览器授权" : "验证并保存";
    }
    if (connectorId === "mcp-bridge") {
      return mcpMode === "oauth" ? "打开浏览器授权" : "验证并连接";
    }
    if (connectorId === "email") {
      return effectiveEmailMode === "oauth_pkce"
        ? "打开浏览器授权"
        : "验证并保存";
    }
    return "验证并保存";
  };

  const canSubmit = (() => {
    if (!connectorId) return false;
    if (connectorId === "github") {
      return githubMode !== "pat" || authToken.trim().length > 0;
    }
    if (connectorId === "asana") {
      return asanaMode !== "pat" || authToken.trim().length > 0;
    }
    if (connectorId === "mcp-bridge") {
      if (mcpMode === "stdio") {
        return mcpCommand.trim().length > 0;
      }
      return mcpUrl.trim().length > 0;
    }
    if (connectorId === "email") {
      if (effectiveEmailMode === "password") {
        const hasBasic = emailUser.trim().length > 0 && emailPass.trim().length > 0;
        if (emailPreset === "custom") {
          return (
            hasBasic &&
            emailImapHost.trim().length > 0 &&
            emailSmtpHost.trim().length > 0
          );
        }
        return hasBasic;
      }
      return true;
    }
    return true;
  })();

  const handleSubmit = async () => {
    if (!connectorId || !canSubmit || submitting) return;
    setSubmitting(true);
    let account: ConnectorAccountView | null = null;

    if (connectorId === "github") {
      account = await startConnectorAuth({
        connectorId: "github",
        params: {
          mode: githubMode,
          ...(githubMode === "pat" ? { token: authToken.trim() } : {}),
          ...(githubMode === "device_flow" && oauthClientId.trim()
            ? { clientId: oauthClientId.trim() }
            : {}),
          ...(authBaseUrl.trim() ? { baseUrl: authBaseUrl.trim() } : {}),
        },
      });
    } else if (connectorId === "asana") {
      account = await startConnectorAuth({
        connectorId: "asana",
        params:
          asanaMode === "oauth_pkce"
            ? {
                mode: "oauth_pkce",
                ...(oauthClientId.trim()
                  ? { clientId: oauthClientId.trim() }
                  : {}),
                ...(oauthClientSecret.trim()
                  ? { clientSecret: oauthClientSecret.trim() }
                  : {}),
                ...(asanaRedirectUri.trim()
                  ? { redirectUri: asanaRedirectUri.trim() }
                  : {}),
              }
            : {
                mode: "pat",
                token: authToken.trim(),
              },
      });
    } else if (connectorId === "email") {
      account = await startConnectorAuth({
        connectorId: "email",
        params:
          effectiveEmailMode === "oauth_pkce"
            ? {
                mode: "oauth_pkce",
                preset: emailPreset,
                ...(emailUser.trim() ? { user: emailUser.trim() } : {}),
                ...(oauthClientId.trim()
                  ? { clientId: oauthClientId.trim() }
                  : {}),
                ...(oauthClientSecret.trim()
                  ? { clientSecret: oauthClientSecret.trim() }
                  : {}),
              }
            : {
                mode: "password",
                preset: emailPreset,
                user: emailUser.trim(),
                pass: emailPass.trim(),
                ...(emailImapHost.trim()
                  ? { imapHost: emailImapHost.trim() }
                  : {}),
                ...(emailSmtpHost.trim()
                  ? { smtpHost: emailSmtpHost.trim() }
                  : {}),
              },
      });
    } else if (connectorId === "mcp-bridge") {
      const headers = mcpBearerToken.trim()
        ? { Authorization: `Bearer ${mcpBearerToken.trim()}` }
        : undefined;
      account = await startConnectorAuth({
        connectorId: "mcp-bridge",
        displayName: mcpName.trim() ? `MCP · ${mcpName.trim()}` : undefined,
        params:
          mcpMode === "stdio"
            ? {
                transport: "stdio",
                name: mcpName.trim(),
                command: mcpCommand.trim(),
                args: mcpArgs.trim(),
                readOnlyTools: mcpReadOnlyTools.trim(),
              }
            : {
                transport: "http",
                authMode: mcpMode === "oauth" ? "oauth" : "headers",
                name: mcpName.trim(),
                url: mcpUrl.trim(),
                ...(headers ? { headers } : {}),
                readOnlyTools: mcpReadOnlyTools.trim(),
              },
      });
    }

    setSubmitting(false);
    if (account) {
      onConnected?.(account);
      onCancel();
    }
  };

  const handleCancelAndClose = () => {
    if (submitting) {
      void cancelConnectorAuth(connectorId);
      setSubmitting(false);
    } else {
      clearConnectorAuthProgress();
    }
    onCancel();
  };

  const fields = (
    <>
          {connectorId === "github" && (
            <>
              {githubMode === "gh_cli" && (
                <div className="flex items-start gap-2.5 rounded-xl bg-surface p-3.5 text-xs leading-relaxed text-muted-foreground">
                  <TerminalIcon className="mt-0.5 size-4 shrink-0 text-foreground" />
                  <div className="flex flex-col gap-1">
                    <span className="text-sm font-medium text-foreground">
                      推荐：直接复用本机已登录的 GitHub 账号
                    </span>
                    <span>
                      点击下方按钮自动导入当前本机已登录的 GitHub 凭证并加密写入钥匙串，无需手动创建密钥。
                    </span>
                  </div>
                </div>
              )}

              {githubMode === "device_flow" && (
                <div className="flex flex-col gap-2.5">
                  <p className="rounded-xl bg-surface p-3.5 text-xs leading-relaxed text-muted-foreground">
                    点击下方按钮会自动打开 GitHub 官方授权页，输入弹窗中显示的 8 位授权码并点击同意即可完成连接。
                  </p>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="gh-client-id" className="text-xs">
                      自定义 OAuth App Client ID（可选）
                    </Label>
                    <Input
                      id="gh-client-id"
                      value={oauthClientId}
                      onChange={(e) => setOauthClientId(e.target.value)}
                      placeholder="留空则使用默认配置"
                      className="font-mono text-xs"
                    />
                  </div>
                </div>
              )}

              {githubMode === "pat" && (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="gh-pat" className="text-xs">
                      Personal Access Token (repo / read:user)
                    </Label>
                    <PasswordInput
                      id="gh-pat"
                      value={authToken}
                      onChange={(e) => setAuthToken(e.target.value)}
                      placeholder="ghp_... 或 github_pat_..."
                      className="font-mono text-xs"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="gh-base" className="text-xs">
                      API 地址（可选，默认官方 GitHub）
                    </Label>
                    <Input
                      id="gh-base"
                      value={authBaseUrl}
                      onChange={(e) => setAuthBaseUrl(e.target.value)}
                      placeholder="https://api.github.com"
                      className="font-mono text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="inline-flex w-fit items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                >
                  {showAdvanced ? (
                    <ChevronDownIcon className="size-3.5" />
                  ) : (
                    <ChevronRightIcon className="size-3.5" />
                  )}
                  <span>其他连接方式 / 高级设置</span>
                </button>
                {showAdvanced && (
                  <Tabs
                    value={githubMode}
                    onValueChange={(v) =>
                      setGithubMode(v as "gh_cli" | "device_flow" | "pat")
                    }
                  >
                    <TabsList className="w-full">
                      <TabsTrigger value="gh_cli" className="text-xs">
                        本机导入（推荐）
                      </TabsTrigger>
                      <TabsTrigger value="device_flow" className="text-xs">
                        浏览器授权
                      </TabsTrigger>
                      <TabsTrigger value="pat" className="text-xs">
                        手动 Token
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                )}
              </div>
            </>
          )}

          {connectorId === "asana" && (
            <>
              {asanaMode === "oauth_pkce" ? (
                <div className="flex flex-col gap-3">
                  <div className="rounded-xl bg-surface p-3.5 text-xs leading-relaxed text-muted-foreground">
                    点击下方按钮将在系统浏览器中打开 Asana 官方授权页，登录并同意后即可自动完成连接。
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowAdvanced((v) => !v)}
                    className="inline-flex w-fit items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {showAdvanced ? (
                      <ChevronDownIcon className="size-3.5" />
                    ) : (
                      <ChevronRightIcon className="size-3.5" />
                    )}
                    <span>其他方式 / 自定义 OAuth 参数</span>
                  </button>

                  {showAdvanced && (
                    <div className="flex flex-col gap-3 rounded-xl bg-surface/60 p-3 ring-1 ring-border">
                      <Tabs
                        value={asanaMode}
                        onValueChange={(v) => setAsanaMode(v as "oauth_pkce" | "pat")}
                      >
                        <TabsList className="w-full">
                          <TabsTrigger value="oauth_pkce" className="text-xs">
                            浏览器授权（推荐）
                          </TabsTrigger>
                          <TabsTrigger value="pat" className="text-xs">
                            手动 Token
                          </TabsTrigger>
                        </TabsList>
                      </Tabs>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="asana-client-id" className="text-xs">
                          自定义 OAuth Client ID（可选）
                        </Label>
                        <Input
                          id="asana-client-id"
                          value={oauthClientId}
                          onChange={(e) => setOauthClientId(e.target.value)}
                          placeholder="留空则使用默认配置"
                          className="font-mono text-xs"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="asana-client-secret" className="text-xs">
                          Client Secret（可选）
                        </Label>
                        <PasswordInput
                          id="asana-client-secret"
                          value={oauthClientSecret}
                          onChange={(e) => setOauthClientSecret(e.target.value)}
                          placeholder="原生应用可留空"
                          className="font-mono text-xs"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <Label htmlFor="asana-callback" className="text-xs">
                            本地回调地址
                          </Label>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 gap-1 px-2 text-xs"
                            onClick={() =>
                              copyValue("asana-cb", asanaRedirectUri, "回调地址")
                            }
                          >
                            {copiedKey === "asana-cb" ? (
                              <CheckIcon className="size-3.5" />
                            ) : (
                              <CopyIcon className="size-3.5" />
                            )}
                            <span>复制</span>
                          </Button>
                        </div>
                        <Input
                          id="asana-callback"
                          value={asanaRedirectUri}
                          onChange={(e) => setAsanaRedirectUri(e.target.value)}
                          className="font-mono text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <Tabs
                    value={asanaMode}
                    onValueChange={(v) => setAsanaMode(v as "oauth_pkce" | "pat")}
                  >
                    <TabsList className="w-full">
                      <TabsTrigger value="oauth_pkce" className="text-xs">
                        浏览器授权（推荐）
                      </TabsTrigger>
                      <TabsTrigger value="pat" className="text-xs">
                        手动 Token
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="asana-pat" className="text-xs">
                      Asana Personal Access Token
                    </Label>
                    <PasswordInput
                      id="asana-pat"
                      value={authToken}
                      onChange={(e) => setAuthToken(e.target.value)}
                      placeholder="2/1234567890..."
                      className="font-mono text-xs"
                    />
                  </div>
                </div>
              )}
            </>
          )}

          {connectorId === "mcp-bridge" && (
            <>
              {mcpMode === "oauth" && (
                <div className="flex flex-col gap-2">
                  <div className="text-xs font-medium text-muted-foreground">
                    一键连接常用官方工具（浏览器点同意即连）
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {MCP_QUICK_PRESETS.map((preset) => {
                      const active = mcpUrl === preset.url;
                      return (
                        <Button
                          key={preset.id}
                          type="button"
                          size="sm"
                          variant={active ? "default" : "outline"}
                          className="h-8 gap-1.5 rounded-lg px-2.5 text-xs"
                          onClick={() => {
                            setMcpName(preset.name);
                            setMcpUrl(preset.url);
                          }}
                        >
                          <GlobeIcon className="size-3.5" />
                          <span>{preset.name}</span>
                        </Button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="mcp-name" className="text-xs">
                  工具名称
                </Label>
                <Input
                  id="mcp-name"
                  value={mcpName}
                  onChange={(e) => setMcpName(e.target.value)}
                  placeholder="例如：Asana / Linear / Notion"
                />
              </div>

              {mcpMode === "stdio" ? (
                <>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="mcp-cmd" className="text-xs">
                      启动命令
                    </Label>
                    <Input
                      id="mcp-cmd"
                      value={mcpCommand}
                      onChange={(e) => setMcpCommand(e.target.value)}
                      placeholder="npx 或 node"
                      className="font-mono text-xs"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="mcp-args" className="text-xs">
                      启动参数
                    </Label>
                    <Input
                      id="mcp-args"
                      value={mcpArgs}
                      onChange={(e) => setMcpArgs(e.target.value)}
                      placeholder="-y @modelcontextprotocol/server-filesystem /tmp"
                      className="font-mono text-xs"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="mcp-url" className="text-xs">
                      服务地址（URL）
                    </Label>
                    <Input
                      id="mcp-url"
                      value={mcpUrl}
                      onChange={(e) => setMcpUrl(e.target.value)}
                      placeholder="https://mcp.asana.com/v2/mcp"
                      className="font-mono text-xs"
                    />
                  </div>
                  {mcpMode === "http" && (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="mcp-token" className="text-xs">
                        访问令牌（Bearer Token，可选）
                      </Label>
                      <PasswordInput
                        id="mcp-token"
                        value={mcpBearerToken}
                        onChange={(e) => setMcpBearerToken(e.target.value)}
                        placeholder="无鉴权可留空"
                        className="font-mono text-xs"
                      />
                    </div>
                  )}
                </>
              )}

              <div className="flex flex-col gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="inline-flex w-fit items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                >
                  {showAdvanced ? (
                    <ChevronDownIcon className="size-3.5" />
                  ) : (
                    <ChevronRightIcon className="size-3.5" />
                  )}
                  <span>其他连接方式 / 高级设置</span>
                </button>

                {showAdvanced && (
                  <div className="flex flex-col gap-3 rounded-xl bg-surface/60 p-3 ring-1 ring-border">
                    <Tabs
                      value={mcpMode}
                      onValueChange={(v) =>
                        setMcpMode(v as "oauth" | "http" | "stdio")
                      }
                    >
                      <TabsList className="w-full">
                        <TabsTrigger value="oauth" className="text-xs">
                          浏览器授权（推荐）
                        </TabsTrigger>
                        <TabsTrigger value="http" className="text-xs">
                          自定义 HTTP
                        </TabsTrigger>
                        <TabsTrigger value="stdio" className="text-xs">
                          本机命令服务
                        </TabsTrigger>
                      </TabsList>
                    </Tabs>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="mcp-ro" className="text-xs">
                        免确认只读工具白名单（可选，逗号分隔）
                      </Label>
                      <Input
                        id="mcp-ro"
                        value={mcpReadOnlyTools}
                        onChange={(e) => setMcpReadOnlyTools(e.target.value)}
                        placeholder="get_status, list_projects"
                        className="font-mono text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {connectorId === "email" && (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="email-preset" className="text-xs">
                  选择你的邮箱服务商
                </Label>
                <NativeSelect
                  id="email-preset"
                  value={emailPreset}
                  onChange={(e) => setEmailPreset(e.target.value)}
                  className="w-full"
                >
                  <NativeSelectOption value="outlook">
                    Outlook / Office 365（推荐浏览器授权）
                  </NativeSelectOption>
                  <NativeSelectOption value="gmail">
                    Gmail（推荐浏览器授权）
                  </NativeSelectOption>
                  <NativeSelectOption value="qq">
                    QQ 邮箱
                  </NativeSelectOption>
                  <NativeSelectOption value="qq_exmail">
                    腾讯企业邮
                  </NativeSelectOption>
                  <NativeSelectOption value="aliyun">
                    阿里企业邮
                  </NativeSelectOption>
                  <NativeSelectOption value="netease">
                    网易邮箱 (163 / 126)
                  </NativeSelectOption>
                  <NativeSelectOption value="custom">
                    其他邮箱（自定义服务器）
                  </NativeSelectOption>
                </NativeSelect>
              </div>

              {effectiveEmailMode === "oauth_pkce" ? (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="email-oauth-user" className="text-xs">
                      邮箱地址（可选，授权后自动识别）
                    </Label>
                    <Input
                      id="email-oauth-user"
                      value={emailUser}
                      onChange={(e) => setEmailUser(e.target.value)}
                      placeholder="you@company.com"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowAdvanced((v) => !v)}
                    className="inline-flex w-fit items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {showAdvanced ? (
                      <ChevronDownIcon className="size-3.5" />
                    ) : (
                      <ChevronRightIcon className="size-3.5" />
                    )}
                    <span>其他登录方式 / 高级参数</span>
                  </button>

                  {showAdvanced && (
                    <div className="flex flex-col gap-3 rounded-xl bg-surface/60 p-3 ring-1 ring-border">
                      {supportsEmailOAuth && (
                        <Tabs
                          value={effectiveEmailMode}
                          onValueChange={(v) =>
                            setEmailMode(v as "oauth_pkce" | "password")
                          }
                        >
                          <TabsList className="w-full">
                            <TabsTrigger value="oauth_pkce" className="text-xs">
                              浏览器授权（推荐）
                            </TabsTrigger>
                            <TabsTrigger value="password" className="text-xs">
                              应用专用密码
                            </TabsTrigger>
                          </TabsList>
                        </Tabs>
                      )}
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="email-client-id" className="text-xs">
                          自定义 OAuth Client ID（可选）
                        </Label>
                        <Input
                          id="email-client-id"
                          value={oauthClientId}
                          onChange={(e) => setOauthClientId(e.target.value)}
                          placeholder="留空则使用默认配置"
                          className="font-mono text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {supportsEmailOAuth && (
                    <Tabs
                      value={effectiveEmailMode}
                      onValueChange={(v) =>
                        setEmailMode(v as "oauth_pkce" | "password")
                      }
                    >
                      <TabsList className="w-full">
                        <TabsTrigger value="oauth_pkce" className="text-xs">
                          浏览器授权（推荐）
                        </TabsTrigger>
                        <TabsTrigger value="password" className="text-xs">
                          应用专用密码
                        </TabsTrigger>
                      </TabsList>
                    </Tabs>
                  )}
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="email-user" className="text-xs">
                      邮箱账号
                    </Label>
                    <Input
                      id="email-user"
                      value={emailUser}
                      onChange={(e) => setEmailUser(e.target.value)}
                      placeholder={
                        emailPreset === "qq" ? "123456@qq.com" : "you@company.com"
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="email-pass" className="text-xs">
                      应用专用密码 / 授权码
                    </Label>
                    <PasswordInput
                      id="email-pass"
                      value={emailPass}
                      onChange={(e) => setEmailPass(e.target.value)}
                      placeholder={
                        emailPreset === "qq"
                          ? "16 位邮箱授权码（非 QQ 登录密码）"
                          : "应用专用密码"
                      }
                      className="font-mono text-xs"
                    />
                  </div>
                  {emailPreset === "qq" && (
                    <div className="rounded-xl bg-surface p-3 text-xs leading-relaxed text-muted-foreground">
                      请在 QQ 邮箱网页端「设置 → 账户」中开启 IMAP/SMTP 服务，并填写生成的 16 位授权码（请勿填写 QQ 登录密码）。
                    </div>
                  )}
                  {emailPreset === "custom" && (
                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="email-imap" className="text-xs">
                          收件服务器（IMAP）
                        </Label>
                        <Input
                          id="email-imap"
                          value={emailImapHost}
                          onChange={(e) => setEmailImapHost(e.target.value)}
                          placeholder="imap.example.com"
                          className="font-mono text-xs"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="email-smtp" className="text-xs">
                          发件服务器（SMTP）
                        </Label>
                        <Input
                          id="email-smtp"
                          value={emailSmtpHost}
                          onChange={(e) => setEmailSmtpHost(e.target.value)}
                          placeholder="smtp.example.com"
                          className="font-mono text-xs"
                        />
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {/* Live browser OAuth / Device Code progress or inline error card */}
          {activeProgress &&
            (activeProgress.eventType === "error" ? (
              <div className="flex items-start gap-2 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-xs leading-relaxed text-destructive-foreground">
                <AlertCircleIcon className="mt-0.5 size-3.5 shrink-0" />
                <span className="select-text break-words">
                  {activeProgress.message}
                </span>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface p-3.5">
                <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                  <Spinner className="size-3.5 shrink-0" />
                  <span>{activeProgress.message}</span>
                </div>

                {activeProgress.userCode && (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-background px-3 py-2 ring-1 ring-border">
                    <div className="flex items-center gap-2">
                      <KeyRoundIcon className="size-3.5 text-muted-foreground" />
                      <span className="font-mono text-base font-semibold tracking-widest text-foreground select-text">
                        {activeProgress.userCode}
                      </span>
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="h-7 gap-1 px-2 text-xs"
                      onClick={() =>
                        copyValue(
                          "device-code",
                          activeProgress.userCode!,
                          "授权码",
                        )
                      }
                    >
                      {copiedKey === "device-code" ? (
                        <CheckIcon className="size-3" />
                      ) : (
                        <CopyIcon className="size-3" />
                      )}
                      <span>复制授权码</span>
                    </Button>
                  </div>
                )}

                {activeProgress.url && (
                  <div className="flex items-center justify-between gap-2">
                    <Badge
                      variant="secondary"
                      className="h-5 rounded-md bg-background px-2 text-xs font-normal text-muted-foreground"
                    >
                      已自动唤起系统浏览器
                    </Badge>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="h-7 gap-1.5 px-2.5 text-xs"
                      onClick={() => openExternalUrl(activeProgress.url!)}
                    >
                      <ExternalLinkIcon className="size-3" />
                      <span>重新打开授权链接</span>
                    </Button>
                  </div>
                )}
              </div>
            ))}
    </>
  );

  const actionButtons = (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={handleCancelAndClose}
      >
        {submitting ? "取消授权" : "取消"}
      </Button>
      <Button
        type="submit"
        size="sm"
        disabled={submitting || !canSubmit}
      >
        {submitting ? (
          <>
            <Spinner className="mr-1.5 size-3.5" />
            <span>等待授权完成…</span>
          </>
        ) : (
          getPrimaryLabel()
        )}
      </Button>
    </>
  );

  if (layout === "page") {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="flex-1 overflow-y-auto px-6 py-5">
          <div className="flex max-w-[520px] flex-col gap-3.5">
            <p className="text-xs leading-relaxed text-muted-foreground">
              支持浏览器 OAuth 一键授权或本机登录态导入，凭据仅加密保存在系统钥匙串中。
            </p>
            {fields}
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border bg-surface/60 px-6 py-3">
          {actionButtons}
        </div>
      </form>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void handleSubmit();
      }}
      className="flex flex-col gap-3.5 py-1"
    >
      {fields}
      <DialogFooter className="pt-1">{actionButtons}</DialogFooter>
    </form>
  );
}

export function ConnectorAuthDialog({
  connectorId,
  onClose,
  onConnected,
}: {
  connectorId: AuthDialogConnectorId | null;
  onClose: () => void;
  onConnected?: (account: ConnectorAccountView) => void;
}) {
  return (
    <Dialog
      open={connectorId !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>
            {connectorId ? getConnectorAuthTitle(connectorId) : "授权连接"}
          </DialogTitle>
          <DialogDescription>
            支持浏览器 OAuth 一键授权或本机登录态导入，凭据仅加密保存在系统钥匙串中。
          </DialogDescription>
        </DialogHeader>

        {connectorId && (
          <ConnectorAuthForm
            connectorId={connectorId}
            layout="dialog"
            onCancel={onClose}
            onConnected={onConnected}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
