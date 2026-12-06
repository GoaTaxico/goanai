import { ERROR_BUSY, ERROR_IMAGE_LIMIT, ERROR_UNAVAILABLE } from "@/lib/limits";
import { blockImages, takeImage, releaseImage } from "@/lib/quotas";
import { storeGeneratedImageBytes } from "@/lib/stored-image";
import { getClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";

const IMAGE_MODEL = process.env.BHARAT_IMAGE_MODEL?.trim() || "muse-image-1.0";

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function apiKey() {
  return process.env.MODEL_API_KEY?.trim() || process.env.XKIRO_API_KEY?.trim() || "";
}

function baseUrl() {
  const explicit = process.env.MODEL_API_BASE_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, "");
  const modelKey = process.env.MODEL_API_KEY?.trim() || "";
  const xkiroKey = process.env.XKIRO_API_KEY?.trim() || "";
  if (xkiroKey && !process.env.MODEL_API_KEY?.trim()) return "https://api.xkiro.com/v1";
  if (modelKey.startsWith("sk-xt-") || modelKey.startsWith("sk-xk-")) return "https://api.xkiro.com/v1";
  return "https://api.meta.ai/v1";
}

function parseDataUrl(input: string) {
  const match = input.match(/^data:([^;,]+)?(?:;base64)?,(.*)$/i);
  if (!match) return null;
  const mime = match[1] || "application/octet-stream";
  try {
    return { mime, bytes: Buffer.from(match[2], "base64") };
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const key = apiKey();
  if (!key) return json({ error: ERROR_UNAVAILABLE }, 503);

  let prompt = "";
  try {
    const payload = (await request.json()) as { prompt?: unknown };
    prompt = typeof payload.prompt === "string" ? payload.prompt.trim().slice(0, 800) : "";
  } catch {
    return json({ error: ERROR_BUSY }, 400);
  }
  if (prompt.length < 2) return json({ error: ERROR_BUSY }, 400);

  const ip = getClientIp(request);
  if (!takeImage(ip)) return json({ error: ERROR_IMAGE_LIMIT }, 429);

  try {
    const response = await fetch(`${baseUrl()}/images/generations`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: IMAGE_MODEL,
        prompt,
        n: 1,
        size: "1024x1024",
        response_format: "b64_json",
      }),
      signal: AbortSignal.timeout(60_000),
    });

    if (response.status === 402 || response.status === 429) {
      blockImages();
      releaseImage(ip);
      return json({ error: ERROR_IMAGE_LIMIT }, 429);
    }
    if (!response.ok) {
      console.error("[bharat] image generation failed", response.status);
      releaseImage(ip);
      return json({ error: ERROR_BUSY }, 502);
    }

    const data = (await response.json()) as {
      data?: Array<{ b64_json?: string; url?: string }>;
      output_format?: string;
    };
    const item = data.data?.[0];
    if (!item) {
      releaseImage(ip);
      return json({ error: ERROR_BUSY }, 502);
    }

    let url: string | null = null;
    if (item.b64_json) {
      const contentType = data.output_format === "jpeg" ? "image/jpeg" : data.output_format === "png" ? "image/png" : "image/webp";
      url = await storeGeneratedImageBytes(Buffer.from(item.b64_json, "base64"), contentType);
    } else if (item.url?.startsWith("data:")) {
      const parsed = parseDataUrl(item.url);
      if (parsed) url = await storeGeneratedImageBytes(parsed.bytes, parsed.mime);
    }

    if (!url) {
      releaseImage(ip);
      return json({ error: ERROR_BUSY }, 502);
    }
    return json({ status: "succeeded", url });
  } catch (error) {
    console.error("[bharat] image generation error", error);
    releaseImage(ip);
    return json({ error: ERROR_BUSY }, 502);
  }
}
