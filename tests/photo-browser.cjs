// Usage: node tests/photo-browser.cjs <built docs> [evidence directory] [baseline docs]
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const runtime = process.env.PHOTO_QA_NODE_MODULES ||
  path.join(os.homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules");
const { chromium } = require(path.join(runtime, "playwright"));
const chrome = process.env.PHOTO_QA_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
  ".avif": "image/avif", ".woff2": "font/woff2", ".json": "application/json",
};

async function serve(directory, use) {
  const root = await fs.realpath(directory);
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://127.0.0.1");
      const route = decodeURIComponent(url.pathname);
      const file = await fs.realpath(path.resolve(root, "." + (route.endsWith("/") ? route + "index.html" : route)));
      if (request.method !== "GET" || !file.startsWith(root + path.sep)) {
        response.writeHead(404).end();
        return;
      }
      const body = await fs.readFile(file);
      response.writeHead(200, {
        "Content-Type": mime[path.extname(file)] || "application/octet-stream",
        "Cache-Control": "no-store",
      }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try {
    await use(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
  }
}

async function visit(browser, origin, width, height, use) {
  const context = await browser.newContext({
    viewport: { width, height }, hasTouch: width === 402, serviceWorkers: "block", locale: "ko-KR",
  });
  try {
    await context.addInitScript(() => localStorage.setItem("door", "1"));
    await context.route("**/*", route => {
      const request = route.request();
      return request.url().startsWith(origin + "/") && request.method() === "GET"
        ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const response = await page.goto(origin + "/photo/", { waitUntil: "load" });
    assert.equal(response.status(), 200);
    await use(page);
    assert.deepEqual(errors, [], `${width}px: browser execution errors`);
  } finally {
    await context.close();
  }
}

async function expandedPhoto(page, previousSource = "") {
  await page.waitForFunction(previous => {
    const photo = document.querySelector(".xs-bar .xs-st.on .xs-detail");
    return photo && photo.complete && photo.naturalWidth > 0 &&
      new URL(photo.currentSrc).pathname !== previous && Number(getComputedStyle(photo).opacity) === 1 &&
      photo.getAnimations().every(animation => animation.playState !== "running");
  }, previousSource);
  return page.locator(".xs-bar .xs-st.on").evaluate(strip => {
    const image = strip.querySelector(".xs-detail");
    const wave = strip.querySelector(".xs-wave");
    const css = getComputedStyle(image);
    const paddingTop = parseFloat(css.paddingTop);
    const paddingBottom = parseFloat(css.paddingBottom);
    const border = parseFloat(css.borderTopWidth) + parseFloat(css.borderBottomWidth);
    const barHeight = strip.parentElement.getBoundingClientRect().height;
    return {
      source: new URL(image.currentSrc).pathname,
      readyClass: image.className,
      stripHeight: strip.getBoundingClientRect().height,
      barHeight,
      paddingTop,
      paddingBottom,
      paintedHeight: image.clientHeight - paddingTop - paddingBottom,
      paintedCssHeight: image.getBoundingClientRect().height - paddingTop - paddingBottom - border,
      waveBehind: wave !== null && (wave.compareDocumentPosition(image) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    };
  });
}

function assertFullHeight(width, photo) {
  assert.equal(photo.paddingTop, 0, `${width}px: photo top padding`);
  assert.equal(photo.paddingBottom, 0, `${width}px: photo bottom padding`);
  assert.ok(Math.abs(photo.paintedHeight - photo.stripHeight) <= 1, `${width}px: photo must fill the strip`);
  assert.ok(Math.abs(photo.paintedHeight - photo.barHeight) <= 1, `${width}px: photo must fill the ribbon height`);
  assert.ok(Math.abs(photo.paintedCssHeight - photo.barHeight) < 0.02, `${width}px: subpixel photo and ribbon heights agree`);
  assert.ok(photo.waveBehind, `${width}px: the preview image stays behind the detailed photo`);
}

async function run() {
  const [candidate, evidence, baseline] = process.argv.slice(2);
  assert.ok(candidate, "Provide a local docs directory to test.");
  if (evidence) await fs.mkdir(evidence, { recursive: true });
  const measurements = {};
  const browser = await chromium.launch({ executablePath: chrome, headless: true });
  try {
    for (const [version, directory] of [["baseline", baseline], ["candidate", candidate]]) {
      if (!directory) continue;
      const rows = measurements[version] = [];
      await serve(directory, async origin => {
        for (const [width, height] of [[1512, 900], [1440, 900], [768, 900], [1512, 768]]) {
          await visit(browser, origin, width, height, async page => {
            const ribbon = page.locator(".xs-bar");
            const bar = await ribbon.boundingBox();
            assert.ok(bar && bar.height > 0, `${width}px: the ribbon is present`);
            await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
            const photo = await expandedPhoto(page);
            rows.push({ width, height, input: "pointer", ...photo });
            if (evidence) await ribbon.screenshot({ path: path.join(evidence, `${version}-${width}x${height}.png`) });
            if (version === "candidate") assertFullHeight(width, photo);
            if (version === "candidate" && width === 1512 && height === 900) {
              await page.keyboard.press("ArrowRight");
              const next = await expandedPhoto(page, photo.source);
              rows.push({ width, height, input: "keyboard", ...next });
              assertFullHeight(width, next);
            }
          });
        }
        if (version === "candidate") {
          await visit(browser, origin, 402, 874, async page => {
            const stage = page.locator(".mp-stage img");
            await page.waitForFunction(() => document.querySelector(".mp-stage img").naturalWidth > 0);
            const before = await stage.evaluate(image => image.currentSrc);
            await page.locator(".mp-next").click();
            await page.waitForFunction(previous => {
              const image = document.querySelector(".mp-stage img");
              return image.currentSrc !== previous && image.complete && image.naturalWidth > 0 &&
                Number(getComputedStyle(image).opacity) === 1;
            }, before);
            const image = await stage.evaluate(photo => {
              const style = getComputedStyle(photo);
              return { paddingTop: parseFloat(style.paddingTop), paddingBottom: parseFloat(style.paddingBottom),
                paintedHeight: photo.clientHeight, readyClass: photo.className };
            });
            rows.push({ width: 402, height: 874, input: "mobile next", ...image });
            assert.equal(image.paddingTop + image.paddingBottom, 0, "Mobile photo must not inherit confirmation padding");
            assert.ok(image.paintedHeight > 0, "The next mobile photo is painted");
            if (evidence) await stage.screenshot({ path: path.join(evidence, "candidate-402.png") });
          });
        }
      });
    }
  } finally {
    await browser.close();
    const report = JSON.stringify(measurements, null, 2) + "\n";
    if (evidence) await fs.writeFile(path.join(evidence, "measurements.json"), report);
    process.stdout.write(report);
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
