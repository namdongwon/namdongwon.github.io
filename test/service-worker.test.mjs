import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const src = readFileSync(new URL("../src/sw.js", import.meta.url), "utf8")
  .replace("__TEXT__", JSON.stringify({ ko: { title: "끊김", kicker: "", head: "연결이 끊겼어요", sub: "", retry: "다시" } }));

// 12/30 — 다시 온 방문: 워커를 깨우는 동안 받아 둔 페이지(preloadResponse)를 그대로 씀
function worker(fetch) {
  const on = {}, calls = [];
  runInNewContext(src, {
    URL,
    Response: class { constructor(body) { this.body = body; } },
    fetch: async r => { calls.push("fetch"); return fetch(r); },
    self: {
      addEventListener: (type, fn) => { on[type] = fn; },
      skipWaiting() {},
      clients: { claim: async () => calls.push("claim") },
      registration: { navigationPreload: { enable: async () => calls.push("preload") } },
    },
  });
  const open = preloadResponse => {
    let answer;
    on.fetch({ request: { mode: "navigate", url: "https://example.invalid/book/" }, preloadResponse, respondWith: p => { answer = p; } });
    return answer;
  };
  return { on, calls, open };
}

test("켜질 때 navigationPreload를 켠다", async () => {
  const w = worker(async () => "network");
  let done;
  w.on.activate({ waitUntil: p => { done = p; } });
  await done;
  assert.deepEqual(w.calls.sort(), ["claim", "preload"]);
});

test("먼저 받은 답이 있으면 다시 받지 않고, 없으면 받고, 끊기면 안내 한 장", async () => {
  const ok = worker(async () => "network");
  assert.equal(await ok.open(Promise.resolve("preloaded")), "preloaded");
  assert.deepEqual(ok.calls, []);
  assert.equal(await ok.open(Promise.resolve(undefined)), "network");
  const off = worker(async () => { throw new Error("offline"); });
  assert.match((await off.open(Promise.resolve(undefined))).body, /연결이 끊겼어요/);
  assert.match((await off.open(Promise.reject(new Error("offline")))).body, /연결이 끊겼어요/);
});
