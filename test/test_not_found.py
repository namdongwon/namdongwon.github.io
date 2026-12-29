"""404에서 언어를 바꿀 때 새 단추로 바뀌어 설정이 끊기지 않는지 확인한다."""
import ast
import json
import subprocess
import unittest
from pathlib import Path


def mobile_script():
    source = Path(__file__).resolve().parents[1] / "build.py"
    tree = ast.parse(source.read_text(encoding="utf-8"))
    page = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "page_404")
    node = next(n for n in page.body if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "nf_one")
    langs = ("ko", "en", "ja", "ru", "es", "fr")
    context = dict(json=json, LANGS=langs, LANG_NAME={k: k for k in langs},
                   nf_txt={k: [k, k] for k in langs})
    html = eval(compile(ast.Expression(node.value), str(source), "eval"), context)
    return html.removeprefix("<script>").removesuffix("</script>")


class NotFoundTest(unittest.TestCase):
    def test_language_button_moves_focus_to_translated_heading(self):
        result = subprocess.run(["node", "--test-concurrency=2"], text=True, capture_output=True,
                                input=DOM + mobile_script() + "\n" + FOCUS)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_breakpoint_syncs_heading_language_title_and_footer(self):
        dom = DOM.replace('languages: ["ko"]', 'languages: ["fr"]').replace(
            'const matchMedia = s => ({ matches: true });', BREAKPOINT)
        result = subprocess.run(["node", "--test-concurrency=2"], text=True, capture_output=True,
                                input=dom + mobile_script() + "\n" + RESIZE)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_mobile_language_keeps_footer_controls(self):
        result = subprocess.run(["node", "--test-concurrency=2"], text=True, capture_output=True,
                                input=DOM + mobile_script() + "\n" + SWITCH)
        self.assertEqual(result.returncode, 0, result.stderr)


DOM = r"""
const assert = require("node:assert/strict");
class El {
  constructor(tag, ...nodes) { this.tagName = tag.toUpperCase(); this.nodeType = 1; this.childNodes = nodes; this.attrs = {}; }
  cloneNode() { const el = new El(this.tagName, ...this.childNodes.map(x => x.cloneNode(true))); el.attrs = {...this.attrs}; return el; }
  append(...nodes) { this.childNodes.push(...nodes); }
  replaceChildren(...nodes) {
    if (this.childNodes.includes(document.activeElement)) document.activeElement = null;
    this.childNodes = nodes.flatMap(n => n.tagName === "FRAGMENT" ? n.childNodes : [n]);
  }
  getAttribute(k) { return this.attrs[k] ?? null; }
  setAttribute(k, v) { this.attrs[k] = v; }
  hasAttribute(k) { return k in this.attrs; }
  querySelector() { return new El("a"); }
  matches() { return false; }
  focus() { if (this.tagName === "BUTTON" || this.tabIndex === -1) document.activeElement = this; }
}
function footer(lang) {
  const text = { nodeType: 3, nodeValue: lang, cloneNode() { return {...this}; } };
  const button = new El("button", text);
  button.setAttribute("aria-label", lang);
  return new El("fragment", new El("div", button));
}
const main = new El("main"), head = new El("h1"), foot = footer("ko");
head.nextElementSibling = { nextElementSibling: new El("p") };
main.querySelector = s => s === "h1" ? head : new El("nav");
const location = { pathname: "/missing/" }, navigator = { languages: ["ko"] };
const matchMedia = s => ({ matches: true });
const document = {
  addEventListener(type, fn) { this[type] = fn; },
  documentElement: {}, title: "test", querySelector: () => main, createElement: t => new El(t),
  getElementById: s => s === "nf-foot" ? foot : {content: footer(s.slice(-2))},
};
"""

FOCUS = """
assert.equal(document.activeElement, undefined);
for (const lang of ["en", "fr", "ko"]) {
  const button = main.childNodes[1].childNodes.find(b => b.lang === lang);
  button.focus();
  button.onclick();
  const heading = main.childNodes[0].childNodes[0];
  assert.equal(heading.lang, lang);
  assert.equal(heading.tagName, "H1");
  assert.equal(document.activeElement, heading);
}
"""

SWITCH = """
const settings = () => foot.childNodes[0].childNodes[0];
let clicks = 0;
settings().onclick = () => clicks++;  // main.js가 최초 표시 뒤에 연결하는 설정 단추
settings().setAttribute("aria-expanded", "true");
for (const lang of ["en", "ja", "ru", "es", "fr", "ko"]) {
  main.childNodes[1].childNodes.find(b => b.lang === lang).onclick();
  assert.equal(document.documentElement.lang, lang);
  assert.equal(foot.lang, lang);
  assert.equal(settings().getAttribute("aria-label"), lang);
  assert.equal(settings().childNodes[0].nodeValue, lang);
  settings().onclick?.();
  assert.ok(clicks > 0, "설정 단추의 클릭 연결이 사라짐");
  assert.equal(settings().getAttribute("aria-expanded"), "true");
}
assert.equal(clicks, 6);
"""

BREAKPOINT = """
const media = { matches: false, addEventListener(type, fn) { this[type] = fn; },
  removeEventListener(type, fn) { if (this[type] === fn) delete this[type]; } };
const matchMedia = s => s.includes("max-width") ? media : { matches: true };
main.isConnected = true;
foot.lang = "ko";
"""

RESIZE = """
document.documentElement.lang = "ko";
document.title = "test — ko";
const settings = foot.childNodes[0].childNodes[0];
function viewport(small, lang) {
  media.matches = small;
  media.change?.();
  if (small) assert.equal(main.childNodes[0].lang, lang);
  assert.equal(document.documentElement.lang, lang);
  assert.equal(document.title, "test — " + lang);
  assert.equal(foot.lang, lang);
  assert.equal(foot.childNodes[0].childNodes[0], settings);
  assert.equal(settings.getAttribute("aria-label"), lang);
}
viewport(true, "fr");
main.childNodes[1].childNodes.find(b => b.lang === "ja").onclick();
viewport(false, "ko");
viewport(true, "ja");
main.isConnected = false;
document.title = "next";
media.matches = false;
media.change?.();
assert.equal(document.title, "next");
document["turbo:before-render"]();
assert.equal(media.change, undefined);
"""
