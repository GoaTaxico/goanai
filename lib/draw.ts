import { ERROR_IMAGE_LIMIT, ERROR_UNAVAILABLE } from "@/lib/limits";

type Drawn =
  | { ok: true; url: string }
  | { ok: false; error: "image_limit" | "unavailable" | "failed" };

export async function drawPicture(prompt: string, signal: AbortSignal): Promise<Drawn> {
  const response = await fetch("/api/image", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt }),
    signal,
  });
  const payload = (await response.json()) as { status?: string; url?: string; error?: string };
  if (!response.ok || payload.status !== "succeeded" || !payload.url?.startsWith("/images/")) {
    if (payload.error === ERROR_IMAGE_LIMIT) return { ok: false, error: "image_limit" };
    if (payload.error === ERROR_UNAVAILABLE) return { ok: false, error: "unavailable" };
    return { ok: false, error: "failed" };
  }
  return { ok: true, url: payload.url };
}
