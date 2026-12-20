import PocketBase from "pocketbase";

// Uses current origin automatically so IP changes require zero frontend rebuild (P1-D03)
export const pb = new PocketBase(
  typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:8090"
);

pb.autoCancellation(false);

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string>) || {}),
  };
  if (pb.authStore.token) {
    headers["Authorization"] = `Bearer ${pb.authStore.token}`;
  }
  const res = await fetch(path, { ...options, headers });
  let data: any = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }
  if (!res.ok) {
    const err = new Error(data?.message || `Erreur serveur (${res.status})`) as Error & {
      status?: number;
      data?: any;
    };
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data as T;
}
