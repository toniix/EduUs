/**
 * opportunity-ai-chat/index.ts
 *
 * Supabase Edge Function — entrypoint.
 *
 * Receives:
 *   POST { opportunityId: string, question: string, history?: ChatMessage[] }
 *
 * Returns (on success):
 *   text/event-stream — SSE with chunks: data: {"t":"token"}\n\n
 *   Terminated with: data: [DONE]\n\n
 *
 * Returns (on error, before stream starts):
 *   application/json — { error: "message" }
 *
 * Flow:
 *   1. Validate request
 *   2. Fetch opportunity from Supabase (service role)
 *   3. Build context
 *   4. Call LLM with stream: true via fetchLLMStream()
 *   5. Transform OpenAI SSE → simple {"t": "token"} SSE
 *   6. Stream response to client
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildOpportunityContext } from "./context-builder.ts";
import { fetchLLMStream, type ChatMessage } from "./ai-client.ts";
import { getCorsHeaders, getSupabaseAdminKey } from "../_shared/security.ts";

// ─── Rate limiting (in-memory sliding window per IP) ─────────────────────────

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 15;
const ipRequestLog = new Map<string, number[]>();

function getClientIp(req: Request): string {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  return "unknown";
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;

  // Periodic cleanup to keep memory bounded
  if (ipRequestLog.size > 1000) {
    for (const [key, timestamps] of ipRequestLog.entries()) {
      const recent = timestamps.filter((t) => t > cutoff);
      if (recent.length === 0) {
        ipRequestLog.delete(key);
      } else {
        ipRequestLog.set(key, recent);
      }
    }
  }

  const existing = ipRequestLog.get(ip) ?? [];
  const recent = existing.filter((t) => t > cutoff);

  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipRequestLog.set(ip, recent);
    const oldest = recent[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  ipRequestLog.set(ip, recent);
  return { allowed: true, retryAfterSec: 0 };
}

// ─── Response helpers ─────────────────────────────────────────────────────────

function jsonError(
  message: string,
  corsHeaders: Record<string, string>,
  status = 400,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      ...corsHeaders,
      ...(extraHeaders ?? {}),
      "Content-Type": "application/json",
    },
  });
}

function sseResponse(
  readable: ReadableStream<Uint8Array>,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(readable, {
    headers: {
      ...corsHeaders,
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
    },
  });
}

// ─── SSE Transform ────────────────────────────────────────────────────────────

/**
 * transformOpenAIStream
 *
 * Reads the OpenAI SSE body (data: {...choices:[{delta:{content:"t"}}]}\n\n)
 * and re-emits a simplified format: data: {"t":"token"}\n\n
 * Ends with: data: [DONE]\n\n
 *
 * On stream error, emits: data: {"error":"message"}\n\n before closing.
 */
function transformOpenAIStream(
  llmBody: ReadableStream<Uint8Array>
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = llmBody.getReader();
      let buffer = "";

      const emit = (chunk: string) =>
        controller.enqueue(encoder.encode(chunk));

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });

          // SSE lines are separated by \n; a message ends with \n\n
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? ""; // keep incomplete last line in buffer

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;

            const data = trimmed.slice(5).trim();

            if (data === "[DONE]") {
              emit("data: [DONE]\n\n");
              continue;
            }

            try {
              const parsed = JSON.parse(data);
              const token: string | undefined =
                parsed?.choices?.[0]?.delta?.content;
              if (token) {
                emit(`data: ${JSON.stringify({ t: token })}\n\n`);
              }
            } catch {
              // Malformed JSON chunk — skip silently
            }
          }
        }
      } catch (err) {
        console.error("Stream transform error:", err);
        emit(`data: ${JSON.stringify({ error: "stream_error" })}\n\n`);
      } finally {
        reader.releaseLock();
        controller.close();
      }
    },
  });
}

// ─── Handler ──────────────────────────────────────────────────────────────────

serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonError("Method Not Allowed", corsHeaders, 405);
  }

  // ── 0. Per-IP sliding-window rate limiting ───────────────────────────────
  const clientIp = getClientIp(req);
  const rateLimit = checkRateLimit(clientIp);
  if (!rateLimit.allowed) {
    return jsonError(
      "Has superado el límite de consultas. Por favor, espera un minuto e inténtalo de nuevo.",
      corsHeaders,
      429,
      { "Retry-After": String(rateLimit.retryAfterSec) },
    );
  }

  // ── 1. Parse and validate body ───────────────────────────────────────────
  let body: {
    opportunityId?: string;
    question?: string;
    history?: ChatMessage[];
  };

  try {
    body = await req.json();
  } catch {
    return jsonError("El cuerpo de la solicitud no es JSON válido.", corsHeaders);
  }

  const { opportunityId, question, history = [] } = body;

  if (!opportunityId || typeof opportunityId !== "string") {
    return jsonError(
      "El campo 'opportunityId' es requerido y debe ser un string.",
      corsHeaders,
    );
  }

  if (!question || typeof question !== "string" || question.trim().length === 0) {
    return jsonError(
      "El campo 'question' es requerido y no puede estar vacío.",
      corsHeaders,
    );
  }

  if (question.trim().length > 1000) {
    return jsonError(
      "La pregunta excede el límite de 1000 caracteres.",
      corsHeaders,
    );
  }

  if (history !== undefined && !Array.isArray(history)) {
    return jsonError(
      "El campo 'history' debe ser una lista de mensajes.",
      corsHeaders,
    );
  }

  // ── 2. Fetch opportunity from Supabase ───────────────────────────────────
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseServiceKey = getSupabaseAdminKey();

  if (!supabaseUrl || !supabaseServiceKey) {
    console.error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY");
    return jsonError("Error de configuración del servidor.", corsHeaders, 500);
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  const { data: opportunity, error: dbError } = await supabase
    .from("opportunities")
    .select(
      "title, description, organization, country, location, modality, audience, " +
      "deadline, benefits, requirements, contact, social_links, " +
      "application_steps, documentation, video_url, is_published"
    )
    .eq("id", opportunityId)
    .single();

  if (dbError) {
    console.error("Supabase error fetching opportunity:", dbError);
    return jsonError(
      "No se pudo obtener la información de la oportunidad.",
      corsHeaders,
      404,
    );
  }

  if (!opportunity) {
    return jsonError("Oportunidad no encontrada.", corsHeaders, 404);
  }

  if (opportunity.is_published === false) {
    return jsonError("Oportunidad no disponible.", corsHeaders, 403);
  }

  // ── 3. Build context ─────────────────────────────────────────────────────
  const context = buildOpportunityContext(opportunity);

  // ── 4. Sanitize history (max 10 turns, max 1500 chars each) ──────────────
  const sanitizedHistory: ChatMessage[] = Array.isArray(history)
    ? history
        .filter(
          (m) =>
            m &&
            (m.role === "user" || m.role === "assistant") &&
            typeof m.content === "string"
        )
        .slice(-10)
        .map((m) => ({
          role: m.role,
          content: m.content.slice(0, 1500),
        }))
    : [];

  // ── 5. Fetch LLM stream ──────────────────────────────────────────────────
  let llmResponse: Response;
  try {
    llmResponse = await fetchLLMStream(context, question.trim(), sanitizedHistory);
  } catch (err) {
    console.error("LLM fetch error:", err);
    return jsonError(
      "El asistente no está disponible en este momento.",
      corsHeaders,
      503,
    );
  }

  // ── 6. Transform and stream to client ────────────────────────────────────
  const outputStream = transformOpenAIStream(llmResponse.body!);
  return sseResponse(outputStream, corsHeaders);
});
