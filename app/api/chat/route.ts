import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
} from "ai";

import { ERROR_BUSY, ERROR_LIMIT, ERROR_UNAVAILABLE } from "@/lib/limits";
import { prepareMessages, redactStream } from "@/lib/messages";
import { BHARAT_INSTRUCTIONS, hasModelApiKey, resolveModel } from "@/lib/models";
import { consumeDailyMessage, getClientIp } from "@/lib/rate-limit";
import { indiaTools } from "@/lib/tools";

export const runtime = "nodejs";
export const maxDuration = 60;

function plain(body: string, status: number) {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export async function POST(request: Request) {
  let payload: { messages?: unknown };

  try {
    payload = await request.json();
  } catch {
    return plain(ERROR_BUSY, 400);
  }

  const model = resolveModel();
  if (!model || !hasModelApiKey()) {
    console.error("[bharat] Missing MODEL_API_KEY. Set it in .env.local (server-only).");
    return plain("missing_api_key", 503);
  }

  const messages = prepareMessages(payload.messages);
  if (!messages) return plain(ERROR_BUSY, 400);

  const usage = consumeDailyMessage(getClientIp(request));
  if (!usage.ok) {
    return plain(ERROR_LIMIT, 429);
  }

  try {
    const result = streamText({
      model,
      instructions: BHARAT_INSTRUCTIONS,
      messages: await convertToModelMessages(messages),
      tools: indiaTools,
      stopWhen: isStepCount(4),
      abortSignal: request.signal,
      maxRetries: 2,
    });

    return createUIMessageStreamResponse({
      stream: redactStream(
        toUIMessageStream({
          stream: result.stream,
          sendReasoning: false,
          sendSources: false,
          onError: (error) => {
            console.error("[bharat] stream failed", error);
            const status =
              typeof error === "object" && error && "statusCode" in error
                ? Number(error.statusCode)
                : 0;
            if (status === 401 || status === 403) {
              return "auth_error";
            }
            if (status === 402 || status === 429) {
              return "provider_limit";
            }
            if (status === 404) {
              return "model_unavailable";
            }
            return ERROR_BUSY;
          },
        }),
      ),
    });
  } catch (error) {
    console.error("[bharat] chat failed", error);
    return plain(ERROR_BUSY, 500);
  }
}
