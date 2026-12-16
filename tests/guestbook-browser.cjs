// Chromium-only integration QA. Use generated local docs snapshots and an already installed browser runtime.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const os = require("node:os");

const runtime = process.env.GUESTBOOK_QA_NODE_MODULES ||
  path.join(os.homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules");
const { chromium } = require(path.join(runtime, "playwright"));
const { PNG } = require(path.join(runtime, "pngjs"));

const worker = "https://guestbook-staging.namdongwon.com";
const title = "https://challenges.cloudflare.com/turnstile/";
const chrome = process.env.GUESTBOOK_QA_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const baselineFolder = process.env.GUESTBOOK_QA_BASELINE;
const enabledFolder = process.env.GUESTBOOK_QA_ENABLED;
const disabledFolder = process.env.GUESTBOOK_QA_DISABLED;
const evidence = process.env.GUESTBOOK_QA_EVIDENCE;
const approved = process.env.GUESTBOOK_QA_APPROVED;
const legacyFixtures = process.env.GUESTBOOK_QA_LEGACY_FIXTURES;
const fixtureScript = process.env.GUESTBOOK_QA_PROTOTYPE;
const report = { checks: [], dimensions: [], screenshotFiles: [], pixels: [], layout: [],
  baselineNotes: [], allNetworkRequestsIntercepted: true };
const viewportPairs = [[1512, 900], [402, 874]];
const sourceParagraphs = [
  "전시장에 들어서면서 먼저 벽의 높이를 보았어요. 밝은 종이 위에는 오전의 소리만큼 옅은 선이 남아 있었고, 옆방에서는 나무 바닥을 밟는 소리가 한동안 규칙적으로 들려 왔어요.",
  "안쪽 벽에 작게 걸린 그림 앞에서 시간을 오래 보냈어요. 두 걸음 뒤에서 보니 처음에는 창이라고 생각했던 네모가 낡은 책상 모서리처럼 보였어요. 다음 방까지 다 둘러본 뒤 다시 돌아왔을 때에는 또 다르게 보였고요.",
  "방을 나와 창 가까운 의자에 앉았어요. 바깥에서 움직이는 나뭇가지 그림자가 유리에 닿아서 입구에 놓인 인쇄물까지 조금씩 흔들리는 것처럼 보였어요. 시간이 잘 흘러가는 곳이라고 생각했어요.",
  "출구 쪽의 방명록을 넘겨 보니 어떤 쪽은 빽빽하고 어떤 쪽에는 단어 하나만 남아 있었어요. 서로의 이름은 모르지만 한 장소를 기억하는 여러 가지 방식이 갈피마다 담기는 것 같았어요.",
  "밖에서는 자전거가 천천히 지나갔어요. 나도 걸음을 늦추었다가 길모퉁이에서 전시장 쪽을 다시 한 번 돌아봤어요. 다음 계절에는 벽에 드는 빛이 어떻게 달라질지 궁금해졌어요.",
];
const long = [...sourceParagraphs, ...sourceParagraphs, ...sourceParagraphs].join("\n\n").slice(0, 1000);
const newest = "창 가까이 놓인 그림 앞에 오래 서 있었어요. 나오는 길에 방명록이 펼쳐져 있어, 오늘 본 빛을 한 줄 남깁니다.";
const normal = "빛이 들어오던 마지막 방을 다시 보고 싶어요.";
const rejected = "들른 자리의 이야기를 https://example.invalid/ 에 적었어요.";
const literal = '<b data-qa-html="proof">글자로 보여야 해요</b>';
const fallbackTexts = Array.from({ length: 11 }, (_, i) => `전시를 기억하는 열두 쪽 가운데 ${i + 1}번째 인사예요.`).concat(newest);
const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
  ".woff2": "font/woff2", ".woff": "font/woff", ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml", ".webmanifest": "application/manifest+json",
};

function list(texts) {
  return texts.map((text, index) => ({ id: `fixture-${String(index + 1).padStart(3, "0")}`, text })).reverse();
}

function check(label, condition, details = null) {
  report.checks.push({ label, pass: Boolean(condition), details });
}

async function task(label, action) {
  try {
    await action();
  } catch (error) {
    check(label, false, error.message);
  }
}

async function server(folder, fixtures = "") {
  const root = path.resolve(folder);
  const instance = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://127.0.0.1");
      const requestPath = decodeURIComponent(url.pathname);
      let target = path.resolve(root, "." + requestPath);
      if (target !== root && !target.startsWith(root + path.sep)) {
        response.writeHead(404).end();
        return;
      }
      if (fixtures && requestPath === "/guestbook/" && ["one", "many", "long"].includes(url.searchParams.get("legacy"))) {
        target = path.join(fixtures, url.searchParams.get("legacy") + ".html");
      } else if ((await fs.stat(target)).isDirectory()) {
        target = path.join(target, "index.html");
      }
      const data = await fs.readFile(target);
      response.writeHead(200, {
        "Content-Type": mime[path.extname(target)] || "application/octet-stream",
        "Cache-Control": "no-store",
      }).end(data);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    instance.once("error", reject);
    instance.listen(0, "127.0.0.1", resolve);
  });
  return {
    root: `http://127.0.0.1:${instance.address().port}`,
    close: () => new Promise(resolve => {
      instance.close(resolve);
      instance.closeAllConnections();
    }),
  };
}

const fakeTurnstile = `
(() => {
  let nextId = 0;
  const widgets = new Map();
  const containers = new WeakMap();
  function solve(widgetIDOrContainer) {
    const id = typeof widgetIDOrContainer === "string" ? widgetIDOrContainer : containers.get(widgetIDOrContainer);
    const widget = widgets.get(id);
    if (widget) widget.callback?.("turnstile-synthetic-qa");
  }
  window.turnstile = {
    render(container, options) {
      const id = "qa" + (++nextId);
      if (!options.sitekey || options.action !== "guestbook_post") throw new Error("Unexpected Turnstile configuration");
      widgets.set(id, options);
      containers.set(container, id);
      if (options.execution !== "execute") queueMicrotask(() => solve(id));
      return id;
    },
    reset(id) { queueMicrotask(() => solve(id)); },
    execute(id) { queueMicrotask(() => solve(id)); },
    remove(id) { widgets.delete(id); },
    getResponse(id) { return widgets.has(id) ? "turnstile-synthetic-qa" : ""; },
  };
  queueMicrotask(() => {
    const script = Array.from(document.scripts).find(tag => tag.src.includes("/turnstile/") && tag.src.includes("onload="));
    const callback = script && new URL(script.src).searchParams.get("onload");
    if (callback) window[callback]?.();
  });
})();
`;

async function createContext(browser, sizes, originals, fixture) {
  const [width, height] = sizes;
  const mobile = width === 402;
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile,
    reducedMotion: fixture.reducedMotion || "reduce", colorScheme: "light", serviceWorkers: "block",
  });
  await context.addInitScript(() => {
    // The same scheme and interaction defaults apply to the old and new screenshots.
    localStorage.removeItem("theme");
    localStorage.removeItem("motion");
  });
  const requests = [];
  const state = {
    entries: fixture.posts.map(post => ({ ...post })),
    next: fixture.next || null,
    pages: fixture.pages || {},
    reported: new Set(),
    deleted: new Set(),
    failure: fixture.failure,
    hasHidden: Boolean(fixture.hasHidden),
  };
  await context.route("**/*", async route => {
    const req = route.request();
    const uri = new URL(req.url());
    if (originals.includes(uri.origin)) {
      await route.continue();
      return;
    }
    if (uri.href.startsWith(title)) {
      await route.fulfill({ contentType: "text/javascript", status: 200, body: fakeTurnstile });
      return;
    }
    if (uri.origin === worker) {
      const method = req.method();
      const origin = req.headers().origin || originals[1];
      const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "content-type", "Cache-Control": "no-store" };
      const body = req.postData() ? req.postDataJSON() : null;
      if (method !== "OPTIONS") requests.push({ method, pathname: uri.pathname, query: uri.search, body });
      const response = (status, json) => route.fulfill({ status, headers: cors, json });
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      if (uri.pathname === "/posts" && method === "GET") {
        if (state.failure) return response(503, { error: "unavailable" });
        const cursor = uri.searchParams.get("cursor");
        if (cursor) return response(200, { posts: state.pages[cursor] || [], nextCursor: null, hasHidden: state.hasHidden });
        return response(200, { posts: state.entries, nextCursor: state.next, hasHidden: state.hasHidden });
      }
      if (uri.pathname === "/posts" && method === "POST") {
        if (body.text.includes("https://")) return response(422, { reason: "link" });
        const id = "mine-synthetic";
        if (!state.entries.some(post => post.id === id)) state.entries.unshift({ id, text: body.text });
        return response(201, { id, deleteToken: "delete-synthetic-qa-only" });
      }
      const reportMatch = uri.pathname.match(/^\/posts\/([^/]+)\/report$/);
      if (method === "POST" && reportMatch) {
        state.reported.add(reportMatch[1]);
        return response(200, { ok: true });
      }
      const deleteMatch = uri.pathname.match(/^\/posts\/([^/]+)$/);
      if (method === "DELETE" && deleteMatch) {
        if (body?.deleteToken !== "delete-synthetic-qa-only") return response(403, { error: "forbidden" });
        const id = decodeURIComponent(deleteMatch[1]);
        state.entries = state.entries.filter(post => post.id !== id);
        state.deleted.add(id);
        return response(200, { ok: true });
      }
      return response(404, { error: "unmatched fixture route" });
    }
    if (uri.hostname === "docs.google.com" && /\/formResponse$/.test(uri.pathname)) {
      requests.push({ method: req.method(), pathname: "legacy-google-form", query: "" });
      return route.fulfill({ status: 422, body: "synthetic old form cannot read an opaque response" });
    }
    return route.abort("blockedbyclient");
  });
  const page = await context.newPage();
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  return { context, page, errors, requests, state };
}

const book = page => page.locator("#gb3");
const leaves = page => book(page).locator("#gb3-pages .gb3-leaf");
const postText = page => book(page).locator("#gb3-pages .gb3-text");
const composer = page => page.locator("#guestbook form.gbf");

async function stable(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

async function go(page, where, query = "") {
  await page.goto(where + "/guestbook/" + query, { waitUntil: "load" });
  await stable(page);
}

async function scroll(page, selector) {
  await page.locator(selector).evaluate(node => {
    window.scrollTo({ top: scrollY + node.getBoundingClientRect().top, behavior: "instant" });
  });
  await stable(page);
}

async function screenshot(page, directory, label) {
  const file = path.join(evidence, "그림", directory, label + ".png");
  await fs.mkdir(path.dirname(file), { recursive: true });
  await page.mouse.move(30, 30);
  await page.screenshot({ path: file, animations: "disabled" });
  report.screenshotFiles.push(path.relative(evidence, file));
  return file;
}

async function geometry(page) {
  return page.evaluate(() => {
    const box = selector => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const r = element.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    return { hero: box("#guestbook"), heroText: box(".gx-ask:not([aria-hidden])"), heroForm: box(".gx-pill"),
      table: box(".gb3-table"), pages: box("#gb3-pages"), pen: box(".gb3-writing-tool"), documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
    };
  });
}

async function pixels(before, after, box) {
  const a = PNG.sync.read(await fs.readFile(before));
  const b = PNG.sync.read(await fs.readFile(after));
  assert.equal(a.width, b.width);
  assert.equal(a.height, b.height);
  const section = box || { x: 0, y: 0, width: a.width, height: a.height };
  const x0 = Math.min(a.width, Math.max(0, Math.floor(section.x)));
  const y0 = Math.min(a.height, Math.max(0, Math.floor(section.y)));
  const x1 = Math.min(a.width, Math.max(0, Math.ceil(section.x + section.width)));
  const y1 = Math.min(a.height, Math.max(0, Math.ceil(section.y + section.height)));
  let changed = 0;
  let error = 0;
  const count = (x1 - x0) * (y1 - y0);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const offset = (y * a.width + x) * 4;
      const sum = Math.abs(a.data[offset] - b.data[offset]) + Math.abs(a.data[offset + 1] - b.data[offset + 1]) +
        Math.abs(a.data[offset + 2] - b.data[offset + 2]);
      if (sum) changed++;
      error += sum;
    }
  }
  return { comparedPixels: count, changedPixels: changed, exactPercent: count ? +((1 - changed / count) * 100).toFixed(4) : null,
    meanChannelDifference: count ? +(error / (3 * count)).toFixed(4) : null };
}

async function ready(page, expected) {
  if (expected) {
    await postText(page).filter({ hasText: expected }).first().waitFor();
  } else {
    await book(page).getByText(/첫 글을 기다려/).first().waitFor({ state: "attached" });
  }
  await stable(page);
}

async function bookPrompt(page, mobile) {
  const prompt = book(page).locator("#gb3-pages .gb3-prompt");
  if (mobile && !(await prompt.count())) {
    await book(page).locator('[data-gb3-nav="next"]').click();
  }
  await book(page).locator("#gb3-leaf-motion").waitFor({ state: "hidden" });
  return prompt;
}

async function composerReady(page) {
  await page.waitForFunction(() => {
    const input = document.querySelector("#gx-t");
    const box = input.getBoundingClientRect();
    return document.activeElement === input && input.closest(".gx-pill").classList.contains("open") &&
      box.top >= 0 && box.bottom <= innerHeight;
  });
  await stable(page);
}

async function openComposer(page, mobile) {
  await (await bookPrompt(page, mobile)).click();
  await composerReady(page);
}

async function fillForm(form, text) {
  await form.locator("textarea").fill(text);
  await form.getByRole("checkbox").check();
}

async function tapSwipe(context, page, direction) {
  const client = await context.newCDPSession(page);
  const bounds = await book(page).locator("#gb3-object").boundingBox();
  assert(bounds);
  const x = bounds.x + bounds.width * (direction === "left" ? .76 : .24);
  const y = bounds.y + bounds.height * .39;
  const step = bounds.width * .115 * (direction === "left" ? -1 : 1);
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 4; i++) {
    await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + i * step, y }] });
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await client.detach();
  await stable(page);
}

async function collectLong(page) {
  let actual = await postText(page).first().textContent();
  const continuation = book(page).getByRole("button", { name: /이어서/ });
  let count = 1;
  while (await continuation.count() && count < 30) {
    await continuation.first().click();
    await stable(page);
    actual += await postText(page).first().textContent();
    count++;
  }
  return { actual, count };
}

async function runSize(browser, sizes, originals, texts) {
  const [width, height] = sizes;
  const key = `${width}x${height}`;
  const mobile = width === 402;
  const [baseline, enabled, disabled] = originals;
  report.dimensions.push(key);
  let enabledEmptyHero;
  const withPage = async (fixture, callback) => {
    const test = await createContext(browser, sizes, originals, fixture);
    try {
      return await callback(test);
    } finally {
      check(`${key} 실행 오류 없음`, test.errors.length === 0, test.errors);
      await test.context.close();
    }
  };

  await task(`${key} 기존 화면·되돌리기`, () => withPage({ posts: [] }, async ({ page, requests }) => {
    await go(page, baseline);
    const beforeGeometry = await geometry(page);
    const before = await screenshot(page, key, "전 0편 첫 화면");
    await go(page, disabled);
    const rollback = await screenshot(page, key, "되돌림 0편 첫 화면");
    check(`${key} Worker 비활성 시 기존 폼`, (await page.locator("#guestbook form.gbf").getAttribute("data-kind")) === "gform" &&
      !(await book(page).count()) && !requests.length);
    await go(page, enabled);
    await ready(page);
    const afterGeometry = await geometry(page);
    enabledEmptyHero = afterGeometry;
    const after = await screenshot(page, key, "후 0편 첫 화면");
    report.layout.push({ label: key + " 첫 화면", before: beforeGeometry, after: afterGeometry });
    for (const [part, zone] of [["전체", null], ["큰 글", beforeGeometry.heroText], ["둥근 칸", beforeGeometry.heroForm]]) {
      report.pixels.push({ label: `${key} 전후 첫 화면 ${part}`, ...(await pixels(before, after, zone)) });
      report.pixels.push({ label: `${key} 되돌림 첫 화면 ${part}`, ...(await pixels(before, rollback, zone)) });
    }
    check(`${key} 첫 화면 큰 글·둥근 칸 좌표`, ["heroText", "heroForm"].every(
      name => ["x", "y", "width", "height"].every(k => Math.abs(beforeGeometry[name][k] - afterGeometry[name][k]) < 1)));
    await scroll(page, "#gb3");
    await screenshot(page, key, "후 0편 책");
  }));

  await task(`${key} 기존 구글 폼 제출 유지`, () => withPage({ posts: [] }, async ({ page, requests }) => {
    await go(page, disabled);
    const legacy = page.locator("#guestbook form.gbf");
    await legacy.locator("textarea").click();
    await fillForm(legacy, normal);
    await legacy.locator('button[type="submit"]').click();
    let sent = requests.find(entry => entry.pathname === "legacy-google-form");
    for (let i = 0; i < 20 && !sent; i++) {
      await page.waitForTimeout(50);
      sent = requests.find(entry => entry.pathname === "legacy-google-form");
    }
    check(`${key} 기존 구글 폼 경로로만 제출`, sent?.method === "POST" &&
      !requests.some(entry => entry.pathname === "/posts"));
  }));

  const figures = [
    { name: "1편", posts: list([newest]), mode: "one" },
    { name: "12편", posts: list(texts), mode: "many" },
    { name: "긴 글", posts: list([long]), mode: "long" },
  ];
  for (const item of figures) {
    await task(`${key} ${item.name}`, () => withPage(item, async ({ page }) => {
      if (legacyFixtures) {
        await go(page, baseline, "?legacy=" + item.mode);
        await page.locator(".gx-sheets .gx-sheet, .gx-sheets .gx-paper, .gx-sheets").first().waitFor();
        await screenshot(page, key, "전 " + item.name);
      }
      await go(page, enabled);
      await ready(page, item.mode === "long" ? long.slice(0, 29) : newest);
      if (item.mode === "many") {
        const loadedHero = await geometry(page);
        report.layout.push({ label: key + " 활성 첫 화면 0편과 12편", before: enabledEmptyHero, after: loadedHero });
        const original = enabledEmptyHero?.heroForm || {};
        check(`${key} 활성 첫 화면 0편·12편 둥근 칸 좌표 동일`, ["x", "y", "width", "height"].every(
          name => original[name] === loadedHero.heroForm[name]), { empty: original, populated: loadedHero.heroForm });
      }
      const expectedLeaves = mobile ? 1 : 2;
      check(`${key} ${item.name} 좌우 쪽 수`, await leaves(page).count() === expectedLeaves);
      check(`${key} ${item.name} 최신 글 왼쪽`,
        (await leaves(page).first().textContent()).includes(item.posts[0].text.slice(0, 29)));
      if (!mobile) check(`${key} ${item.name} 오른쪽 빈 쪽`, await leaves(page).nth(1).locator(".gb3-prompt").count() === 1);
      await scroll(page, "#gb3");
      const image = await screenshot(page, key, "후 " + item.name);
      const box = await geometry(page);
      report.layout.push({ label: key + " " + item.name, after: box });
      check(`${key} ${item.name} 가로 넘침 없음`, box.documentWidth === box.viewportWidth);
      if (item.mode === "many" && approved && !mobile) {
        report.pixels.push({ label: "1512x900 확정 그림 대비 책·좌대·은색 펜 구간",
          ...(await pixels(approved, image, { x: 88, y: 18, width: 1330, height: 695 })) });
      }
      if (item.mode === "long") {
        const { actual, count } = await collectLong(page);
        check(`${key} 긴 글 그대로 이어짐`, count > 1 && actual === long, { leaves: count, chars: actual.length });
      }
    }));
  }

  await task(`${key} 쓰는 중·거절·바로 싣기·지우기`, () => withPage({ posts: list(texts) }, async ({ page, requests, state }) => {
    await go(page, baseline);
    const legacy = page.locator("#guestbook form.gbf");
    await legacy.locator("textarea").click();
    await legacy.locator("textarea").fill(normal);
    await stable(page);
    await screenshot(page, key, "전 쓰는 중");
    await fillForm(legacy, rejected);
    await screenshot(page, key, "전 거절 규칙 도입 전 입력");
    report.baselineNotes.push(`${key} 전 버전은 서버 거절 규칙이 없으므로 같은 입력의 거절 전 상태를 촬영.`);

    await go(page, enabled);
    await ready(page, newest);
    await scroll(page, "#gb3");
    await openComposer(page, mobile);
    const form = composer(page);
    await fillForm(form, normal);
    await screenshot(page, key, "후 쓰는 중");
    await fillForm(form, rejected);
    await form.locator('button[type="submit"]').click();
    await form.getByText(/링크|연락처/).first().waitFor();
    check(`${key} 거절 초안과 동의가 남음`, await form.locator("textarea").inputValue() === rejected &&
      await form.getByRole("checkbox").isChecked() &&
      requests.some(entry => entry.method === "POST" && entry.pathname === "/posts" && entry.body?.text === rejected));
    await screenshot(page, key, "후 거절");
    await fillForm(form, normal);
    await form.locator('button[type="submit"]').click();
    await ready(page, normal);
    const posted = requests.findLast(entry => entry.method === "POST" && entry.pathname === "/posts");
    check(`${key} 새 글 바로 맨 앞·Turnstile 합성 토큰·동의`, (await postText(page).first().textContent()) === normal &&
      posted?.body?.turnstile === "turnstile-synthetic-qa" && posted?.body?.consent === true);
    const bookLanding = await book(page).evaluate(node => {
      const bounds = node.getBoundingClientRect();
      const post = node.querySelector('.gb3-leaf[data-post="mine-synthetic"]').getBoundingClientRect();
      return { y: scrollY, bookTop: bounds.top, postTop: post.top, postBottom: post.bottom,
        viewportHeight: innerHeight, focus: document.activeElement.id };
    });
    check(`${key} 게시 뒤 책에 초점과 최근 글 표시`,
      bookLanding.focus === "gb3" && bookLanding.bookTop >= -4 && bookLanding.bookTop < 100 &&
      bookLanding.postTop >= 0 && bookLanding.postBottom <= bookLanding.viewportHeight, bookLanding);
    const owner = leaves(page).first();
    await owner.getByRole("button", { name: /지우기/ }).click();
    await page.locator("#gb3-cancel").click();
    check(`${key} 지우기 취소`, await owner.locator(".gb3-text").textContent() === normal &&
      !requests.some(entry => entry.method === "DELETE"));
    await owner.getByRole("button", { name: /지우기/ }).click();
    await page.locator("#gb3-confirm").click();
    await ready(page, newest);
    check(`${key} 내 글 삭제·삭제 토큰 전달`, !((await postText(page).allTextContents()).includes(normal)) &&
      state.deleted.has("mine-synthetic"));
  }));

  await task(`${key} 신고·본문 고정·HTML 문자`, () => withPage({ posts: list([literal]) }, async ({ page, state }) => {
    await go(page, enabled);
    await ready(page, literal);
    check(`${key} HTML 문자 그대로`, await postText(page).first().textContent() === literal && !(await page.locator("[data-qa-html]").count()));
    await leaves(page).first().getByRole("button", { name: "신고", exact: true }).click();
    await page.locator("#gb3-confirm").click();
    await page.waitForFunction(() => document.querySelector("#gb3-status")?.textContent.includes("신고") ||
      Array.from(document.querySelectorAll("#gb3-pages button")).some(btn => btn.textContent.includes("신고했")));
    check(`${key} 신고 성공 후에도 본문 유지`, state.reported.has("fixture-001") && await postText(page).first().textContent() === literal);
  }));

  await task(`${key} 읽기 실패를 0편과 구별`, () => withPage({ posts: [], failure: true }, async ({ page, state }) => {
    await go(page, enabled);
    await book(page).getByText(/불러오지 못했|읽지 못했/).first().waitFor();
    check(`${key} 읽기 실패 ≠ 0편`, await book(page).locator(".gb3-retry, button:has-text('다시 시도')").count() > 0);
    await scroll(page, "#gb3");
    await screenshot(page, key, "후 읽기 실패");
    const retry = book(page).getByRole("button", { name: /다시/ });
    if (await retry.count()) {
      state.failure = false;
      await retry.first().click();
      await ready(page);
      check(`${key} 읽기 실패에서 재시도 성공·0편으로 복귀`, await leaves(page).locator(".gb3-text").count() === 0 && await leaves(page).locator(".gb3-prompt").count() === 1);
    }
  }));

  await task(`${key} 숨김 알림 노출`, () => withPage({ posts: list([newest]), hasHidden: true }, async ({ page }) => {
    await go(page, enabled);
    await ready(page, newest);
    await book(page).getByText(/요청에 따라 가려진 글이에요/).waitFor();
    const shown = await postText(page).allTextContents();
    check(`${key} 가림 안내와 공개 본문만 표시`, shown.length === 1 && shown[0] === newest);
  }));

  const olderText = "책의 가장 오래된 쪽에 남긴 인사예요.";
  await task(`${key} 이전 글 이어서 받기`, () => withPage({
    posts: list([newest]), next: "qa-older", pages: { "qa-older": [{ id: "old-synthetic", text: olderText }] },
  }, async ({ page, requests }) => {
    await go(page, enabled);
    await ready(page, newest);
    await book(page).locator('[data-gb3-nav="first"]').click();
    await ready(page, olderText);
    check(`${key} 이전 묶음은 커서로 받아 가장 오래된 글을 표시`, requests.some(
      entry => entry.method === "GET" && entry.query === "?cursor=qa-older") &&
      (await postText(page).allTextContents()).includes(olderText));
  }));

  await task(`${key} 키보드·밀기·동작 줄이기·뒷면`, () => withPage({ posts: list(texts) }, async ({ page, context }) => {
    await go(page, enabled);
    await ready(page, newest);
    await scroll(page, "#gb3");
    await book(page).locator("#gb3-object").focus();
    await page.keyboard.press("ArrowLeft");
    await stable(page);
    check(`${key} 왼쪽 키로 이전 글·동작 줄이기`, await postText(page).first().textContent() !== newest &&
      await book(page).locator("#gb3-leaf-motion").isHidden());
    await page.keyboard.press("ArrowRight");
    await ready(page, newest);
    check(`${key} 오른쪽 키로 원래 글`, (await postText(page).allTextContents()).includes(newest));
    if (mobile) {
      await tapSwipe(context, page, "left");
      check(`${key} 왼쪽으로 밀어 빈 쪽`, await leaves(page).locator(".gb3-prompt").count() === 1);
      await tapSwipe(context, page, "right");
      await ready(page, newest);
      check(`${key} 오른쪽으로 밀어 최근 글`, await postText(page).first().textContent() === newest);
    }
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await book(page).locator('[data-gb3-nav="prev"]').click();
    const animated = book(page).locator("#gb3-leaf-motion");
    await animated.waitFor({ state: "visible" });
    const faces = await animated.locator(".gb3-turn-face").evaluateAll(elements => elements.map(element => ({
      text: element.querySelector(".gb3-text")?.textContent || "", reverse: element.classList.contains("flip"),
    })));
    await animated.waitFor({ state: "hidden" });
    const finalized = await postText(page).allTextContents();
    const reverse = faces.find(face => face.reverse);
    const front = faces.find(face => !face.reverse);
    check(`${key} 넘어가는 종이의 뒷면이 실제 다음 글`, Boolean(reverse?.text && reverse.text !== front?.text && finalized.includes(reverse.text)),
      { faces, finalized });
  }));

  await task(`${key} 작성 중 화면 폭 변경`, () => withPage({ posts: list(texts) }, async ({ page }) => {
    await go(page, enabled);
    await ready(page, newest);
    await openComposer(page, mobile);
    const form = composer(page);
    await form.locator("textarea").fill(normal);
    await form.locator('[name="xfer"]').check();
    await form.locator("textarea").focus();
    await page.setViewportSize(mobile ? { width: 1512, height: 900 } : { width: 402, height: 874 });
    await page.waitForFunction(expected => document.querySelectorAll("#gb3-pages .gb3-leaf").length === expected, mobile ? 2 : 1);
    check(`${key} 큰 폭과 좁은 폭 사이에서도 초안·동의·입력 초점 유지`,
      await form.locator("textarea").inputValue() === normal && await form.locator('[name="xfer"]').isChecked() &&
      await form.locator("textarea").evaluate(node => document.activeElement === node));
  }));

  await task(`${key} 책에서 첫 화면 작성으로 이동`, () => withPage({ posts: list([newest]), reducedMotion: "no-preference" }, async ({ page }) => {
    await go(page, enabled);
    await ready(page, newest);
    const form = composer(page), input = form.locator("textarea");
    await input.click();
    await fillForm(form, normal);
    await input.blur();
    const prompt = await bookPrompt(page, mobile);
    await prompt.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => scrollY);
    if (mobile) await prompt.tap();
    else {
      await prompt.click();
      await page.mouse.wheel(0, 120);
    }
    await composerReady(page);
    const after = await page.evaluate(() => scrollY);
    check(`${key} ${mobile ? "터치" : "클릭·이동 중 휠"}: 첫 화면 작성 위치·초안·동의 유지`,
      before > 100 && (mobile ? after < before - height / 2 : after < 100) &&
      await input.inputValue() === normal && await form.getByRole("checkbox").isChecked() &&
      !(await book(page).locator("form").count()) && await prompt.count() === 1, { before, after });
    await screenshot(page, key, "책에서 첫 화면 글 칸으로");
    if (mobile) {
      await page.evaluate(() => {
        const viewport = window.visualViewport;
        Object.defineProperty(viewport, "height", { configurable: true, value: 430 });
        viewport.dispatchEvent(new Event("resize"));
      });
      await page.waitForFunction(() => {
        const input = document.querySelector("#gx-t").getBoundingClientRect();
        const { offsetTop, height } = window.visualViewport;
        return input.top >= offsetTop && input.bottom <= offsetTop + height;
      });
      const fit = await page.evaluate(() => {
        const { top, bottom } = document.querySelector("#gx-t").getBoundingClientRect();
        return { top, bottom, visualHeight: window.visualViewport.height };
      });
      check(`${key} 모의 화면 키보드로 가용 높이가 줄어도 글 칸이 보임`, true, fit);
    } else {
      await prompt.focus();
      await page.keyboard.press("PageDown");
      await prompt.press("Enter");
      await composerReady(page);
      check(`${key} 한 칸 이동 중 Enter로 돌아와도 초안·동의 유지`, await input.inputValue() === normal &&
        await form.getByRole("checkbox").isChecked() && !(await book(page).locator("form").count()));
    }
  }));

  await task(`${key} 저장한 작성 초안 불러오기`, () => withPage({ posts: list([newest]) }, async ({ page }) => {
    await go(page, enabled);
    await page.evaluate(text => localStorage.setItem("gb-draft", JSON.stringify({ t: text, at: Date.now() })), normal);
    await go(page, enabled);
    await ready(page, newest);
    const form = composer(page);
    const input = form.locator("textarea");
    check(`${key} 명시적으로 쓰기 전에는 이전 초안이 입력칸에 나타나지 않음`, (await input.inputValue()) === "");
    await openComposer(page, mobile);
    check(`${key} 책의 쓰기 단추를 누르면 저장한 초안과 입력 초점 복구`,
      (await input.inputValue()) === normal && await input.evaluate(node => document.activeElement === node));
  }));
}

async function main() {
  assert(baselineFolder && enabledFolder && disabledFolder && evidence,
    "GUESTBOOK_QA_BASELINE, GUESTBOOK_QA_ENABLED, GUESTBOOK_QA_DISABLED, GUESTBOOK_QA_EVIDENCE are required");
  await fs.mkdir(evidence, { recursive: true });
  let texts = fallbackTexts;
  if (fixtureScript) {
    const source = await fs.readFile(fixtureScript, "utf8");
    const match = source.match(/const fixtureText = (\[[^\]]+\]);/);
    if (match) texts = JSON.parse(match[1].replace(/,\s*\]$/, "]"));
  }
  const servers = await Promise.all([server(baselineFolder, legacyFixtures), server(enabledFolder), server(disabledFolder)]);
  let browser;
  try {
    browser = await chromium.launch({ executablePath: chrome, headless: true,
      args: ["--disable-background-networking", "--disable-features=SpeculationRulesPrefetchProxy"] });
    for (const sizes of viewportPairs) {
      await runSize(browser, sizes, servers.map(item => item.root), texts);
    }
  } finally {
    if (browser) await browser.close();
    await Promise.all(servers.map(item => item.close()));
    const summary = `# 방명록 브라우저 검수\n\n통과 ${report.checks.filter(check => check.pass).length}개 · 실패 ${report.checks.filter(check => !check.pass).length}개 · 그림 ${report.screenshotFiles.length}장\n\n` +
      report.checks.map(check => `- ${check.pass ? "통과" : "실패"} · ${check.label}${check.details && !check.pass ? " · " + JSON.stringify(check.details) : ""}`).join("\n") +
      "\n\n## 화소 대조\n\n" + report.pixels.map(item => `- ${item.label} · 동일 ${item.exactPercent}% · 변경 ${item.changedPixels}/${item.comparedPixels}px · RGB 채널 평균 차 ${item.meanChannelDifference}/255`).join("\n") +
      "\n\n" + report.baselineNotes.join("\n\n") + "\n";
    await fs.writeFile(path.join(evidence, "브라우저 검수.md"), summary);
    await fs.writeFile(path.join(evidence, "브라우저 수치.json"), JSON.stringify(report, null, 2) + "\n");
    process.stdout.write(summary);
    if (report.checks.some(check => !check.pass)) process.exitCode = 1;
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
