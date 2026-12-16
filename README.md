# InstaBox Agent Chatbox — Gemma 3 1B + Ollama

Lightweight Node.js chat UI that talks to Ollama on the same machine. No npm dependencies.

## Assumptions

This version assumes Gemma 3 1B is running through **Ollama** and available as `gemma3:1b` on `127.0.0.1:11434`. If your runtime is not Ollama, do not expose it; the adapter will need to be changed to match its API.

## Configure

Set these as environment variables in the machine or its secret/environment settings (recommended). `.env.example` is documentation only; Node does not automatically load it.

- `CHAT_USERNAME`: login username
- `CHAT_PASSWORD`: strong, unique password
- `OLLAMA_URL`: defaults to `http://127.0.0.1:11434`
- `OLLAMA_MODEL`: defaults to `gemma3:1b`
- `PORT`: defaults to `3000`

The server deliberately refuses to run the chat without both login values. HTTP Basic Auth is used, so the browser displays a login prompt. Publish the web app through InstaBox's HTTPS public-port feature so credentials are encrypted in transit. Never publish port 11434; keep Ollama local.

## Check the runtime first

```bash
ollama --version
ollama list
curl http://127.0.0.1:11434/api/tags
```

If `gemma3:1b` is already listed, don't download it again. If it is not installed and you have enough disk space, install it with `ollama pull gemma3:1b`.

## Run

Requires Node.js 20+:

```bash
npm start
```

Expose port 3000 using InstaBox's HTTPS public port publishing. Keep Ollama port 11434 private/local. If the machine is reachable by other users, use a unique strong password and do not share it.

## Security notes

- The browser talks only to this server; Ollama is called server-side.
- Every route, including health checks, requires login.
- Use HTTPS for any public URL. InstaBox public-port publishing is expected to provide HTTPS.
- Basic Auth is simple protection, not multi-user account management. Anyone with the credentials can access the chat.
- Chat history is held in browser memory and is not saved by this app.
- This UI talks directly to Ollama; it does not automatically use tools, agent workflows, or permissions from a separate agent framework.

cd /data/home/agent-chatbox
python3 - <<'PY'
from pathlib import Path

p = Path("public/index.html")
s = p.read_text()
old = '''statusEl.textContent = data.configured ? "Endpoint configured" : "Setup required";
      dot.style.background = data.configured ? "#28c7a8" : "#e8b44b";'''
new = '''const configured = data.ollamaReachable && data.modelAvailable;
      statusEl.textContent = configured ? "Model connected" : "Model unavailable";
      dot.style.background = configured ? "#28c7a8" : "#e8b44b";'''

if old not in s:
    print("Expected lines not found; file unchanged.")
else:
    p.write_text(s.replace(old, new, 1))
    print("Chat status indicator fixed.")
PY

