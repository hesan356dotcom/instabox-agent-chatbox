import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { timingSafeEqual, createHash } from "node:crypto";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const MAX_BODY = 64 * 1024;
const OLLAMA_URL = (process.env.OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/+$/, "");
const MODEL = process.env.OLLAMA_MODEL || "gemma3:1b";
const USERNAME = process.env.CHAT_USERNAME;
const PASSWORD = process.env.CHAT_PASSWORD;

function safeEqual(a, b) {
  const ah = createHash("sha256").update(a).digest();
  const bh = createHash("sha256").update(b).digest();
  return timingSafeEqual(ah, bh);
}
function authorized(req) {
  if (!USERNAME || !PASSWORD) return false;
  const header = req.headers.authorization || "";
  if (!header.startsWith("Basic ")) return false;
  let decoded;
  try { decoded = Buffer.from(header.slice(6), "base64").toString("utf8"); }
  catch { return false; }
  const i = decoded.indexOf(":");
  if (i < 0) return false;
  return safeEqual(decoded.slice(0, i), USERNAME) && safeEqual(decoded.slice(i + 1), PASSWORD);
}
function sendJson(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Frame-Options", "DENY");

  // Fail closed: never serve the chat publicly without configured credentials.
  if (!USERNAME || !PASSWORD) {
    sendJson(res, 503, { error: "Set CHAT_USERNAME and CHAT_PASSWORD before starting the public chatbox." });
    return;
  }
  if (!authorized(req)) {
    res.writeHead(401, {
      "WWW-Authenticate": 'Basic realm="InstaBox Agent Chat", charset="UTF-8"',
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store"
    });
    res.end("Login required.");
    return;
  }

  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
    try {
      const html = await readFile(path.join(__dirname, "public", "index.html"));
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
    } catch {
      res.writeHead(500);
      res.end("Could not load chat UI.");
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/health") {
    try {
      const r = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(5000) });
      const data = await r.json().catch(() => ({}));
      const models = Array.isArray(data.models) ? data.models.map(m => m.name) : [];
      sendJson(res, 200, { ok: true, model: MODEL, ollamaReachable: r.ok, modelAvailable: models.some(n => n === MODEL || n.startsWith(MODEL + "-")), models });
    } catch {
      sendJson(res, 200, { ok: true, model: MODEL, ollamaReachable: false, modelAvailable: false });
    }
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/chat") {
    let raw = "";
    let tooLarge = false;
    req.on("data", chunk => {
      raw += chunk;
      if (Buffer.byteLength(raw) > MAX_BODY && !tooLarge) {
        tooLarge = true;
        sendJson(res, 413, { error: "Message payload too large." });
        req.destroy();
      }
    });
    req.on("end", async () => {
      if (tooLarge) return;
      let body;
      try { body = JSON.parse(raw || "{}"); }
      catch { sendJson(res, 400, { error: "Invalid JSON." }); return; }

      const message = typeof body.message === "string" ? body.message.trim() : "";
      const history = Array.isArray(body.history) ? body.history.slice(-12) : [];
      if (!message) { sendJson(res, 400, { error: "Please enter a message." }); return; }
      if (message.length > 8000) { sendJson(res, 413, { error: "Message is too long (maximum 8000 characters)." }); return; }

      const messages = [];
      for (const item of history) {
        if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string") continue;
        messages.push({ role: item.role, content: item.content.slice(0, 8000) });
      }
      if (!messages.length || messages[messages.length - 1].role !== "user" || messages[messages.length - 1].content !== message) {
        messages.push({ role: "user", content: message });
      }

      try {
        const upstream = await fetch(`${OLLAMA_URL}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: MODEL, messages, stream: false }),
          signal: AbortSignal.timeout(180000)
        });
        const payload = await upstream.json().catch(() => ({}));
        if (!upstream.ok) {
          sendJson(res, 502, { error: `Ollama returned HTTP ${upstream.status}. Is the model installed and Ollama running?` });
          return;
        }
        const reply = payload?.message?.content;
        if (typeof reply !== "string") { sendJson(res, 502, { error: "Unexpected response from Ollama." }); return; }
        sendJson(res, 200, { reply });
      } catch (error) {
        sendJson(res, 502, { error: error.name === "TimeoutError" ? "The model took too long to reply." : "Could not reach local Ollama. Check that it is running on the same machine." });
      }
    });
    return;
  }

  sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, HOST, () => {
  console.log(`Agent Chatbox listening on http://${HOST}:${PORT}`);
  console.log(`Model: ${MODEL}; Ollama: ${OLLAMA_URL}`);
  console.log("HTTP Basic Auth is enabled; credentials are required.");
});
