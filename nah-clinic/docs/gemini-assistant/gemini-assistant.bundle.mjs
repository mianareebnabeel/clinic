// ../v2243/gemini-assistant/index.ts
var DEFAULT_MODEL = "gemini-3.8-flash";
var DEFAULT_FALLBACK_MODEL = "gemini-3.5-flash-lite";
var GEMINI_URL = (model) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
var OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
function callTimeoutMs() {
  const n = Number(Deno.env.get("GEMINI_TIMEOUT_MS") ?? "45000");
  return Number.isFinite(n) && n > 0 ? n : 45e3;
}
var CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type"
};
function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
  });
}
function geminiError(result) {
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
function openRouterError(result) {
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
function shouldFallback(status) {
  return status === 404 || status === 429 || status === 503 || status === 504;
}
async function callGemini(apiKey, model, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), callTimeoutMs());
  let res;
  try {
    res = await fetch(GEMINI_URL(model), {
      method: "POST",
      headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal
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
      const err = await res.json();
      if (err?.error?.message) message = err.error.message;
    } catch {
    }
    return { ok: false, status: res.status, message };
  }
  const data = await res.json();
  const text = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
  if (!text.trim()) return { ok: false, status: 502, message: "Gemini gave an empty answer." };
  return { ok: true, text };
}
async function callOpenRouter(apiKey, model, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), callTimeoutMs());
  let res;
  try {
    res = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal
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
      const err = await res.json();
      if (typeof err?.error === "string") message = err.error;
      else if (err?.error?.message) message = err.error.message;
    } catch {
    }
    return { ok: false, status: res.status, message };
  }
  const data = await res.json();
  const content = data.choices?.[0]?.message?.content;
  const text = typeof content === "string" ? content : Array.isArray(content) ? content.filter((p) => p.type === "text").map((p) => p.text ?? "").join("") : "";
  if (!text.trim()) return { ok: false, status: 502, message: "OpenRouter gave an empty answer." };
  return { ok: true, text };
}
function buildOpenRouterBody(input, systemPrompt, model, messages) {
  const out = [
    { role: "system", content: systemPrompt }
  ];
  if (input.context !== void 0) {
    out.push({
      role: "user",
      content: `Clinic data (use this to answer questions; counts, today's totals, and medicines/patients matching the question):
${JSON.stringify(input.context ?? {})}`
    });
  }
  for (const m of messages) {
    out.push({ role: m.role === "assistant" ? "assistant" : "user", content: m.text });
  }
  if (input.file?.data && input.file?.mimeType) {
    for (let i = out.length - 1; i >= 0; i--) {
      if (out[i].role !== "user") continue;
      const text = typeof out[i].content === "string" ? out[i].content : "";
      const parts = [{ type: "text", text }];
      if (input.file.mimeType.startsWith("image/")) {
        parts.push({ type: "image_url", image_url: { url: `data:${input.file.mimeType};base64,${input.file.data}` } });
      } else if (input.file.mimeType === "application/pdf") {
        parts.push({
          type: "file",
          file: { filename: input.file.name ?? "document.pdf", file_data: `data:application/pdf;base64,${input.file.data}` }
        });
      }
      out[i] = { role: "user", content: parts };
      break;
    }
  }
  const body = { model, messages: out };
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
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return json({ error: "Use POST." }, 405);
  }
  let input;
  try {
    input = await req.json();
  } catch {
    return json({ error: "The request body was not valid JSON." }, 400);
  }
  const systemPrompt = typeof input.systemPrompt === "string" ? input.systemPrompt.trim() : "";
  if (!systemPrompt) {
    return json({ error: "Send a systemPrompt \u2014 the app owns every prompt." }, 400);
  }
  const messages = Array.isArray(input.messages) ? input.messages : [];
  if (messages.length === 0 || typeof messages[messages.length - 1]?.text !== "string") {
    return json({ error: "Send at least one message." }, 400);
  }
  const model = typeof input.model === "string" && input.model.trim() ? input.model.trim() : DEFAULT_MODEL;
  const fallbackModel = typeof input.fallbackModel === "string" && input.fallbackModel.trim() ? input.fallbackModel.trim() : DEFAULT_FALLBACK_MODEL;
  const useOpenRouter = model.startsWith("meta/");
  const secretName = useOpenRouter ? "OPENROUTER_API_KEY" : "GEMINI_API_KEY";
  const apiKey = Deno.env.get(secretName);
  if (!apiKey) {
    return json(
      { error: `${secretName} is not set on this function. Add it in Edge Functions \u2192 Secrets.` },
      500
    );
  }
  if (useOpenRouter) {
    const openRouterBody = buildOpenRouterBody(input, systemPrompt, model, messages);
    const result2 = await callOpenRouter(apiKey, model, openRouterBody);
    if (!result2.ok) return openRouterError(result2);
    return json({ text: result2.text });
  }
  const contents = [];
  if (input.context !== void 0) {
    contents.push({
      role: "user",
      parts: [
        {
          text: `Clinic data (use this to answer questions; counts, today's totals, and medicines/patients matching the question):
${JSON.stringify(input.context ?? {})}`
        }
      ]
    });
  }
  for (const m of messages) {
    contents.push({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.text }]
    });
  }
  if (input.file?.data && input.file?.mimeType) {
    const last = contents[contents.length - 1];
    if (last.role === "user") {
      last.parts.push({ inlineData: { mimeType: input.file.mimeType, data: input.file.data } });
    }
  }
  const geminiBody = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    generationConfig: input.generationConfig && typeof input.generationConfig === "object" && !Array.isArray(input.generationConfig) ? input.generationConfig : { temperature: 0.2, responseMimeType: "application/json" }
  };
  if (Array.isArray(input.tools)) {
    geminiBody.tools = input.tools;
  }
  let result = await callGemini(apiKey, model, geminiBody);
  if (!result.ok && shouldFallback(result.status)) {
    result = await callGemini(apiKey, fallbackModel, geminiBody);
  }
  if (!result.ok) return geminiError(result);
  return json({ text: result.text });
});
