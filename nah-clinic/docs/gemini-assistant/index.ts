// Supabase Edge Function: gemini-assistant
// ---------------------------------------------------------------
// Aria — the assistant for the Naseem Ashraf Homeopathic Clinic app.
//
// v2.2.43 — TWO PROVIDERS. This function is still a THIN GENERIC
// PROXY: it holds the API keys (as secrets, set by the clinic owner
// in the Supabase Dashboard) and forwards whatever the app sends.
// It has NO prompts, NO modes, NO document-type logic, NO answer
// parsing — all of that lives in the APP now
// (src/services/ALGAriaPrompts.ts), so AI behaviour improvements
// still ship in the APK only.
//
// Routing is by MODEL NAME, sent by the app:
//   models starting with "meta/"  → OpenRouter (Muse Spark — Meta's
//     model, reached through OpenRouter because Meta's direct API is
//     blocked in Pakistan; the user approved this route 2026-11-17).
//     The app sends ONLY the Standard model meta/muse-spark-1.3 —
//     NEVER the discounted variant (its terms let Meta train on the
//     prompts and completions it sees).
//   everything else                → Gemini (unchanged: the proxy
//     tries the fallback model once on 404/429/503/504).
// The app sends Gemini first (free) and Muse LAST (paid, only the
// overflow traffic Gemini could not serve) — see ALG_ARIA_MODEL_CHAIN.
//
// What the app sends (POST JSON body):
//   model?: string            — default gemini-3.8-flash
//   fallbackModel?: string    — default gemini-3.5-flash-lite
//                             (Gemini path only; OpenRouter is a
//                             single attempt, no fallback)
//   systemPrompt: string      — REQUIRED; the app owns every prompt
//   messages: [{ role: "user" | "assistant", text: string }]
//   context?: unknown         — clinic snapshot, prepended as a user turn
//   file?: { mimeType, data, name? } — attached document (Gemini:
//                             inlineData; OpenRouter: image_url for
//                             images, a `file` part for PDFs)
//   generationConfig?: object — forwarded as-is to Gemini; for
//                             OpenRouter, temperature is forwarded and
//                             responseMimeType "application/json"
//                             becomes response_format json_object.
//                             Default when absent: JSON output at
//                             temperature 0.2 (both providers).
//   tools?: unknown[]         — forwarded as-is to Gemini ONLY (e.g.
//                             Google Search grounding). NEVER sent to
//                             OpenRouter (grounding does not exist
//                             there) — a grounded request that reached
//                             OpenRouter would answer ungrounded.
// What it returns: { text: string } — the raw model text. The app
// parses and validates it (JSON envelope, visit fill, or plain text).
// On failure it returns { error: "<friendly message>" } with an HTTP
// status the app translates (see geminiError / openRouterError).
//
// Allowlist (v2.2.55, deep-audit F10): only the models the app actually
// sends may be requested, and every part of the request is size-capped,
// so a stolen session cannot spend the owner's keys on other models or
// huge payloads. JWT verification stays ON (the default), so only the
// signed-in clinic user can call it at all. When the app's model chain
// changes (ALGAriaPrompts.ts), update ALLOWED_MODELS here and redeploy.
//
// SECRETS (Edge Functions → Secrets, set by the clinic owner):
//   GEMINI_API_KEY      — from Google AI Studio
//                         (https://aistudio.google.com/apikey)
//   OPENROUTER_API_KEY  — from OpenRouter (https://openrouter.ai/keys)
//                         — needed ONLY for the Muse fallback step.
//                         Each provider's key is checked only when a
//                         request routes to that provider.
// The OpenRouter account also needs credits — Muse answers only
// while the account has a balance (Standard tier $1.25/$4.25 per 1M
// tokens; fallback-only use is a small cost).
//
// DEPLOY (no CLI needed — the Supabase Dashboard):
//   1. Dashboard → Edge Functions → "Deploy a new function" → "Via Editor"
//   2. Name it exactly: gemini-assistant
//   3. Delete the template code, paste this WHOLE file, click Deploy.
//   4. Edge Functions → Secrets → add GEMINI_API_KEY = your Gemini API
//      key and OPENROUTER_API_KEY = your OpenRouter API key.
//   5. Done — Aria in the app works as soon as the clinic user
//      is signed in. (The clinic auth user must exist first — the same
//      login the cloud sync uses.)
// UPDATING an already-deployed function: Dashboard → Edge Functions →
// gemini-assistant → Code tab → delete all code → paste this WHOLE file
// → "Deploy updates". The GEMINI_API_KEY secret stays as it is; ADD the
// OPENROUTER_API_KEY secret (new in v2.2.43). After THIS update, the
// function only needs touching again if a provider's API changes.
//
// Single self-contained file (no imports) so it pastes cleanly into the
// Dashboard editor. The Gemini fallback model is tried ONCE when the
// primary call fails in a way the fallback could survive — 404
// (retired name), 429 (rate-limited — the lite model has its own quota
// pool), 503 (overloaded) or 504 (timed out). A 400/401/403 is never
// retried (same payload, same key — it would fail the same way).
// OpenRouter is a single attempt: the app's chain already tried two
// Gemini pairs before Muse, and a second Muse attempt would only
// spend more of the doctor's credits on the same overloaded moment.

const DEFAULT_MODEL = "gemini-3.8-flash";
const ALLOWED_MODELS = new Set([
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
  "gemini-3.1-flash-lite",
  "meta/muse-spark-1.3",
]);
const MAX_SYSTEM_PROMPT_CHARS = 60000;
const MAX_MESSAGES = 30;
const MAX_MESSAGE_CHARS = 20000;
const MAX_CONTEXT_CHARS = 400000;
const MAX_FILE_BASE64_CHARS = 8 * 1024 * 1024;
const ALLOWED_FILE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "application/pdf"]);
const DEFAULT_FALLBACK_MODEL = "gemini-3.5-flash-lite";
const GEMINI_URL = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
/** Provider call timeout — read per call from the env so tests can shrink it. */
function callTimeoutMs(): number {
  const n = Number(Deno.env.get("GEMINI_TIMEOUT_MS") ?? "45000");
  return Number.isFinite(n) && n > 0 ? n : 45000;
}

// CORS: the app calls from the Android APK's localhost origin and the
// desktop app's app:// origin, so the origin is not pinned — the JWT
// (verified by Supabase before this code runs) is the security, not CORS.
const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}
interface ProxyRequest {
  model?: string;
  fallbackModel?: string;
  systemPrompt?: string;
  messages?: ChatMessage[];
  context?: unknown;
  file?: { mimeType?: string; data?: string; name?: string };
  generationConfig?: Record<string, unknown>;
  tools?: unknown[];
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

/** Translate a Gemini failure into the friendly error the app shows. */
function geminiError(result: { status: number; message: string }): Response {
  if (result.status === 504) {
    return json({ error: "Aria took too long to answer. Please try again." }, 502);
  }
  if (result.status === 429) {
    return json({ error: "Aria is busy right now (quota). Wait a minute and try again." }, 429);
  }
  if (result.status === 400 || result.status === 401 || result.status === 403) {
    return json({ error: `Gemini rejected the request: ${result.message}` }, 502);
  }
  return json({ error: `Aria could not answer: ${result.message}` }, 502);
}

/**
 * Translate an OpenRouter failure into the friendly error the app
 * shows. 402 (insufficient credits) is its own case: the doctor has
 * to top up the OpenRouter account — no model helps, so the app
 * shows this immediately instead of the generic busy message.
 */
function openRouterError(result: { status: number; message: string }): Response {
  if (result.status === 504) {
    return json({ error: "Aria took too long to answer. Please try again." }, 502);
  }
  if (result.status === 429) {
    return json({ error: "Aria is busy right now (quota). Wait a minute and try again." }, 429);
  }
  if (result.status === 402) {
    return json({ error: "Aria\u2019s OpenRouter credits are finished. Add credits at openrouter.ai to use Muse again." }, 402);
  }
  if (result.status === 400 || result.status === 401 || result.status === 403) {
    return json({ error: `OpenRouter rejected the request: ${result.message}` }, 502);
  }
  return json({ error: `Aria could not answer: ${result.message}` }, 502);
}

/**
 * Whether a failed primary call is worth retrying on the fallback model:
 * 404 (retired model name), 429 (rate-limited — the lite model has its
 * own quota pool), 503 (the primary model is overloaded) and 504 (our
 * own timeout — the call hung). A 400/401/403 is NOT retried: a bad
 * request or an auth/config problem would fail the same way on the
 * fallback, since the payload and the key are identical.
 * Live lesson (2026-11-17): gemini-3.8-flash returned 503 "high demand"
 * and the old 404/400-only fallback left the user with a hard failure.
 * Gemini path only — the OpenRouter path is a single attempt.
 */
function shouldFallback(status: number): boolean {
  return status === 404 || status === 429 || status === 503 || status === 504;
}

async function callGemini(
  apiKey: string,
  model: string,
  body: unknown,
): Promise<{ ok: true; text: string } | { ok: false; status: number; message: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), callTimeoutMs());
  let res: Response;
  try {
    res = await fetch(GEMINI_URL(model), {
      method: "POST",
      headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    if (ctrl.signal.aborted) {
      return { ok: false, status: 504, message: "Aria took too long to answer. Please try again." };
    }
    return { ok: false, status: 502, message: e instanceof Error ? e.message : "Network error" };
  }
  clearTimeout(timer);
  if (!res.ok) {
    let message = `Gemini returned ${res.status}`;
    try {
      const err = (await res.json()) as { error?: { message?: string } };
      if (err?.error?.message) message = err.error.message;
    } catch {
      /* keep the status message */
    }
    return { ok: false, status: res.status, message };
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? "")
    .join("");
  if (!text.trim()) return { ok: false, status: 502, message: "Gemini gave an empty answer." };
  return { ok: true, text };
}

/**
 * One OpenRouter call (Muse via OpenRouter — OpenAI-compatible chat
 * completions). Single attempt: the app's chain already tried two
 * Gemini pairs before Muse, and a retry would only spend more of the
 * doctor's credits on the same overloaded moment.
 */
async function callOpenRouter(
  apiKey: string,
  model: string,
  body: unknown,
): Promise<{ ok: true; text: string } | { ok: false; status: number; message: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), callTimeoutMs());
  let res: Response;
  try {
    res = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    if (ctrl.signal.aborted) {
      return { ok: false, status: 504, message: "Aria took too long to answer. Please try again." };
    }
    return { ok: false, status: 502, message: e instanceof Error ? e.message : "Network error" };
  }
  clearTimeout(timer);
  if (!res.ok) {
    let message = `OpenRouter returned ${res.status}`;
    try {
      const err = (await res.json()) as { error?: { message?: string } | string };
      if (typeof err?.error === "string") message = err.error;
      else if (err?.error?.message) message = err.error.message;
    } catch {
      /* keep the status message */
    }
    return { ok: false, status: res.status, message };
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  const text = typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.filter((p) => p.type === "text").map((p) => p.text ?? "").join("")
      : "";
  if (!text.trim()) return { ok: false, status: 502, message: "OpenRouter gave an empty answer." };
  return { ok: true, text };
}

/**
 * Translate the app's proxy request into an OpenRouter (OpenAI-style)
 * chat-completions body: the system prompt becomes a system message,
 * the clinic snapshot a user turn, the history maps user/assistant
 * directly (Gemini's "model" role is "assistant" here), and the
 * attached file rides on the last user message — an image_url data
 * URL for images, a `file` part for PDFs (OpenRouter's PDF format).
 * Tools are NEVER forwarded (grounding does not exist on OpenRouter).
 * generationConfig: temperature is forwarded; a JSON mime type
 * becomes response_format json_object. When the app sends no
 * generationConfig, JSON output at temperature 0.2 is the default —
 * the same default as the Gemini path.
 */
function buildOpenRouterBody(
  input: ProxyRequest,
  systemPrompt: string,
  model: string,
  messages: ChatMessage[],
): Record<string, unknown> {
  const out: Array<{ role: string; content: unknown }> = [
    { role: "system", content: systemPrompt },
  ];
  if (input.context !== undefined) {
    out.push({
      role: "user",
      content: `Clinic data (use this to answer questions; counts, today's totals, and medicines/patients matching the question):\n${JSON.stringify(input.context ?? {})}`,
    });
  }
  for (const m of messages) {
    out.push({ role: m.role === "assistant" ? "assistant" : "user", content: m.text });
  }
  if (input.file?.data && input.file?.mimeType) {
    for (let i = out.length - 1; i >= 0; i--) {
      if (out[i].role !== "user") continue;
      const text = typeof out[i].content === "string" ? out[i].content : "";
      const parts: Array<Record<string, unknown>> = [{ type: "text", text }];
      if (input.file.mimeType.startsWith("image/")) {
        parts.push({ type: "image_url", image_url: { url: `data:${input.file.mimeType};base64,${input.file.data}` } });
      } else if (input.file.mimeType === "application/pdf") {
        parts.push({
          type: "file",
          file: { filename: input.file.name ?? "document.pdf", file_data: `data:application/pdf;base64,${input.file.data}` },
        });
      }
      out[i] = { role: "user", content: parts };
      break;
    }
  }
  const body: Record<string, unknown> = { model, messages: out };
  const gc = input.generationConfig;
  if (gc && typeof gc === "object" && !Array.isArray(gc)) {
    if (typeof gc.temperature === "number") body.temperature = gc.temperature;
    if (gc.responseMimeType === "application/json") body.response_format = { type: "json_object" };
  } else {
    body.temperature = 0.2;
    body.response_format = { type: "json_object" };
  }
  return body;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return json({ error: "Use POST." }, 405);
  }
  let input: ProxyRequest;
  try {
    input = (await req.json()) as ProxyRequest;
  } catch {
    return json({ error: "The request body was not valid JSON." }, 400);
  }

  const systemPrompt = typeof input.systemPrompt === "string" ? input.systemPrompt.trim() : "";
  if (!systemPrompt) {
    return json({ error: "Send a systemPrompt — the app owns every prompt." }, 400);
  }
  const messages = Array.isArray(input.messages) ? input.messages : [];
  if (messages.length === 0 || typeof messages[messages.length - 1]?.text !== "string") {
    return json({ error: "Send at least one message." }, 400);
  }
  const model = typeof input.model === "string" && input.model.trim() ? input.model.trim() : DEFAULT_MODEL;
  const fallbackModel = typeof input.fallbackModel === "string" && input.fallbackModel.trim()
    ? input.fallbackModel.trim()
    : DEFAULT_FALLBACK_MODEL;
  if (!ALLOWED_MODELS.has(model) || !ALLOWED_MODELS.has(fallbackModel)) {
    return json({ error: "That model is not allowed." }, 400);
  }
  if (systemPrompt.length > MAX_SYSTEM_PROMPT_CHARS || messages.length > MAX_MESSAGES
    || messages.some((m) => typeof m?.text !== "string" || m.text.length > MAX_MESSAGE_CHARS)) {
    return json({ error: "The request is too large." }, 413);
  }
  if (input.context !== undefined && JSON.stringify(input.context).length > MAX_CONTEXT_CHARS) {
    return json({ error: "The request is too large." }, 413);
  }
  if (input.file?.data) {
    if (typeof input.file.data !== "string" || input.file.data.length > MAX_FILE_BASE64_CHARS
      || !ALLOWED_FILE_TYPES.has(String(input.file.mimeType ?? ""))) {
      return json({ error: "That file type or size is not allowed." }, 413);
    }
  }

  // Route by model name: "meta/" models go to OpenRouter (Muse Spark);
  // everything else goes to Gemini. Each provider's key is checked
  // ONLY when a request routes to it — a missing Gemini key must not
  // block Muse, and a missing OpenRouter key must not block Gemini.
  const useOpenRouter = model.startsWith("meta/");
  const secretName = useOpenRouter ? "OPENROUTER_API_KEY" : "GEMINI_API_KEY";
  const apiKey = Deno.env.get(secretName);
  if (!apiKey) {
    return json(
      { error: `${secretName} is not set on this function. Add it in Edge Functions → Secrets.` },
      500,
    );
  }

  if (useOpenRouter) {
    const openRouterBody = buildOpenRouterBody(input, systemPrompt, model, messages);
    const result = await callOpenRouter(apiKey, model, openRouterBody);
    if (!result.ok) return openRouterError(result);
    // The raw model text goes back to the app untouched — the app
    // parses and validates it (JSON envelope, visit fill, or plain
    // text). Tools were never forwarded, so a grounded request that
    // reached here answers from the model's own knowledge.
    return json({ text: result.text });
  }

  // The clinic-data snapshot goes first so the model answers from real
  // data; the history follows; the uploaded file (if any) rides on the
  // last user message as an inline part Gemini can read.
  const contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> = [];
  if (input.context !== undefined) {
    contents.push({
      role: "user",
      parts: [
        {
          text: `Clinic data (use this to answer questions; counts, today's totals, and medicines/patients matching the question):\n${JSON.stringify(input.context ?? {})}`,
        },
      ],
    });
  }
  for (const m of messages) {
    contents.push({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.text }] as Array<Record<string, unknown>>,
    });
  }
  if (input.file?.data && input.file?.mimeType) {
    const last = contents[contents.length - 1];
    if (last.role === "user") {
      last.parts.push({ inlineData: { mimeType: input.file.mimeType, data: input.file.data } });
    }
  }

  // generationConfig and tools are forwarded exactly as the app sent
  // them — the app decides the output shape and the tools (e.g. Google
  // Search grounding needs plain text, no JSON mime type). When the app
  // sends no generationConfig, JSON output at temperature 0.2 is the
  // default (the chat and parse calls both want structured JSON).
  const geminiBody: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    generationConfig: input.generationConfig && typeof input.generationConfig === "object" && !Array.isArray(input.generationConfig)
      ? input.generationConfig
      : { temperature: 0.2, responseMimeType: "application/json" },
  };
  if (Array.isArray(input.tools)) {
    geminiBody.tools = input.tools;
  }

  // One retry on the fallback model when the primary call fails in a way
  // the fallback could survive (see shouldFallback) — an overloaded,
  // rate-limited or hung primary, or a retired model name. A quota error
  // on BOTH models still comes back as 429; an auth/config error is
  // never retried.
  let result = await callGemini(apiKey, model, geminiBody);
  if (!result.ok && shouldFallback(result.status)) {
    result = await callGemini(apiKey, fallbackModel, geminiBody);
  }
  if (!result.ok) return geminiError(result);
  // The raw model text goes back to the app untouched — the app parses
  // and validates it (JSON envelope, visit fill, or plain text).
  return json({ text: result.text });
});
