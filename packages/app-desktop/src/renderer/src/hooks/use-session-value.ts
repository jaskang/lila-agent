import { useLayoutEffect, useRef, useState } from "react";

// Keep navigation in memory only. Searches can include private contact names.
const positions = new Map<string, unknown>();
export function useSessionValue<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() =>
    positions.has(key) ? (positions.get(key) as T) : initial,
  );
  useLayoutEffect(() => {
    positions.set(key, value);
  }, [key, value]);
  return [value, setValue] as const;
}

export function useFeedScroll(key: string) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const top = positions.get(key);
    if (typeof top === "number") list.scrollTop = top;
    const remember = () => positions.set(key, list.scrollTop);
    list.addEventListener("scroll", remember);
    return () => list.removeEventListener("scroll", remember);
  }, [key]);
  return ref;
}
