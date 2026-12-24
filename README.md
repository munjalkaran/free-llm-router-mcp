# Free LLM Router MCP

Zero-dependency Node.js (`>=18`) Model Context Protocol (MCP) server that routes agent subtasks across free cloud LLM pools with automatic 3-tier complexity matching (`small` / `medium` / `heavy`) and rate-limit failover.

**Bring your own free keys — zero tracking, zero local GPU/RAM required.** Pollinations AI works **keyless out of the box** so agents can call the router immediately with zero setup.

## MCP Registry

- **Server Name:** `io.github.munjalkaran/free-llm-router-mcp`
- **Package:** `free-llm-router-mcp` (npm)
- **Transport:** `stdio`

## Supported Free Cloud Pools

| Provider | Env Var | Notes |
| --- | --- | --- |
| **Pollinations AI** | *(none required)* | Keyless, works immediately out of the box |
| **OpenRouter (`:free`)** | `OPENROUTER_API_KEY` | Strict `$0` Free-Only Guard active by default |
| **Google AI Studio** | `GEMINI_API_KEY` | Free tier Gemini Flash models |
| **Groq** | `GROQ_API_KEY` | Fast free LPU cloud |
| **NVIDIA NIM** | `NVIDIA_API_KEY` | Free cloud access (Nemotron, DeepSeek, etc.) |
| **Z.ai / Zhipu GLM Flash** | `ZHIPU_API_KEY` | Locked strictly to free `glm-4.5-flash` & `glm-4.7-flash` |
| **Sarvam AI** | `SARVAM_API_KEY` | Free Indian cloud tier |
| **Cohere Trial** | `COHERE_API_KEY` | 1,000 free calls/month |
| **Hugging Face Router** | `HF_TOKEN` | Free monthly serverless inference credits |
| **Custom OpenAI-Compatible** | `CUSTOM_OPENAI_BASE_URL` / `CUSTOM_OPENAI_API_KEY` / `CUSTOM_OPENAI_MODEL` | e.g. Cloudflare Workers AI |

Optional overflow keys (`MISTRAL_API_KEY`, `OPENAI_API_KEY`) are supported only when explicitly provided.

## Quick Start

Add to any MCP client (Claude Desktop, Cursor, VS Code, Antigravity, etc.):

```json
{
  "mcpServers": {
    "free-llm-router": {
      "command": "npx",
      "args": ["-y", "free-llm-router-mcp"]
    }
  }
}
```

Pass any free API keys via `env` in your MCP client config, or call the `configure_keys` tool to save them locally with `0600` permissions at `~/.config/free-llm-router/config.json` (override with `FREE_LLM_ROUTER_HOME`).

## Tools (5 compact tools)

- **`delegate_task`** — Classifies complexity (`small`, `medium`, `heavy`) and routes coding, reasoning, test generation, code review, research summary, or fast transform tasks with automatic `429`/`5xx` failover. Supports `context_files` (with `#Lstart-Lend` line ranges) and `save_output_to` + `extract_code_block`.
- **`batch_delegate`** — Runs up to 6 independent subtasks in parallel spread across active free cloud pools.
- **`router_status`** — Shows configured pools, active cooldowns, live `SMALL` / `MEDIUM` / `HEAVY` routing chains, and offloaded token counts.
- **`configure_keys`** — Stores API keys locally in mode `0600` and verifies discovered models.
- **`refresh_models`** — Forces a live refresh of available models from all configured pools.

## Security & Privacy

- Zero runtime dependencies (uses Node.js built-ins `fs`, `os`, `path`, and native `fetch`).
- Keys stay strictly on your local machine (`env` vars or `~/.config/free-llm-router/config.json` with mode `0600`).
- OpenRouter `$0` Free-Only Guard prevents accidental paid model calls unless `allow_paid_openrouter` is explicitly enabled.
- Z.ai / Zhipu provider is locked to free Flash models (`glm-4.5-flash`, `glm-4.7-flash`).

## License

MIT
