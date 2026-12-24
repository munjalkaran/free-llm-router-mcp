#!/usr/bin/env node
/**
 * Free LLM Router MCP — Zero-dependency cloud LLM router (zero local GPU/RAM)
 *
 * Balances and fails over across $0 free cloud pools (bring your own keys, plus keyless Pollinations):
 *   1. OpenRouter ($0 `:free` tier — strict $0 Free-Only Guard)
 *   2. Google AI Studio ($0 Free Tier)
 *   3. Groq ($0 LPU Cloud)
 *   4. NVIDIA NIM ($0 Free Cloud)
 *   5. Z.ai / Zhipu GLM Flash ($0 Lifetime Free — locked to glm-4.5-flash & glm-4.7-flash)
 *   6. Sarvam AI ($0 Free Indian Cloud)
 *   7. Cohere ($0 Trial Key — 1,000 free calls/month)
 *   8. Hugging Face Router ($0 Free Credits — `router.huggingface.co/v1`)
 *   9. Pollinations AI ($0 Keyless — works out of the box)
 *  10. Custom OpenAI-compatible endpoint (e.g. Cloudflare Workers AI)
 *
 * Optional overflow (only if explicitly configured): Mistral AI, OpenAI API.
 * GitHub Models is retired (July 2026) and excluded from routing.
 *
 * Automatic 3-Tier Complexity Classifier (`small` | `medium` | `heavy`):
 *   - `small`  -> fast low-token cloud LLMs (1.2k cap)
 *   - `medium` -> specialist coding/test cloud LLMs (4k cap)
 *   - `heavy`  -> topmost frontier reasoning & SWE cloud LLMs (8k cap)
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SERVER_NAME = "free-llm-router-mcp";
const SERVER_VERSION = "1.0.0";
const GLOBAL_CONFIG_DIR =
  process.env.FREE_LLM_ROUTER_HOME ||
  path.join(
    process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"),
    "free-llm-router"
  );
const DATA_DIR = process.env.PLUGIN_DATA || GLOBAL_CONFIG_DIR;
const CONFIG_FILE = path.join(GLOBAL_CONFIG_DIR, "config.json");
const PLUGIN_DATA_CONFIG_FILE = path.join(DATA_DIR, "config.json");
const MODELS_CACHE_FILE = path.join(DATA_DIR, "models-cache.json");
const STATS_FILE = path.join(DATA_DIR, "usage-stats.json");
const HEALTH_FILE = path.join(DATA_DIR, "provider-health.json");
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const cooldownUntil = new Map();

function loadPersistedHealth() {
  const saved = readJsonSafe(HEALTH_FILE, {});
  const now = Date.now();
  for (const [k, exp] of Object.entries(saved)) {
    if (typeof exp === "number" && exp > now) {
      cooldownUntil.set(k, exp);
    }
  }
}

function savePersistedHealth() {
  const now = Date.now();
  const active = {};
  for (const [k, exp] of cooldownUntil.entries()) {
    if (exp > now) active[k] = exp;
  }
  writeJsonSafe(HEALTH_FILE, active);
}

loadPersistedHealth();

function ensureDir(dirPath) {
  try {
    fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  } catch {
    // ignore
  }
}

function readJsonSafe(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, "utf8"));
    }
  } catch {
    // ignore
  }
  return fallback;
}

function writeJsonSafe(filePath, data, secure = false) {
  ensureDir(path.dirname(filePath));
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2) + "\n", {
    encoding: "utf8",
    mode: secure ? 0o600 : 0o644,
  });
  fs.renameSync(tmpPath, filePath);
}

function loadConfig() {
  const pluginCfg = readJsonSafe(PLUGIN_DATA_CONFIG_FILE, {});
  const globalCfg = readJsonSafe(CONFIG_FILE, {});
  const merged = { ...pluginCfg, ...globalCfg };

  return {
    gemini_api_key: process.env.GEMINI_API_KEY || merged.gemini_api_key || "",
    openrouter_api_key:
      process.env.OPENROUTER_API_KEY || merged.openrouter_api_key || "",
    github_token:
      process.env.GITHUB_MODELS_TOKEN ||
      process.env.GITHUB_TOKEN ||
      merged.github_token ||
      "",
    mistral_api_key:
      process.env.MISTRAL_API_KEY || merged.mistral_api_key || "",
    cohere_api_key: process.env.COHERE_API_KEY || merged.cohere_api_key || "",
    hf_token: process.env.HF_TOKEN || merged.hf_token || "",
    groq_api_key: process.env.GROQ_API_KEY || merged.groq_api_key || "",
    nvidia_api_key: process.env.NVIDIA_API_KEY || merged.nvidia_api_key || "",
    sarvam_api_key: process.env.SARVAM_API_KEY || merged.sarvam_api_key || "",
    zhipu_api_key: process.env.ZHIPU_API_KEY || merged.zhipu_api_key || "",
    openai_api_key: process.env.OPENAI_API_KEY || merged.openai_api_key || "",
    custom_base_url:
      process.env.CUSTOM_OPENAI_BASE_URL || merged.custom_base_url || "",
    custom_api_key:
      process.env.CUSTOM_OPENAI_API_KEY || merged.custom_api_key || "custom",
    custom_model:
      process.env.CUSTOM_OPENAI_MODEL || merged.custom_model || "",
    allow_paid_openrouter: Boolean(merged.allow_paid_openrouter ?? false),
  };
}

function maskKey(key) {
  if (!key) return "(not set)";
  if (key.length <= 8) return "****";
  return `${key.slice(0, 4)}...${key.slice(-4)}`;
}

const PROVIDERS = {
  openrouter: {
    label: "OpenRouter ($0 :free Cloud)",
    getBaseUrl: () => "https://openrouter.ai/api/v1",
    getModelsUrl: () => "https://openrouter.ai/api/v1/models",
    getKey: (cfg) => cfg.openrouter_api_key,
    isConfigured: (cfg) => Boolean(cfg.openrouter_api_key),
    isFreeTier: true,
    tierBonus: 68,
    defaultModels: [
      "particle-ai/particle-1:free",
      "poolside/laguna-s-2.1:free",
      "cohere/north-mini-code:free",
      "qwen/qwen3.8-27b:free",
      "nvidia/nemotron-3-ultra-550b-a55b:free",
      "nvidia/nemotron-3.5-lightning:free",
      "openrouter/free",
    ],
  },
  gemini: {
    label: "Google AI Studio ($0 Free Cloud)",
    getBaseUrl: () => "https://generativelanguage.googleapis.com/v1beta/openai",
    getModelsUrl: () =>
      "https://generativelanguage.googleapis.com/v1beta/openai/models",
    getKey: (cfg) => cfg.gemini_api_key,
    isConfigured: (cfg) => Boolean(cfg.gemini_api_key),
    isFreeTier: true,
    tierBonus: 67,
    defaultModels: [
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
      "gemini-flash-lite-latest",
      "gemini-4-hydrogen",
    ],
  },
  nvidia: {
    label: "NVIDIA NIM ($0 Free Cloud — DeepSeek/Qwen/Llama)",
    getBaseUrl: () => "https://integrate.api.nvidia.com/v1",
    getModelsUrl: () => "https://integrate.api.nvidia.com/v1/models",
    getKey: (cfg) => cfg.nvidia_api_key,
    isConfigured: (cfg) => Boolean(cfg.nvidia_api_key),
    isFreeTier: true,
    tierBonus: 68,
    defaultModels: [
      "nvidia/nemotron-3.5-lightning-30b-a3b",
      "poolside/laguna-xs-2.1",
      "nvidia/nemotron-3-ultra-550b-a55b",
      "mistralai/mistral-large-4-1t-a52b",
    ],
  },
  sarvam: {
    label: "Sarvam AI ($0 Free Indian Cloud — Sarvam/GLM/DeepSeek)",
    getBaseUrl: () => "https://api.sarvam.ai/v2",
    getModelsUrl: () => "",
    getKey: (cfg) => cfg.sarvam_api_key,
    isConfigured: (cfg) => Boolean(cfg.sarvam_api_key),
    isFreeTier: true,
    tierBonus: 67,
    defaultModels: [
      "glm5.3-flash",
      "sarvam-105b",
      "glm5.3",
      "deepseekv4.1-flash-1017",
    ],
  },
  github: {
    label: "GitHub Models (RETIRED July 2026)",
    getBaseUrl: () => "https://models.github.ai/inference",
    getModelsUrl: () => "https://models.github.ai/catalog/models",
    getKey: (cfg) => cfg.github_token,
    isConfigured: () => false,
    isRetired: true,
    isFreeTier: true,
    tierBonus: 0,
    defaultModels: [],
  },
  mistral: {
    label: "Mistral AI (Needs Paid API Plan if 402)",
    getBaseUrl: () => "https://api.mistral.ai/v1",
    getModelsUrl: () => "https://api.mistral.ai/v1/models",
    getKey: (cfg) => cfg.mistral_api_key,
    isConfigured: (cfg) => Boolean(cfg.mistral_api_key),
    isFreeTier: true,
    tierBonus: 20,
    defaultModels: [
      "mistral-small-latest",
      "codestral-latest",
      "mistral-large-latest",
    ],
  },
  cohere: {
    label: "Cohere ($0 Trial Cloud — 1k calls/mo)",
    getBaseUrl: () => "https://api.cohere.ai/compatibility/v1",
    getModelsUrl: () => "https://api.cohere.ai/compatibility/v1/models",
    getKey: (cfg) => cfg.cohere_api_key,
    isConfigured: (cfg) => Boolean(cfg.cohere_api_key),
    isFreeTier: true,
    tierBonus: 63,
    defaultModels: [
      "command-r7b-12-2024",
      "command-a-03-2025",
      "command-r-plus-08-2024",
    ],
  },
  huggingface: {
    label: "Hugging Face Router ($0 Free Credits)",
    getBaseUrl: () => "https://router.huggingface.co/v1",
    getModelsUrl: () => "",
    getKey: (cfg) => cfg.hf_token,
    isConfigured: (cfg) => Boolean(cfg.hf_token),
    isFreeTier: true,
    tierBonus: 62,
    defaultModels: [
      "meta-llama/Llama-3.1-8B-Instruct:fastest",
      "Qwen/Qwen2.5-Coder-32B-Instruct:fastest",
      "deepseek-ai/DeepSeek-R1:fastest",
    ],
  },
  groq: {
    label: "Groq ($0 LPU Cloud — Optional)",
    getBaseUrl: () => "https://api.groq.com/openai/v1",
    getModelsUrl: () => "https://api.groq.com/openai/v1/models",
    getKey: (cfg) => cfg.groq_api_key,
    isConfigured: (cfg) => Boolean(cfg.groq_api_key),
    isFreeTier: true,
    tierBonus: 67,
    defaultModels: [
      "llama-3.1-8b-instant",
      "qwen/qwen3-32b",
      "llama-3.3-70b-versatile",
      "deepseek-r1-distill-llama-70b",
    ],
  },
  zhipu: {
    label: "Z.ai / Zhipu GLM Flash ($0 Lifetime Free)",
    getBaseUrl: () => "https://api.z.ai/api/paas/v4",
    getModelsUrl: () => "",
    getKey: (cfg) => cfg.zhipu_api_key,
    isConfigured: (cfg) => Boolean(cfg.zhipu_api_key),
    isFreeTier: true,
    tierBonus: 67,
    // Strictly locked to $0 free Flash models (never paid GLM-5.4 / 5.3-Flash).
    defaultModels: ["glm-4.5-flash", "glm-4.7-flash"],
  },
  pollinations: {
    label: "Pollinations AI ($0 Keyless Lifetime Free)",
    getBaseUrl: () => "https://text.pollinations.ai/openai",
    getModelsUrl: () => "https://text.pollinations.ai/models",
    getKey: () => "pollinations",
    isConfigured: () => true,
    isFreeTier: true,
    tierBonus: 65,
    defaultModels: ["openai-fast"],
  },
  custom: {
    label: "Custom Cloud Endpoint",
    getBaseUrl: (cfg) => cfg.custom_base_url.replace(/\/+$/, ""),
    getModelsUrl: (cfg) => `${cfg.custom_base_url.replace(/\/+$/, "")}/models`,
    getKey: (cfg) => cfg.custom_api_key || "custom",
    isConfigured: (cfg) => Boolean(cfg.custom_base_url),
    isFreeTier: true,
    tierBonus: 60,
    defaultModels: [],
  },
  openai: {
    label: "OpenAI / ChatGPT API (Smart Overflow & Escalation)",
    getBaseUrl: () => "https://api.openai.com/v1",
    getModelsUrl: () => "https://api.openai.com/v1/models",
    getKey: (cfg) => cfg.openai_api_key,
    isConfigured: (cfg) => Boolean(cfg.openai_api_key),
    isFreeTier: false,
    tierBonus: 0,
    defaultModels: [
      "gpt-4.1-nano",
      "gpt-4o-mini",
      "gpt-4.1-mini",
      "o4-mini",
      "gpt-4.1",
    ],
  },
};

const TASK_SYSTEM_PROMPTS = {
  coding:
    "You are a senior staff software engineer. Produce clean, production-ready, idiomatic code with minimal prose. Follow all types, imports, and edge cases strictly.",
  test_generation:
    "You are a software test engineer. Write thorough, deterministic unit and integration tests covering happy paths, boundary conditions, and error handling.",
  reasoning:
    "You are a principal systems architect and debugger. Analyze root causes, trade-offs, invariants, and failure modes rigorously, then present a concise, actionable conclusion.",
  code_review:
    "You are an expert code reviewer and security auditor. Identify concrete bugs, race conditions, security flaws, and regressions with exact locations and fixes.",
  research_summary:
    "You are a technical research analyst. Synthesize the provided content into a dense, accurate, well-structured summary preserving exact identifiers and file references.",
  fast_transform:
    "Complete the requested text/code transformation accurately and concisely. Output only the requested result without unnecessary preamble.",
};

const COMPLEXITY_PROFILES = {
  small: {
    defaultMaxTokens: 1200,
    temperature: 0.1,
    systemSuffix: " Keep your response brief, direct, and token-efficient.",
    patterns: [
      {
        re: /nemotron.*lightning|gemini-3\.5-flash-lite|gemini-3\.1-flash-lite|flash-lite-latest|command-r7b|llama-3\.1-8b|gemma|glm-?5\.3-flash/i,
        score: 108,
      },
      { re: /gpt-(5|4\.1)-nano|gpt-4o-mini|north-mini|mistral-small/i, score: 100 },
      { re: /qwen|sarvam-105b/i, score: 86 },
      {
        re: /235b|550b|ultra|deepseek-r1|deepseekv4|\bo[134]\b|mistral-large|command-a|^gpt-4\.1$/i,
        score: 22,
      },
      { re: /^gemini-2\.5-|^gemini-4-(neon|carbon)$|^gemini-pro-latest$/i, score: 5 },
      { re: /^openrouter\/free$/i, score: 68 },
    ],
  },
  medium: {
    defaultMaxTokens: 4096,
    temperature: 0.15,
    systemSuffix: "",
    patterns: [
      {
        re: /particle-1|gemini-3\.5-flash-lite|gemini-3\.1-flash-lite|north-mini-code|qwen3\.8-27b|qwen.*coder|llama-3\.3-70b|command-a/i,
        score: 106,
      },
      {
        re: /gemini-4-hydrogen|nemotron-3\.5-super|laguna|sarvam-105b|glm5\.3$|codestral/i,
        score: 100,
      },
      { re: /^gpt-(5|4\.1)-mini$|^gpt-4o-mini$/i, score: 96 },
      { re: /nemotron|gemma-4-31b|gemma-4-26b/i, score: 90 },
      { re: /^gemini-2\.5-|^gemini-4-(neon|carbon)$|^gemini-pro-latest$/i, score: 5 },
      { re: /^openrouter\/free$/i, score: 70 },
    ],
  },
  heavy: {
    defaultMaxTokens: 8192,
    temperature: 0.2,
    systemSuffix:
      " Think carefully through edge cases, concurrency, failure modes, and full architectural consistency.",
    patterns: [
      {
        re: /particle-1|laguna-s-2|nemotron-3-ultra|deepseek-r1|deepseekv4|gemini-4-hydrogen|sarvam-105b|glm5\.3$|command-a/i,
        score: 108,
      },
      {
        re: /qwen3\.8-27b|qwen.*coder|north.*code|llama-3\.3-70b|nemotron-3\.5-super/i,
        score: 99,
      },
      { re: /^o4-mini$|^o3-mini$|^gpt-4\.1$|^gpt-5-mini$/i, score: 97 },
      { re: /gemini-3\.5-flash-lite|gemma-4-31b/i, score: 88 },
      { re: /^gemini-2\.5-|^gemini-4-(neon|carbon)$|^gemini-pro-latest$/i, score: 5 },
      { re: /8b-instant|nano|r7b/i, score: 28 },
      { re: /^openrouter\/free$/i, score: 68 },
    ],
  },
};

function classifyComplexity(args, fullPromptLength) {
  const explicit = String(args.complexity || "auto").toLowerCase();
  if (explicit === "small" || explicit === "medium" || explicit === "heavy") {
    return explicit;
  }

  const promptText = String(args.prompt || "");
  const taskType = args.task_type || "coding";
  const fileCount = Array.isArray(args.context_files)
    ? args.context_files.length
    : 0;

  const heavySignals =
    /\b(architect|architecture|system design|race condition|deadlock|concurrency|distributed|multi-file|end-to-end|security audit|vulnerability|migration|complex|deep dive|root cause|refactor entire|state machine|compiler|protocol)\b/i;
  const smallSignals =
    /\b(format|reformat|docstring|comment|typo|rename|commit message|one-liner|json to yaml|yaml to json|regex|convert snippet|short summary|tldr|quick)\b/i;

  if (
    fullPromptLength > 14_000 ||
    fileCount >= 3 ||
    heavySignals.test(promptText) ||
    ((taskType === "reasoning" || taskType === "code_review") &&
      fullPromptLength > 3_500)
  ) {
    return "heavy";
  }

  if (
    taskType === "fast_transform" ||
    (fileCount === 0 &&
      fullPromptLength < 1_600 &&
      (smallSignals.test(promptText) || fullPromptLength < 600) &&
      taskType !== "reasoning" &&
      taskType !== "test_generation")
  ) {
    return "small";
  }

  return "medium";
}

function isExcludedNonChatModel(modelId) {
  return /whisper|tts|playai|guard|embed|moderation|rerank|vision-preview-decommissioned|orpheus|dall-e|gpt-image|sora|realtime|transcribe|audio|search-preview|babbage|davinci|computer-use|codex-mini|imagen|veo|aqa|learnlm|ocr|pixtral-12b-2409|-image(?:-|$)|-live(?:-|$)|-translate(?:-|$)|nano-banana|robotics|lyria|voxtral|content-safety|nvclip|video-detector|gliner|pplx-decider|ising-calibration|starcoder2|^google\/gemma-3-|^z-ai\/glm-5\.3-flash$/i.test(
    modelId
  );
}

function isFreeOpenRouterModel(modelObj) {
  const id = String(modelObj?.id || "");
  if (id === "openrouter/free" || id.endsWith(":free")) return true;
  const pPrompt = modelObj?.pricing?.prompt;
  const pComp = modelObj?.pricing?.completion;
  if (pPrompt !== undefined && pComp !== undefined) {
    return Number(pPrompt) === 0 && Number(pComp) === 0;
  }
  return false;
}

async function fetchProviderModels(providerId, cfg) {
  const p = PROVIDERS[providerId];
  if (!p || !p.isConfigured(cfg)) return [];

  if (providerId === "custom" && cfg.custom_model) {
    return [cfg.custom_model];
  }

  const modelsUrl = p.getModelsUrl(cfg);
  if (!modelsUrl) return p.defaultModels;

  const apiKey = p.getKey(cfg);
  const headers = { Accept: "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  try {
    const res = await fetch(modelsUrl, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return p.defaultModels;
    const body = await res.json();
    const rawList = Array.isArray(body)
      ? body
      : Array.isArray(body?.data)
        ? body.data
        : Array.isArray(body?.models)
          ? body.models
          : [];

    let ids = [];
    if (providerId === "openrouter") {
      ids = rawList
        .filter((m) => cfg.allow_paid_openrouter || isFreeOpenRouterModel(m))
        .map((m) => String(m.id))
        .filter((id) => id && !isExcludedNonChatModel(id));
      if (!ids.includes("openrouter/free")) ids.push("openrouter/free");
    } else if (providerId === "gemini") {
      ids = rawList
        .map((m) => String(m?.id || m?.name || "").replace(/^models\//, ""))
        .filter(
          (id) =>
            /^gemini-/i.test(id) &&
            !/^gemini-2\.5-|^gemini-4-(neon|carbon)$|^gemini-pro-latest$/i.test(id) &&
            !isExcludedNonChatModel(id)
        );
    } else {
      ids = rawList
        .map((m) => String(m?.id || m?.name || ""))
        .filter((id) => id && !isExcludedNonChatModel(id));
    }

    return ids.length > 0 ? ids : p.defaultModels;
  } catch {
    return p.defaultModels;
  }
}

async function getDiscoveredModels(cfg, forceRefresh = false) {
  const cached = readJsonSafe(MODELS_CACHE_FILE, null);
  const now = Date.now();

  if (
    !forceRefresh &&
    cached &&
    cached.updatedAt &&
    now - cached.updatedAt < CACHE_TTL_MS &&
    cached.providers
  ) {
    const missingConfigured = Object.keys(PROVIDERS).some(
      (pid) =>
        PROVIDERS[pid].isConfigured(cfg) &&
        (!Array.isArray(cached.providers[pid]) ||
          cached.providers[pid].length === 0)
    );
    if (!missingConfigured) {
      return cached.providers;
    }
  }

  const providers = {};
  await Promise.all(
    Object.keys(PROVIDERS).map(async (pid) => {
      if (PROVIDERS[pid].isConfigured(cfg)) {
        providers[pid] = await fetchProviderModels(pid, cfg);
      } else {
        providers[pid] = [];
      }
    })
  );

  writeJsonSafe(MODELS_CACHE_FILE, { updatedAt: now, providers });
  return providers;
}

function isOnCooldown(provider, model) {
  const now = Date.now();
  if ((cooldownUntil.get(`${provider}:*`) || 0) > now) return true;
  if ((cooldownUntil.get(`${provider}:${model}`) || 0) > now) return true;
  return false;
}

function setCooldown(provider, model, durationMs, providerWide = false) {
  const key = providerWide ? `${provider}:*` : `${provider}:${model}`;
  cooldownUntil.set(key, Date.now() + durationMs);
  savePersistedHealth();
}

function scoreModel(providerId, modelId, taskType, complexity) {
  const compProfile =
    COMPLEXITY_PROFILES[complexity] || COMPLEXITY_PROFILES.medium;
  const tierBonus = PROVIDERS[providerId]?.tierBonus ?? 0;

  let score = 50;
  for (const rule of compProfile.patterns) {
    if (rule.re.test(modelId)) {
      score = Math.max(score, rule.score);
    }
  }

  if (
    (taskType === "coding" || taskType === "test_generation") &&
    /codestral|coder|laguna|north.*code/i.test(modelId)
  ) {
    score += 9;
  }
  if (
    (taskType === "reasoning" || taskType === "code_review") &&
    /deepseek-r1|nemotron-3-ultra|\bo[34]/i.test(modelId) &&
    complexity !== "small"
  ) {
    score += 9;
  }

  return score + tierBonus;
}

async function buildCandidateChain(cfg, options = {}) {
  const {
    task_type = "coding",
    complexity = "medium",
    preferred_provider = "auto",
    preferred_model = "",
  } = options;

  const catalog = await getDiscoveredModels(cfg, false);
  const configuredProviders = Object.keys(PROVIDERS).filter((pid) =>
    PROVIDERS[pid].isConfigured(cfg)
  );

  if (configuredProviders.length === 0) {
    throw new Error(
      "No cloud LLM API keys configured yet. Call `configure_keys` or pass environment variables (OPENROUTER_API_KEY, GEMINI_API_KEY, GROQ_API_KEY, NVIDIA_API_KEY, ZHIPU_API_KEY, SARVAM_API_KEY, COHERE_API_KEY, or HF_TOKEN). Pollinations AI requires no key."
    );
  }

  const candidates = [];

  if (preferred_model) {
    const targetProviders =
      preferred_provider !== "auto"
        ? [preferred_provider]
        : configuredProviders;
    for (const pid of targetProviders) {
      if (!PROVIDERS[pid]?.isConfigured(cfg)) continue;
      if (
        pid === "openrouter" &&
        !cfg.allow_paid_openrouter &&
        preferred_model !== "openrouter/free" &&
        !preferred_model.endsWith(":free") &&
        !(catalog.openrouter || []).includes(preferred_model)
      ) {
        throw new Error(
          `Blocked paid OpenRouter model "${preferred_model}" (Free-Only Guard is active). Use a ":free" model ID or "openrouter/free".`
        );
      }
      candidates.push({ provider: pid, model: preferred_model, score: 999 });
    }
  }

  const poolProviders =
    preferred_provider !== "auto" &&
      PROVIDERS[preferred_provider]?.isConfigured(cfg)
      ? [
        preferred_provider,
        ...configuredProviders.filter((p) => p !== preferred_provider),
      ]
      : configuredProviders;

  const scored = [];
  for (const pid of poolProviders) {
    const models =
      catalog[pid] && catalog[pid].length > 0
        ? catalog[pid]
        : PROVIDERS[pid].defaultModels;

    const rankedForProvider = models
      .map((m) => ({
        provider: pid,
        model: m,
        score:
          scoreModel(pid, m, task_type, complexity) +
          (preferred_provider === pid ? 120 : 0),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    scored.push(...rankedForProvider);
  }

  if (
    PROVIDERS.openrouter.isConfigured(cfg) &&
    preferred_provider !== "openai"
  ) {
    scored.push({
      provider: "openrouter",
      model: "openrouter/free",
      score: 122,
    });
  }

  scored.sort((a, b) => b.score - a.score);

  const seen = new Set();
  const ready = [];
  const cooling = [];
  for (const item of [...candidates, ...scored]) {
    const key = `${item.provider}:${item.model}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (isOnCooldown(item.provider, item.model)) {
      cooling.push(item);
    } else {
      ready.push(item);
    }
  }

  return [...ready, ...cooling];
}

function loadContextFiles(contextFiles = []) {
  if (!Array.isArray(contextFiles) || contextFiles.length === 0) return "";
  const sections = [];
  let totalBytes = 0;
  const MAX_TOTAL_BYTES = 180_000;

  for (const rawSpec of contextFiles) {
    if (typeof rawSpec !== "string" || !rawSpec.trim()) continue;
    const match = rawSpec.match(/^(.*?)(?:#L(\d+)(?:-L?(\d+))?)?$/);
    const filePath = match ? match[1] : rawSpec;
    const startLine = match?.[2] ? Math.max(1, parseInt(match[2], 10)) : null;
    const endLine = match?.[3] ? parseInt(match[3], 10) : startLine;

    try {
      const resolved = path.resolve(
        filePath.replace(/^~(?=$|\/|\\)/, os.homedir())
      );
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        sections.push(`--- FILE: ${rawSpec} [NOT FOUND] ---`);
        continue;
      }
      let content = fs.readFileSync(resolved, "utf8");
      if (startLine !== null) {
        const lines = content.split(/\r?\n/);
        const sliceEnd = endLine && endLine >= startLine ? endLine : lines.length;
        content = lines.slice(startLine - 1, sliceEnd).join("\n");
      }
      if (totalBytes + content.length > MAX_TOTAL_BYTES) {
        const remaining = Math.max(0, MAX_TOTAL_BYTES - totalBytes);
        content =
          content.slice(0, remaining) + "\n... [truncated for context budget]";
      }
      totalBytes += content.length;
      sections.push(`--- FILE: ${rawSpec} ---\n${content}`);
      if (totalBytes >= MAX_TOTAL_BYTES) break;
    } catch (err) {
      sections.push(`--- FILE: ${rawSpec} [READ ERROR: ${err.message}] ---`);
    }
  }

  return sections.length > 0
    ? `\n\n### Attached Local Context Files\n${sections.join("\n\n")}`
    : "";
}

function stripReasoningBlocks(text, includeReasoning = false) {
  if (includeReasoning || typeof text !== "string") return text || "";
  return text.replace(/<think>[\s\S]*?<\/think>\s*/gi, "").trim();
}

function recordUsageStats({
  provider,
  model,
  taskType,
  complexity,
  promptTokens,
  completionTokens,
  failovers,
}) {
  const stats = readJsonSafe(STATS_FILE, {
    totalRequests: 0,
    totalPromptTokens: 0,
    totalCompletionTokens: 0,
    totalFailovers: 0,
    byProvider: {},
    byTaskType: {},
    byComplexity: {},
    lastUsedAt: null,
  });

  stats.totalRequests += 1;
  stats.totalPromptTokens += promptTokens;
  stats.totalCompletionTokens += completionTokens;
  stats.totalFailovers += failovers;
  stats.lastUsedAt = new Date().toISOString();

  stats.byProvider[provider] = stats.byProvider[provider] || {
    requests: 0,
    tokens: 0,
    lastModel: model,
  };
  stats.byProvider[provider].requests += 1;
  stats.byProvider[provider].tokens += promptTokens + completionTokens;
  stats.byProvider[provider].lastModel = model;

  stats.byTaskType[taskType] = (stats.byTaskType[taskType] || 0) + 1;
  stats.byComplexity = stats.byComplexity || {};
  stats.byComplexity[complexity] = (stats.byComplexity[complexity] || 0) + 1;

  writeJsonSafe(STATS_FILE, stats);
}

async function callOpenAICompatible(cfg, candidate, payload) {
  const { provider, model } = candidate;
  const p = PROVIDERS[provider];
  const baseUrl = p.getBaseUrl(cfg);
  const apiKey = p.getKey(cfg);

  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (provider === "openrouter") {
    headers["HTTP-Referer"] =
      "https://github.com/munjalkaran/free-llm-router-mcp";
    headers["X-Title"] = "Free LLM Router MCP";
  }

  const reqBody = {
    model,
    messages: payload.messages,
  };

  const isThinkingGemini =
    provider === "gemini" && /gemini-4-|gemini-3\.[678]-flash/i.test(model);
  const effectiveMaxTokens = isThinkingGemini
    ? Math.max(payload.max_tokens || 1200, 1024)
    : payload.max_tokens;

  const isReasoningOSeries =
    (provider === "openai" || provider === "github") &&
    /(^|\/)(o\d|gpt-[56])/i.test(model);

  if (provider === "openai" || isReasoningOSeries) {
    reqBody.max_completion_tokens = effectiveMaxTokens;
    if (!isReasoningOSeries) {
      reqBody.temperature = payload.temperature;
    }
  } else {
    reqBody.temperature = payload.temperature;
    reqBody.max_tokens = effectiveMaxTokens;
  }

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify(reqBody),
    signal: AbortSignal.timeout(payload.timeoutMs || 25_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    const retryAfterSec = parseInt(res.headers.get("retry-after") || "0", 10);
    const err = new Error(
      `[${provider}/${model}] HTTP ${res.status}: ${errText.slice(0, 240)}`
    );
    err.status = res.status;
    err.retryAfterMs = retryAfterSec > 0 ? retryAfterSec * 1000 : 0;
    throw err;
  }

  const rawText = await res.text();
  let data;
  try {
    data = JSON.parse(rawText);
  } catch {
    const err = new Error(
      `[${provider}/${model}] Non-JSON response: ${rawText.slice(0, 120)}`
    );
    err.status = 502;
    throw err;
  }

  const choice = data?.choices?.[0];
  const rawContent = choice?.message?.content || "";
  if (!String(rawContent).trim() && choice?.message?.reasoning) {
    return {
      content: String(choice.message.reasoning),
      actualModel: data?.model || model,
      usage: data?.usage || {},
    };
  }
  if (!String(rawContent).trim()) {
    const err = new Error(
      `[${provider}/${model}] Empty completion (finish_reason=${choice?.finish_reason || "unknown"})`
    );
    err.status = 502;
    throw err;
  }
  return {
    content: String(rawContent),
    actualModel: data?.model || model,
    usage: data?.usage || {},
  };
}

async function executeDelegatedTask(args) {
  const cfg = loadConfig();
  const taskType = TASK_SYSTEM_PROMPTS[args.task_type]
    ? args.task_type
    : "coding";

  const contextAppendix = loadContextFiles(args.context_files);
  const fullUserPrompt = `${args.prompt}${contextAppendix}`;
  const complexity = classifyComplexity(args, fullUserPrompt.length);
  const compProfile = COMPLEXITY_PROFILES[complexity];

  const baseSystem = args.system_prompt || TASK_SYSTEM_PROMPTS[taskType];
  const systemPrompt = `${baseSystem}${compProfile.systemSuffix}`;
  const temperature =
    typeof args.temperature === "number"
      ? args.temperature
      : compProfile.temperature;
  const maxTokens =
    typeof args.max_tokens === "number"
      ? Math.min(Math.max(128, args.max_tokens), 16384)
      : compProfile.defaultMaxTokens;

  const candidates = await buildCandidateChain(cfg, {
    task_type: taskType,
    complexity,
    preferred_provider: args.preferred_provider || "auto",
    preferred_model: args.preferred_model || "",
  });

  const maxAttempts = Math.min(candidates.length, 7);
  const errors = [];

  for (let i = 0; i < maxAttempts; i++) {
    const candidate = candidates[i];
    try {
      const result = await callOpenAICompatible(cfg, candidate, {
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: fullUserPrompt },
        ],
        temperature,
        max_tokens: maxTokens,
        timeoutMs: complexity === "heavy" ? 45_000 : 25_000,
      });

      const cleaned = stripReasoningBlocks(
        result.content,
        Boolean(args.include_reasoning)
      );

      const promptTokens =
        result.usage.prompt_tokens || Math.ceil(fullUserPrompt.length / 4);
      const completionTokens =
        result.usage.completion_tokens || Math.ceil(cleaned.length / 4);

      recordUsageStats({
        provider: candidate.provider,
        model: result.actualModel,
        taskType,
        complexity,
        promptTokens,
        completionTokens,
        failovers: i,
      });

      const badge =
        `[Routed: ${candidate.provider} -> ${result.actualModel} | tier=${complexity.toUpperCase()} | task=${taskType} | offloaded ~${promptTokens + completionTokens} tokens` +
        (i > 0 ? ` | auto-failovers=${i}` : "") +
        `]`;

      if (args.save_output_to) {
        const outPath = path.resolve(
          String(args.save_output_to).replace(/^~(?=$|\/|\\)/, os.homedir())
        );
        ensureDir(path.dirname(outPath));
        let toWrite = cleaned;
        if (args.extract_code_block) {
          const fence = cleaned.match(/```(?:[a-zA-Z0-9_+-]*)\n([\s\S]*?)```/);
          if (fence) toWrite = fence[1];
        }
        fs.writeFileSync(outPath, toWrite, "utf8");
        const lineCount = toWrite.split(/\r?\n/).length;
        const preview = toWrite.split(/\r?\n/).slice(0, 20).join("\n");
        return `${badge}\nSaved ${lineCount} lines directly to: ${outPath}\n\nPreview (first 20 lines):\n${preview}`;
      }

      return `${badge}\n\n${cleaned}`;
    } catch (err) {
      errors.push(err.message);
      const status = err.status || 0;
      if (status === 429) {
        setCooldown(
          candidate.provider,
          candidate.model,
          err.retryAfterMs || 65_000,
          false
        );
      } else if (status === 402) {
        setCooldown(candidate.provider, "*", 24 * 60 * 60_000, true);
      } else if (status === 401 || status === 403) {
        setCooldown(candidate.provider, "*", 10 * 60_000, true);
      } else if (status === 404 || status === 400) {
        setCooldown(candidate.provider, candidate.model, 60 * 60_000, false);
      } else {
        setCooldown(candidate.provider, candidate.model, 60_000, false);
      }
    }
  }

  throw new Error(
    `All ${maxAttempts} cloud LLM candidates failed.\nAttempts:\n- ${errors.join("\n- ")}`
  );
}

const TOOLS = [
  {
    name: "delegate_task",
    description:
      "Cloud LLM task router (0 local GPU/RAM). Classifies complexity (small, medium, heavy) and routes across $0 free cloud pools (OpenRouter :free, Google AI Studio, Groq, NVIDIA NIM, Z.ai GLM Flash, Sarvam AI, Cohere, Hugging Face, Pollinations keyless) with auto-failover.",
    inputSchema: {
      type: "object",
      properties: {
        task_type: {
          type: "string",
          enum: [
            "coding",
            "reasoning",
            "fast_transform",
            "test_generation",
            "research_summary",
            "code_review",
          ],
        },
        complexity: {
          type: "string",
          enum: ["auto", "small", "medium", "heavy"],
        },
        prompt: { type: "string" },
        context_files: {
          type: "array",
          items: { type: "string" },
        },
        save_output_to: { type: "string" },
        extract_code_block: { type: "boolean" },
        system_prompt: { type: "string" },
        preferred_provider: {
          type: "string",
          enum: [
            "auto",
            "openrouter",
            "gemini",
            "nvidia",
            "sarvam",
            "groq",
            "zhipu",
            "pollinations",
            "cohere",
            "huggingface",
            "mistral",
            "openai",
            "custom",
          ],
        },
        preferred_model: { type: "string" },
        temperature: { type: "number" },
        max_tokens: { type: "integer" },
        include_reasoning: { type: "boolean" },
      },
      required: ["task_type", "prompt"],
    },
  },
  {
    name: "batch_delegate",
    description:
      "Execute up to 6 independent subtasks in parallel spread across active free cloud LLM pools.",
    inputSchema: {
      type: "object",
      properties: {
        tasks: {
          type: "array",
          maxItems: 6,
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              task_type: {
                type: "string",
                enum: [
                  "coding",
                  "reasoning",
                  "fast_transform",
                  "test_generation",
                  "research_summary",
                  "code_review",
                ],
              },
              complexity: {
                type: "string",
                enum: ["auto", "small", "medium", "heavy"],
              },
              prompt: { type: "string" },
              context_files: {
                type: "array",
                items: { type: "string" },
              },
              save_output_to: { type: "string" },
              extract_code_block: { type: "boolean" },
            },
            required: ["id", "task_type", "prompt"],
          },
        },
      },
      required: ["tasks"],
    },
  },
  {
    name: "router_status",
    description:
      "Show active cloud LLM pools, the live SMALL / MEDIUM / HEAVY routing matrix, and total offloaded token counts.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "configure_keys",
    description:
      "Save or update local cloud API keys (mode 0600) for OpenRouter, Google AI Studio, NVIDIA NIM, Groq, Z.ai/Zhipu GLM Flash, Sarvam AI, Cohere, Hugging Face, Mistral, OpenAI, or a custom OpenAI-compatible endpoint.",
    inputSchema: {
      type: "object",
      properties: {
        gemini_api_key: { type: "string" },
        openrouter_api_key: { type: "string" },
        nvidia_api_key: { type: "string" },
        sarvam_api_key: { type: "string" },
        groq_api_key: { type: "string" },
        zhipu_api_key: { type: "string" },
        cohere_api_key: { type: "string" },
        hf_token: { type: "string" },
        mistral_api_key: { type: "string" },
        github_token: { type: "string" },
        openai_api_key: { type: "string" },
        custom_base_url: { type: "string" },
        custom_api_key: { type: "string" },
        custom_model: { type: "string" },
      },
    },
  },
  {
    name: "refresh_models",
    description:
      "Force a live refresh of available models from all configured cloud pools.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
];

async function handleToolCall(name, args = {}) {
  if (name === "delegate_task") {
    return await executeDelegatedTask(args);
  }

  if (name === "batch_delegate") {
    const cfg = loadConfig();
    const freeActive = Object.keys(PROVIDERS).filter(
      (p) => PROVIDERS[p].isConfigured(cfg) && PROVIDERS[p].isFreeTier
    );
    const activeProviders =
      freeActive.length > 0
        ? freeActive
        : Object.keys(PROVIDERS).filter((p) => PROVIDERS[p].isConfigured(cfg));
    const tasks = Array.isArray(args.tasks) ? args.tasks.slice(0, 6) : [];
    if (tasks.length === 0) return "No tasks supplied.";

    const results = await Promise.all(
      tasks.map(async (t, idx) => {
        const spreadProvider =
          activeProviders.length > 1
            ? activeProviders[idx % activeProviders.length]
            : "auto";
        try {
          const out = await executeDelegatedTask({
            ...t,
            preferred_provider: spreadProvider,
          });
          return `### Task [${t.id}]\n${out}`;
        } catch (err) {
          return `### Task [${t.id}] (ERROR)\n${err.message}`;
        }
      })
    );
    return results.join("\n\n---\n\n");
  }

  if (name === "configure_keys") {
    const existing = readJsonSafe(CONFIG_FILE, {});
    const updated = { ...existing };
    for (const field of [
      "gemini_api_key",
      "openrouter_api_key",
      "nvidia_api_key",
      "sarvam_api_key",
      "github_token",
      "mistral_api_key",
      "cohere_api_key",
      "hf_token",
      "groq_api_key",
      "zhipu_api_key",
      "openai_api_key",
      "custom_base_url",
      "custom_api_key",
      "custom_model",
    ]) {
      if (typeof args[field] === "string") {
        updated[field] = args[field].trim();
      }
    }
    writeJsonSafe(CONFIG_FILE, updated, true);
    if (DATA_DIR !== GLOBAL_CONFIG_DIR) {
      writeJsonSafe(PLUGIN_DATA_CONFIG_FILE, updated, true);
    }
    cooldownUntil.clear();
    savePersistedHealth();
    const cfg = loadConfig();
    const discovered = await getDiscoveredModels(cfg, true);

    const summaryLines = Object.keys(PROVIDERS)
      .filter((pid) => !PROVIDERS[pid].isRetired)
      .map((pid) => {
        const p = PROVIDERS[pid];
        const configured = p.isConfigured(cfg);
        const count = (discovered[pid] || []).length;
        return `- **${p.label}**: ${configured ? `Active (${count} cloud models discovered)` : "Not configured"}`;
      });

    return `Saved configuration to \`${CONFIG_FILE}\` (mode 0600).\n\n### Cloud Pool Verification\n${summaryLines.join("\n")}`;
  }

  if (name === "refresh_models" || name === "router_status") {
    const force = name === "refresh_models";
    const cfg = loadConfig();
    const discovered = await getDiscoveredModels(cfg, force);
    const stats = readJsonSafe(STATS_FILE, {
      totalRequests: 0,
      totalPromptTokens: 0,
      totalCompletionTokens: 0,
      totalFailovers: 0,
      byProvider: {},
      byComplexity: {},
    });

    const providerLines = Object.keys(PROVIDERS).map((pid) => {
      const p = PROVIDERS[pid];
      if (p.isRetired) {
        return `- **${p.label}** (\`${pid}\`): RETIRED | removed from routing`;
      }
      const configured = p.isConfigured(cfg);
      const keyStr =
        pid === "custom"
          ? cfg.custom_base_url || "(not set)"
          : maskKey(p.getKey(cfg));
      const count = (discovered[pid] || []).length;
      const pCool = (cooldownUntil.get(`${pid}:*`) || 0) > Date.now();
      return `- **${p.label}** (\`${pid}\`): ${configured ? "READY" : "INACTIVE"} | key: \`${keyStr}\` | models: ${count}${pCool ? " | [ON COOLDOWN]" : ""}`;
    });

    const configuredAny = Object.keys(PROVIDERS).some((pid) =>
      PROVIDERS[pid].isConfigured(cfg)
    );

    const tierLines = [];
    if (configuredAny) {
      for (const tier of ["small", "medium", "heavy"]) {
        const sampleTask =
          tier === "small"
            ? "fast_transform"
            : tier === "heavy"
              ? "reasoning"
              : "coding";
        const chain = await buildCandidateChain(cfg, {
          task_type: sampleTask,
          complexity: tier,
        });
        const top3 = chain
          .slice(0, 3)
          .map((c) => `\`${c.provider}/${c.model}\``)
          .join(" -> ");
        tierLines.push(`- **${tier.toUpperCase()} tasks**: ${top3}`);
      }
    } else {
      tierLines.push(
        "- _(Add at least one cloud key via `configure_keys` or environment variables; Pollinations AI works keyless)_"
      );
    }

    const totalOffloaded =
      (stats.totalPromptTokens || 0) + (stats.totalCompletionTokens || 0);
    const compStats = stats.byComplexity || {};

    return [
      `## Free LLM Router MCP v${SERVER_VERSION} Status (Cloud Pools — 0 Local GPU/RAM)`,
      `Config file: \`${CONFIG_FILE}\``,
      `OpenRouter $0 Free-Only Guard: **${cfg.allow_paid_openrouter ? "OFF" : "ACTIVE ($0 models only)"}**`,
      ``,
      `### Cloud Pools`,
      ...providerLines,
      ``,
      `### 3-Tier Complexity Routing (Primary -> Auto-Failover)`,
      ...tierLines,
      ``,
      `### Token Offload Ledger`,
      `- **Delegated subtasks**: ${stats.totalRequests} (small: ${compStats.small || 0}, medium: ${compStats.medium || 0}, heavy: ${compStats.heavy || 0})`,
      `- **Estimated tokens offloaded**: ${totalOffloaded.toLocaleString()}`,
      `- **Seamless failovers handled**: ${stats.totalFailovers || 0}`,
    ].join("\n");
  }

  throw new Error(`Unknown tool: ${name}`);
}

let useContentLengthFraming = false;

function sendMessage(msg) {
  const json = JSON.stringify(msg);
  if (useContentLengthFraming) {
    const byteLen = Buffer.byteLength(json, "utf8");
    process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
  } else {
    process.stdout.write(`${json}\n`);
  }
}

async function handleRpcMessage(msg) {
  if (!msg || typeof msg !== "object") return;
  if (msg.id === undefined || msg.id === null) return;

  const { id, method, params } = msg;

  try {
    if (method === "initialize") {
      const clientProto = params?.protocolVersion || "2024-11-05";
      const supportedProtos = [
        "2024-11-05",
        "2025-03-26",
        "2025-06-18",
        "2025-11-25",
      ];
      const protocolVersion = supportedProtos.includes(clientProto)
        ? clientProto
        : "2024-11-05";
      sendMessage({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        },
      });
      return;
    }

    if (method === "ping") {
      sendMessage({ jsonrpc: "2.0", id, result: {} });
      return;
    }

    if (method === "tools/list") {
      sendMessage({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
      return;
    }

    if (method === "tools/call") {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      try {
        const text = await handleToolCall(toolName, toolArgs);
        sendMessage({
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text }], isError: false },
        });
      } catch (toolErr) {
        sendMessage({
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: `Free LLM Router Error: ${toolErr.message || String(toolErr)}`,
              },
            ],
            isError: true,
          },
        });
      }
      return;
    }

    if (method === "resources/list") {
      sendMessage({ jsonrpc: "2.0", id, result: { resources: [] } });
      return;
    }

    if (method === "prompts/list") {
      sendMessage({ jsonrpc: "2.0", id, result: { prompts: [] } });
      return;
    }

    sendMessage({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  } catch (err) {
    sendMessage({
      jsonrpc: "2.0",
      id,
      error: { code: -32603, message: err.message || "Internal server error" },
    });
  }
}

let rawBuffer = Buffer.alloc(0);

function drainBuffer() {
  while (rawBuffer.length > 0) {
    const preview = rawBuffer
      .subarray(0, Math.min(rawBuffer.length, 32))
      .toString("utf8");

    if (/^Content-Length:/i.test(preview)) {
      useContentLengthFraming = true;
      const headerEnd = rawBuffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) return;
      const headerStr = rawBuffer.subarray(0, headerEnd).toString("utf8");
      const lenMatch = headerStr.match(/Content-Length:\s*(\d+)/i);
      if (!lenMatch) {
        rawBuffer = rawBuffer.subarray(headerEnd + 4);
        continue;
      }
      const contentLen = parseInt(lenMatch[1], 10);
      const bodyStart = headerEnd + 4;
      if (rawBuffer.length < bodyStart + contentLen) return;
      const bodyStr = rawBuffer
        .subarray(bodyStart, bodyStart + contentLen)
        .toString("utf8");
      rawBuffer = rawBuffer.subarray(bodyStart + contentLen);
      try {
        handleRpcMessage(JSON.parse(bodyStr)).catch(() => { });
      } catch {
        // ignore
      }
    } else {
      const nlIndex = rawBuffer.indexOf(0x0a);
      if (nlIndex === -1) return;
      const line = rawBuffer.subarray(0, nlIndex).toString("utf8").trim();
      rawBuffer = rawBuffer.subarray(nlIndex + 1);
      if (!line) continue;
      try {
        handleRpcMessage(JSON.parse(line)).catch(() => { });
      } catch {
        // ignore
      }
    }
  }
}

process.stdin.on("data", (chunk) => {
  rawBuffer = Buffer.concat([rawBuffer, chunk]);
  drainBuffer();
});

process.stdin.on("end", () => {
  process.exit(0);
});
