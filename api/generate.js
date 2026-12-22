// Serverless backend for live guide generation.
//
// On claude.ai the page talks to the artifact runtime and needs no key. Off
// claude.ai there is no model access in the browser, so the page posts here
// instead and this function calls the Messages API with ANTHROPIC_API_KEY.
// That is the only thing a Vercel deploy buys over a plain static host, and
// without the key set this endpoint reports itself unavailable and the page
// falls back to the library.
//
// SECURITY NOTE, deliberately loud: this endpoint spends the API key of
// whoever deployed it, and a public URL means the public can spend it. The
// caps below bound a single call, not the number of calls. Before leaving
// this running anywhere that matters, put it behind auth, a rate limiter, or
// a spend cap on the key. For a demo, set a low monthly limit on the key.

const API = "https://api.anthropic.com/v1/messages";
const VERSION = "2026-10-21";

const MODELS = {
  quick: process.env.MODEL_QUICK || "claude-haiku-5-5",
  default: process.env.MODEL_DEFAULT || "claude-sonnet-5-5",
  complex: process.env.MODEL_COMPLEX || "claude-sonnet-5-5"
};

const MAX_PROMPT = 24000;   // characters accepted from the client
const MAX_TOKENS = 8000;    // output cap per call
const MAX_SEARCHES = 8;     // web searches per call
const MAX_HOPS = 4;         // pause_turn continuations before giving up

function send(res, code, body) {
  res.statusCode = code;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

/** Pull a JSON object out of model text, which may be fenced or prefaced. */
export function extractJSON(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [];
  if (fenced) candidates.push(fenced[1]);
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first !== -1 && last > first) candidates.push(text.slice(first, last + 1));
  candidates.push(text);
  for (const c of candidates) {
    try {
      const parsed = JSON.parse(c.trim());
      if (parsed && typeof parsed === "object") return parsed;
    } catch (e) { /* try the next candidate */ }
  }
  return null;
}

/** Concatenate the assistant's text blocks, ignoring tool traffic. */
export function textOf(content) {
  if (!Array.isArray(content)) return "";
  return content.filter((b) => b && b.type === "text").map((b) => b.text || "").join("\n");
}

export default async function handler(req, res) {
  const key = process.env.ANTHROPIC_API_KEY;

  if (req.method === "GET") {
    // Availability probe. Says whether a key is configured, never what it is.
    return send(res, 200, {
      ok: Boolean(key),
      backend: "anthropic-messages",
      reason: key ? null : "This deployment has no ANTHROPIC_API_KEY set, so live generation is off."
    });
  }

  if (req.method !== "POST") {
    res.setHeader("allow", "GET, POST");
    return send(res, 405, { ok: false, error: "Use POST." });
  }

  if (!key) {
    return send(res, 503, {
      ok: false,
      error: "This deployment has no ANTHROPIC_API_KEY set, so live generation is off."
    });
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (e) { body = null; }
  }
  if (!body && req.method === "POST") {
    // Some runtimes do not pre-parse. Read the stream.
    body = await new Promise((resolve) => {
      let buf = "";
      req.on("data", (c) => { buf += c; if (buf.length > MAX_PROMPT * 2) req.destroy(); });
      req.on("end", () => { try { resolve(JSON.parse(buf)); } catch (e) { resolve(null); } });
      req.on("error", () => resolve(null));
    });
  }

  const prompt = body && typeof body.prompt === "string" ? body.prompt : "";
  if (!prompt.trim()) return send(res, 400, { ok: false, error: "No prompt." });
  if (prompt.length > MAX_PROMPT) {
    return send(res, 413, { ok: false, error: `Prompt over ${MAX_PROMPT} characters.` });
  }

  const model = MODELS[body.modelTier] || MODELS.default;
  const tools = body.webSearch === false
    ? []
    : [{ type: "web_search_20250305", name: "web_search", max_uses: MAX_SEARCHES }];

  const messages = [{ role: "user", content: prompt }];

  try {
    let hops = 0;
    let searches = 0;

    for (;;) {
      const r = await fetch(API, {
        method: "POST",
        headers: {
          "x-api-key": key,
          "anthropic-version": VERSION,
          "content-type": "application/json"
        },
        body: JSON.stringify({
          model,
          max_tokens: MAX_TOKENS,
          tools,
          messages,
          system: "You answer only with a single JSON object and no prose around it."
        })
      });

      if (!r.ok) {
        const detail = await r.text().catch(() => "");
        // Never echo the key; the upstream body does not contain it, but keep
        // the surface small anyway.
        const safe = detail.slice(0, 400).replace(/sk-[A-Za-z0-9_-]+/g, "[redacted]");
        return send(res, r.status === 429 ? 429 : 502, {
          ok: false,
          error: `The model API returned ${r.status}.`,
          detail: safe
        });
      }

      const data = await r.json();
      searches += (data.usage && data.usage.server_tool_use && data.usage.server_tool_use.web_search_requests) || 0;

      if (data.stop_reason === "pause_turn" && hops < MAX_HOPS) {
        // A long search turn. Send the paused assistant message back unchanged.
        hops += 1;
        messages.push({ role: "assistant", content: data.content });
        continue;
      }

      const text = textOf(data.content);
      const parsed = extractJSON(text);
      if (!parsed) {
        return send(res, 502, {
          ok: false,
          error: "The model did not return usable JSON.",
          detail: text.slice(0, 400)
        });
      }

      return send(res, 200, {
        ok: true,
        data: parsed,
        meta: { model, searches, stop_reason: data.stop_reason }
      });
    }
  } catch (err) {
    return send(res, 500, { ok: false, error: String((err && err.message) || err).slice(0, 300) });
  }
}
