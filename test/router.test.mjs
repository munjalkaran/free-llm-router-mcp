import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const bin = new URL("../bin/free-llm-router-mcp.mjs", import.meta.url).pathname;
const base = fs.mkdtempSync(path.join(os.tmpdir(), "flr-"));
const root = path.join(base, "root");
fs.mkdirSync(root);
fs.writeFileSync(path.join(base, "outside.txt"), "private");
fs.writeFileSync(path.join(root, ".env"), "X=1");
fs.writeFileSync(path.join(root, "ok.txt"), "hello");
fs.symlinkSync(path.join(base, "outside.txt"), path.join(root, "link.txt"));

let hits = 0;
const stub = http.createServer((req, res) => {
  hits++;
  req.resume();
  setTimeout(() => res.end(JSON.stringify({ choices: [{ message: { content: "stub-ok" } }] })), 200);
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));
test.after(() => { stub.close(); fs.rmSync(base, { recursive: true, force: true }); });

const configured = {
  FREE_LLM_ROUTER_ROOT: root,
  FREE_LLM_ROUTER_CUSTOM_URL: `http://127.0.0.1:${stub.address().port}`,
  FREE_LLM_ROUTER_CUSTOM_MODEL: "m",
};

// Writes one call, then closes stdin immediately.
function call(args, extra = configured) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [bin], { env: { PATH: process.env.PATH, HOME: os.homedir(), ...extra } });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, result: JSON.parse(out).result }));
    child.stdin.end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "delegate_task", arguments: args } }) + "\n");
  });
}

async function refused(file) {
  const before = hits;
  const { result } = await call({ prompt: "x", context_files: [file] });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /not allowed/);
  assert.equal(hits, before, "nothing may be sent");
}

test("path escape", () => refused("../outside.txt"));
test("symlink escape", () => refused("link.txt"));
test("blocked file", () => refused(".env"));
test("no-key error", async () => {
  const { result } = await call({ prompt: "x" }, { OPENAI_API_KEY: "ambient", GROQ_API_KEY: "ambient" });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /No provider configured/);
});
test("stdin close waits for the reply", async () => {
  const { code, result } = await call({ prompt: "x", context_files: ["ok.txt"] });
  assert.equal(code, 0);
  assert.match(result.content[0].text, /stub-ok/);
});
