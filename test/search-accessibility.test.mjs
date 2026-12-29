import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");

function luminance(hex) {
  const rgb = hex.length === 3 ? [...hex].map(x => x + x) : hex.match(/../g);
  const [r, g, b] = rgb.map(pair => {
    const c = parseInt(pair, 16) / 255;
    return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b;
}

test("최근 검색어 모두 지우기 글자는 밝은 판·어두운 판에서 대비 4.5 이상", () => {
  const token = css.match(/\.srch \.rc-x\{[^}]*color:var\((--[\w-]+)\)/)[1];
  for (const root of [":root", ':root[data-theme="dark"]', ':root[data-theme="system"]']) {
    const bg = css.split(root + "{")[1].split("}")[0].match(/--bg:#([\da-f]+)/i)[1];
    const selector = root === ":root" ? "\n.srch{" : root + " .srch{";
    const panel = css.split(selector)[1].split("}")[0];
    const fg = panel.split(token + ":#")[1].split(/[;}]/)[0];
    const [low, high] = [fg, bg].map(luminance).sort((a, b) => a - b);
    const ratio = (high + .05) / (low + .05);
    assert.ok(ratio >= 4.5, [root, fg, bg, ratio].join(" "));
  }
});

test("기기의 동작 줄이기가 메뉴·검색·동의 창 열림보다 우선한다", () => {
  // 넓은 화면에 적용되는 단일 조건 블록만 검사한다. :is의 우선순위는 안쪽에서 가장 큰 값이다.
  const rules = [...css.matchAll(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)]
    .flatMap(m => [...m[1].matchAll(/:is\(([^()]+)\)\s*\{([^{}]*?animation:\s*none[^{}]*)\}/g)]);
  const priority = s => 10 * (s.match(/\.[\w-]+|\[hidden\]/g) || []).length + Number(s.endsWith(" ol"));
  const running = [];
  for (const target of [".cz-box", ".mnu", ".srch", ".mnu ol", ".srch>.in"]) {
    const open = target.replace(/^(\.[\w-]+)/, "$1:not([hidden])");
    assert.ok(css.includes(open));
    const wins = rules.some(([, list, body]) => {
      const selectors = list.split(",").map(x => x.trim());
      return selectors.includes(target) && (/animation:\s*none\s*!important/.test(body)
        || Math.max(...selectors.map(priority)) >= priority(open));
    });
    if (!wins) running.push(target);
  }
  assert.deepEqual(running, []);
});
