import { useState } from "react";
import { loadPreference, savePreference } from "@/store/outbox";
import { toast } from "@/components/ui/toast";

// Updates stay with their owner even when a late acknowledgement arrives after navigation.
export function useDraft<T>(key: string, initial: T) {
  const read = () => ({ key, value: loadPreference<T>(key, initial) });
  const [current, set] = useState(read);
  if (current.key !== key) set(read());
  function write(value: T) {
    if (!savePreference(key, value)) {
      toast.add({ title: "草稿暂时无法写入本机，请勿离开此页", type: "warning" });
    }
    set((prev) => (prev.key === key ? { key, value } : prev));
  }
  function clear() {
    // Don't erase newer edits made while the request was pending.
    const saved = loadPreference<T | null>(key, null);
    if (saved !== null && JSON.stringify(saved) !== JSON.stringify(current.value)) return;
    savePreference(key, null);
    set((prev) => (prev === current ? { key, value: initial } : prev));
  }
  return [current.value, write, clear] as const;
}
