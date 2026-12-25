<p align="center">
  <img src="assets/banner.png" alt="Free LLM Router — Stop hitting AI limits. Send smaller tasks to free AI backups automatically." width="100%" />
</p>

# Free LLM Router

**Stop hitting your main AI usage limit halfway through the day.**

Most people burn their best AI quota on tiny, routine work — formatting text, writing quick summaries, drafting small helpers, or checking drafts. **Free LLM Router** is a lightweight, free add-on that connects to your AI assistant and quietly sends those smaller tasks to free AI backups using your own free API keys.

If one free provider hits its limit or goes down, it automatically tries the next one on your list — so your work keeps moving without waiting for a reset timer.

- **Stretch your main AI further:** Save your primary AI allowance for the hard work that really matters.
- **Automatic backup switching:** If one free AI option is busy or paused, it hands the task to another.
- **Zero hidden costs:** Bring your own free keys from OpenRouter (free models only), Groq, or Google AI Studio — or any custom compatible endpoint.
- **Simple & lightweight:** Nothing extra to install; runs cleanly with Docker or Node 22+.
- **Folder access is off by default:** It only reads files if you explicitly point it at one project folder, and it skips dot-files and common key files.

---

## Quick Start

### Option 1 — Run with Docker (Recommended)
Add this to your AI tool's MCP settings:
```json
{
  "mcpServers": {
    "free-llm-router": {
      "command": "docker",
      "args": [
        "run", "-i", "--rm",
        "-e", "FREE_LLM_ROUTER_GROQ_KEY",
        "ghcr.io/munjalkaran/free-llm-router-mcp:1.1.0"
      ],
      "env": { "FREE_LLM_ROUTER_GROQ_KEY": "your-free-key" }
    }
  }
}
```

### Option 2 — Run from Source (Node 22+)
```json
{
  "mcpServers": {
    "free-llm-router": {
      "command": "node",
      "args": ["/path/to/free-llm-router-mcp/bin/free-llm-router-mcp.mjs"],
      "env": { "FREE_LLM_ROUTER_GROQ_KEY": "your-free-key" }
    }
  }
}
```

### Settings You Can Add (All Optional)
Prefix each name with `FREE_LLM_ROUTER_`:
- `OPENROUTER_KEY` / `OPENROUTER_MODEL` — uses free models only
- `GROQ_KEY` / `GROQ_MODEL`
- `GEMINI_KEY` / `GEMINI_MODEL`
- `CUSTOM_URL` / `CUSTOM_KEY` / `CUSTOM_MODEL` — any compatible endpoint you want to add
- `ROOT` — one project folder the tool is allowed to read (leave empty to keep file reading turned off)

### Built-In Commands
- **`delegate_task`** — Sends a task to your chosen free AI provider (with automatic backup if it fails).
- **`router_status`** — Shows which providers are connected and ready to use.

---

## Want Privacy Checks, Folder Rules & Usage Reports?

One careless paste into an AI tool can expose a password, key, or private client file.

**Router Pro (v1.1.0)** builds on this free starter and adds a local safety check that runs **on your laptop** before anything is sent out:
- **Pre-send safety scan:** Blocks common passwords, API keys, private keys, and sensitive personal numbers before they leave your computer *(helpful safety net, not a 100% guarantee)*.
- **Folder & data rules:** Label folders as `public`, `internal`, or `confidential` and decide which AI providers are allowed to see each level.
- **Simple activity log & HTML report:** Keeps a private local record of what was sent where (without saving your actual prompts or files), plus a clean single-file summary report you can open in any browser.
- **Optional second-opinion check:** Have a second AI double-check the answer before returning it to you.

One-time purchase with 12 months of `1.x` updates — **Solo \$29** · **Team \$99** · **Organisation \$249**:
- **[Get Router Pro on Polar.sh (Primary)](https://buy.polar.sh/polar_cl_Um38XnkzTcvZomaqNyw00RxUGvvCwGZRaMIsl0433KO)**
- **[Get Router Pro on Gumroad (Backup)](https://krnmunjal.gumroad.com/l/router-pro)**

---

## Good to Know (Privacy & Terms)
- Your prompts and any attached files are sent to the third-party AI providers you configure, and those providers may log, review, or train on them under their own terms.
- Never send passwords, personal data, or confidential client work through free third-party services.
- If a backup kicks in, the same request may be sent to up to 3 providers you configured.
- Google Gemini's free tier allows human review and requires paid plans for apps offered to users in the EEA, Switzerland, or the UK.
- OpenRouter is restricted to free models; for other providers, use a key without billing enabled if you want to stay at \$0.
- The file blocklist cannot spot secrets written inside ordinary text files.
- Free limits and available models can change at any time. Not affiliated with or endorsed by any provider.

## Support This Project
If Free LLM Router saves you time or helps stretch your AI limits, you can support ongoing development on [GitHub Sponsors](https://github.com/sponsors/munjalkaran).

## License
MIT
