"""글꼴·원고·빌드에 접근하지 않고 언어 선택기의 실제 HTML 조각을 검사한다."""
import ast
import re
import unittest
from pathlib import Path


def picker_source():
    path = Path(__file__).resolve().parents[1] / "build.py"
    tree = ast.parse(path.read_text(encoding="utf-8"))
    render = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "render")
    parts = []
    for node in tree.body + render.body:
        if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name):
            if node.targets[0].id in {"LANGS", "LANG_NAME", "FLAG_ICON", "CARET_ICON", "lang_items"}:
                parts.append(node)
        elif isinstance(node, ast.FunctionDef) and node.name in {"lang_item", "language_picker"}:
            parts.append(node)
    return compile(ast.Module(body=parts, type_ignores=[]), str(path), "exec")


class LanguagePickerTest(unittest.TestCase):
    def test_header_and_footer_flags_resolve_within_their_own_svg(self):
        code = picker_source()
        for lang in ("ko", "en", "ja", "ru", "es", "fr"):
            with self.subTest(lang=lang):
                ns = {"lang": lang, "t": str}
                exec(code, ns)
                seen = set()
                for classes in ("lsw lsw-top", "lsw"):
                    html = ns["language_picker"](lang, classes)
                    self.assertEqual(html.count('hreflang="'), 5)
                    self.assertEqual(html.count('aria-current="true"'), 1)
                    flags = re.findall(r'<svg class="flg".*?</svg>', html)
                    self.assertEqual(len(flags), 6)
                    for flag in flags:
                        ids = set(re.findall(r' id="([^"]+)"', flag))
                        self.assertTrue(seen.isdisjoint(ids), ids)
                        self.assertEqual(set(re.findall(r'url\(#([^)]+)\)', flag)), ids)
                        seen.update(ids)
