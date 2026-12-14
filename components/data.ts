"use client";

import { useEffect, useState } from "react";

export async function api<T>(url: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method, signal, cache: "no-store",
    ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Couldn’t complete the request.");
  return result as T;
}

export type RequestData = typeof api;

export function useResource<T>(url: string | null, revision: number, request: RequestData = api) {
  const [result, setResult] = useState<{ url: string; data?: T; error?: string }>();
  useEffect(() => {
    if (!url) return;
    const abort = new AbortController();
    request<T>(url, "GET", undefined, abort.signal).then(
      data => { if (!abort.signal.aborted) setResult({ url, data }); },
      error => { if (!abort.signal.aborted) setResult(previous => ({ url, error: error.message, data: previous?.url === url ? previous.data : undefined })); },
    );
    return () => abort.abort();
  }, [url, revision, request]);
  return result?.url === url ? result : undefined;
}

export function previewTime(value: string) {
  const time = new Date(value);
  return new Date().toDateString() === time.toDateString()
    ? time.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : time.toLocaleDateString([], { month: "short", day: "numeric" });
}
