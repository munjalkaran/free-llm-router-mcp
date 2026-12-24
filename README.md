# Free LLM Router MCP

A small MCP server that sends subtasks to LLM providers using your own keys. Node 22+. No dependencies.

Not affiliated with or endorsed by any provider.

## Privacy and terms
- Your prompts and attached files go to third parties. They may be logged, reviewed or used for training.
- Never send secrets, personal data or confidential work.
- On failover, the same content can reach up to 3 providers.
- Gemini free tier: human reviewers may read your data. Google's terms require paid services for apps offered to users in the EEA, Switzerland or the UK.
- You must follow each provider's terms. Free limits and models can change.
- OpenRouter is limited to free models. For other providers, use a key without billing if you need $0.

## Setup (Docker / GHCR)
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
      "env": { "FREE_LLM_ROUTER_GROQ_KEY": "your-key" }
    }
  }
}
```

Or run directly from source with Node 22+:
```json
{
  "mcpServers": {
    "free-llm-router": {
      "command": "node",
      "args": ["/path/to/free-llm-router-mcp/bin/free-llm-router-mcp.mjs"],
      "env": { "FREE_LLM_ROUTER_GROQ_KEY": "your-key" }
    }
  }
}
```

Variables (prefix `FREE_LLM_ROUTER_`): `OPENROUTER_KEY`, `GROQ_KEY`, `GEMINI_KEY`, optional `*_MODEL`, `CUSTOM_URL`, `CUSTOM_KEY`, `CUSTOM_MODEL`, `ROOT`.

## File access
`context_files` is off by default. Set `FREE_LLM_ROUTER_ROOT` to one project folder. Dot-files and common key files are blocked. The blocklist cannot detect secrets inside ordinary files.

## Tools
`delegate_task`, `router_status`

## Support
If this saves you time, you can support the project via [GitHub Sponsors](https://github.com/sponsors/munjalkaran).

## Need Local Pre-Send Checks, Policy Rules & Audit Reports?
Check out **Router Pro v1.1.0** (commercial license, Solo \$29 / Team \$99 / Org \$249, one-time zip download with 12 months of `1.x` updates) — adds deterministic secret/PII pattern checks (a speed bump, not a complete guarantee), fail-closed folder rules (`public` / `internal` / `confidential`), rotating `0600` audit logs, a static HTML report, and optional advisory checker verification:
- **[Buy on Polar.sh (Primary)](https://buy.polar.sh/polar_cl_Um38XnkzTcvZomaqNyw00RxUGvvCwGZRaMIsl0433KO)**
- **[Buy on Gumroad (Backup)](https://krnmunjal.gumroad.com/l/router-pro)**

## License
MIT
