import type {
  ModelOption,
  ModelProviderKind,
  ModelProviderModelsResult,
} from "@lila/protocol";
import {
  AlertCircleIcon,
  ChevronsUpDownIcon,
  PlusIcon,
  RefreshCwIcon,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/store/workspace-store";

// Shared reactive cache for fetched remote model lists across all combobox instances
const EMPTY_MODELS: ModelOption[] = [];
const remoteModelCache = new Map<string, ModelOption[]>();
const cacheListeners = new Set<() => void>();

function notifyCacheListeners(): void {
  for (const listener of cacheListeners) {
    listener();
  }
}

function subscribeModelCache(listener: () => void): () => void {
  cacheListeners.add(listener);
  return () => {
    cacheListeners.delete(listener);
  };
}

function setCachedModels(key: string, models: ModelOption[]): void {
  remoteModelCache.set(key, models);
  notifyCacheListeners();
}

export function invalidateModelCache(providerId?: string): void {
  if (!providerId) {
    remoteModelCache.clear();
    notifyCacheListeners();
    return;
  }
  let changed = false;
  for (const key of remoteModelCache.keys()) {
    if (key.startsWith(`${providerId}|`)) {
      remoteModelCache.delete(key);
      changed = true;
    }
  }
  if (changed) notifyCacheListeners();
}

export function ModelIdCombobox({
  id,
  value,
  onChange,
  kind,
  providerId,
  baseUrl,
  apiKey,
  disabled = false,
  placeholder = "选择或输入模型 ID",
  size = "default",
  align = "start",
  className,
}: {
  id?: string;
  value: string;
  onChange: (modelId: string) => void;
  kind: ModelProviderKind;
  providerId?: string;
  baseUrl?: string;
  apiKey?: string;
  disabled?: boolean;
  placeholder?: string;
  size?: "sm" | "default";
  align?: "start" | "end";
  className?: string;
}) {
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const listModelProviderModels = useWorkspaceStore(
    (s) => s.listModelProviderModels,
  );

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);

  const trimmedBaseUrl = baseUrl?.trim() ?? "";
  const trimmedApiKey = apiKey?.trim() ?? "";
  const canQueryRemote =
    coreStatus === "connected" &&
    (Boolean(providerId) || Boolean(trimmedApiKey)) &&
    (kind !== "openai_compatible" || Boolean(trimmedBaseUrl) || Boolean(providerId));

  // Unsaved credentials must not share model lists, even on the same host.
  const cacheKey = useMemo(() => trimmedApiKey
    ? crypto.randomUUID()
    : [providerId ?? "", kind, trimmedBaseUrl, "stored"].join("|"),
    [providerId, kind, trimmedBaseUrl, trimmedApiKey],
  );
  const activeRequest = useRef(0);

  const remoteModels = useSyncExternalStore(
    subscribeModelCache,
    () => remoteModelCache.get(cacheKey) ?? EMPTY_MODELS,
  );
  const [fetchError, setFetchError] = useState<string | null>(null);

  useEffect(() => {
    setFetchError(null);
    setLoading(false);
    return () => {
      activeRequest.current++;
      if (trimmedApiKey) remoteModelCache.delete(cacheKey);
    };
  }, [cacheKey, trimmedApiKey]);

  const fetchModels = useCallback(
    async (force = false) => {
      if (!canQueryRemote) return;
      if (!force && remoteModelCache.has(cacheKey)) {
        setFetchError(null);
        return;
      }
      const request = ++activeRequest.current;
      setLoading(true);
      setFetchError(null);
      const res: ModelProviderModelsResult = await listModelProviderModels({
        providerId,
        kind,
        baseUrl: trimmedBaseUrl || undefined,
        apiKey: trimmedApiKey || undefined,
      });
      if (activeRequest.current !== request) return;
      setLoading(false);
      if (res.models.length > 0) {
        setCachedModels(cacheKey, res.models);
        setFetchError(null);
      } else {
        setFetchError(res.error ?? "服务商未返回任何可用模型");
      }
    },
    [
      cacheKey,
      canQueryRemote,
      kind,
      listModelProviderModels,
      providerId,
      trimmedApiKey,
      trimmedBaseUrl,
    ],
  );

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      setSearch("");
      if (canQueryRemote && !remoteModelCache.has(cacheKey)) {
        void fetchModels(false);
      }
    }
  };

  const baseOptions = useMemo(() => {
    const trimmedVal = value.trim();
    if (kind !== "chatgpt" && trimmedVal && !remoteModels.some((m) => m.id === trimmedVal)) {
      return [{ id: trimmedVal, label: "当前已选" }, ...remoteModels];
    }
    return remoteModels;
  }, [kind, remoteModels, value]);

  const query = search.trim();
  const normalizedQuery = query.toLowerCase();

  const filteredOptions = useMemo(() => {
    if (!normalizedQuery) return baseOptions;
    return baseOptions.filter(
      (opt) =>
        opt.id.toLowerCase().includes(normalizedQuery) ||
        (opt.label && opt.label.toLowerCase().includes(normalizedQuery)),
    );
  }, [baseOptions, normalizedQuery]);

  const hasExactMatch =
    query.length > 0 &&
    baseOptions.some((opt) => opt.id.toLowerCase() === normalizedQuery);

  const selectModel = (modelId: string) => {
    const trimmed = modelId.trim();
    if (!trimmed) return;
    onChange(trimmed);
    setOpen(false);
    setSearch("");
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className={cn(
              "justify-between gap-2 bg-background font-mono text-xs font-normal text-foreground shadow-none hover:bg-background",
              size === "sm" ? "h-7 px-2.5" : "h-8 px-2.5",
              !value && "font-sans text-muted-foreground",
              className,
            )}
          />
        }
      >
        <span className="min-w-0 flex-1 truncate text-left">
          {(kind === "chatgpt" && remoteModels.find((opt) => opt.id === value)?.label) || value || placeholder}
        </span>
        <ChevronsUpDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
      </PopoverTrigger>

      <PopoverContent align={align} sideOffset={4} className="w-[310px] p-0">
        <Command shouldFilter={false}>
          <div className="flex items-center gap-1 pr-1.5">
            <div className="min-w-0 flex-1">
              <CommandInput
                autoFocus
                value={search}
                onValueChange={setSearch}
                placeholder={kind === "chatgpt" ? "搜索账号可用的模型…" : "搜索或输入自定义模型 ID…"}
                className="text-xs"
              />
            </div>
            {canQueryRemote && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={loading}
                aria-label="刷新服务商可用模型列表"
                title="从服务商重新拉取可用模型"
                className="mt-1 size-7 shrink-0 rounded-md text-muted-foreground hover:text-foreground"
                onClick={() => void fetchModels(true)}
              >
                {loading ? (
                  <Spinner className="size-3.5" />
                ) : (
                  <RefreshCwIcon className="size-3.5" />
                )}
              </Button>
            )}
          </div>

          <CommandList className="max-h-64">
            {loading && remoteModels.length === 0 && (
              <div className="flex items-center justify-center gap-2 py-5 text-xs text-muted-foreground">
                <Spinner className="size-3.5" />
                <span>正在从服务商获取可用模型…</span>
              </div>
            )}

            {!loading && fetchError && (
              <div className="mx-2 my-1.5 flex items-start justify-between gap-2 rounded-lg bg-destructive/10 px-2.5 py-2 text-xs text-destructive-foreground">
                <div className="flex min-w-0 items-start gap-1.5">
                  <AlertCircleIcon className="mt-0.5 size-3.5 shrink-0" />
                  <span className="break-words">{fetchError}</span>
                </div>
                {canQueryRemote && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="h-5 shrink-0 px-1.5 text-xs text-destructive-foreground hover:bg-destructive/15 hover:text-destructive-foreground"
                    onClick={() => void fetchModels(true)}
                  >
                    重试
                  </Button>
                )}
              </div>
            )}

            {!loading && !canQueryRemote && remoteModels.length === 0 && !query && (
              <div className="px-3 py-4 text-center text-xs leading-relaxed text-muted-foreground">
                {coreStatus !== "connected"
                  ? "连接本地 Core 后可从服务商实时获取模型列表"
                  : kind === "openai_compatible" && !trimmedBaseUrl
                    ? "请先填写 Base URL 与 API Key 以获取可用模型"
                    : "请先填写 API Key 以从服务商获取可用模型"}
              </div>
            )}

            {kind === "chatgpt" && query && !loading && !fetchError && !filteredOptions.length && (
              <div className="p-3 text-xs text-muted-foreground">没有匹配的可用模型</div>
            )}
            {filteredOptions.length > 0 && (
              <CommandGroup
                heading={
                  remoteModels.length > 0
                    ? `服务商可用模型（${remoteModels.length}）`
                    : "当前模型"
                }
              >
                {filteredOptions.map((opt) => (
                  <CommandItem
                    key={opt.id}
                    value={opt.id}
                    data-checked={value === opt.id ? "true" : undefined}
                    onSelect={() => selectModel(opt.id)}
                    className="gap-2 py-1.5 text-xs"
                  >
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-mono text-xs text-foreground">
                        {opt.id}
                      </span>
                      {opt.label && opt.label !== opt.id && (
                        <span className="truncate text-xs text-muted-foreground">
                          {opt.label}
                        </span>
                      )}
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {kind !== "chatgpt" && query && !hasExactMatch && (
              <CommandGroup heading="自定义模型">
                <CommandItem
                  value={`__custom__:${query}`}
                  onSelect={() => selectModel(query)}
                  className="gap-2 py-1.5 text-xs"
                >
                  <PlusIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 truncate">
                    使用自定义：<span className="font-mono font-medium">{query}</span>
                  </span>
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>

          <div className="flex items-center justify-between gap-2 border-t border-border px-2.5 py-1.5 text-xs text-muted-foreground">
            <span className="truncate">
              {kind === "chatgpt" ? "仅展示此 ChatGPT 账号可选的模型" : remoteModels.length > 0
                ? "来自服务商实时列表 · 支持直接输入自定义 ID"
                : "可直接输入任意自定义模型 ID 回车选用"}
            </span>
          </div>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
