// Plug a local model into the sketch reader: any server that speaks the OpenAI chat API (Ollama, LM Studio,
// llama.cpp's llama-server, vLLM, LocalAI, ...). readSketch() talks to an Anthropic SDK client; localClient() returns
// an object with the one method it uses (client.beta.messages.stream(params).finalMessage()), translated to
// POST {baseURL}/chat/completions. Works in the browser and in Node 18+.
//
//   const client = localClient({ baseURL: "http://127.0.0.1:11434/v1", model: "qwen3-vl" });   // Ollama
//   const client = localClient({ baseURL: "http://127.0.0.1:1234/v1",  model: "..." });        // LM Studio
//
// The model has to see images (a vision model) and should be a strong one: the reply is a whole plan JSON, checked
// and sent back for fixes like Claude's. PDFs are not sent (local servers take images only): export a page as a picture.
export const LOCAL_PRESETS = [
  { label: "Ollama", baseURL: "http://127.0.0.1:11434/v1" },
  { label: "LM Studio", baseURL: "http://127.0.0.1:1234/v1" },
  { label: "llama.cpp server", baseURL: "http://127.0.0.1:8080/v1" },
];

export function localClient({ baseURL, model, apiKey = "", maxTokens = 32768, fetch: f = globalThis.fetch.bind(globalThis) }) {
  if (!baseURL) throw new Error("Set the local model's address (for Ollama: http://127.0.0.1:11434/v1).");
  if (!model) throw new Error("Set the local model's name (the one your server lists, for example qwen3-vl).");
  const url = baseURL.replace(/\/$/, "") + "/chat/completions";
  const stream = (params) => ({
    async finalMessage() {
      const body = {
        model,
        messages: toOpenAI(params.system, params.messages),
        max_tokens: Math.min(params.max_tokens || maxTokens, maxTokens),
        temperature: 0.2,
        stream: false,
      };
      let res;
      try {
        res = await f(url, { method: "POST", headers: { "content-type": "application/json", ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) }, body: JSON.stringify(body) });
      } catch (e) {
        throw new Error(`Could not reach the local model at ${baseURL}. Is the server running, and does it allow this page's address (CORS)? (${e.message})`);
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`The local model said no (${res.status}): ${data?.error?.message || data?.error || "no details"}`);
      const choice = data.choices?.[0] || {};
      const text = typeof choice.message?.content === "string" ? choice.message.content
        : (choice.message?.content || []).map((p) => p.text || "").join("");
      return {
        role: "assistant",
        content: [{ type: "text", text }],
        stop_reason: choice.finish_reason === "length" ? "max_tokens" : "end_turn",
        usage: { input_tokens: data.usage?.prompt_tokens || 0, output_tokens: data.usage?.completion_tokens || 0 },
      };
    },
  });
  return { label: `${model} (local)`, beta: { messages: { stream } }, messages: { stream } };
}

// Anthropic-style system + messages -> OpenAI chat messages (images as data URLs)
function toOpenAI(system, messages) {
  const out = [];
  const sys = Array.isArray(system) ? system.map((b) => b.text || "").join("\n") : system;
  if (sys) out.push({ role: "system", content: sys });
  for (const m of messages) {
    if (typeof m.content === "string") { out.push({ role: m.role, content: m.content }); continue; }
    const parts = [];
    for (const b of m.content) {
      if (b.type === "text") parts.push({ type: "text", text: b.text });
      else if (b.type === "image") parts.push({ type: "image_url", image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } });
      else if (b.type === "document") throw new Error("Local models take pictures only: save the PDF page as a PNG or JPEG and read that.");
    }
    // the assistant's own turn goes back as plain text
    out.push(m.role === "assistant" ? { role: "assistant", content: parts.map((p) => p.text || "").join("\n") } : { role: m.role, content: parts });
  }
  return out;
}
