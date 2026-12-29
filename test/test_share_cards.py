"""실제 글꼴·사진·원고를 읽지 않고 공유 카드 코드만 시험한다."""
import ast
import tempfile
import unittest
from pathlib import Path


SOURCE = Path(__file__).resolve().parents[1] / "build.py"
TREE = ast.parse(SOURCE.read_text(encoding="utf-8"))


def run_nodes(nodes, **values):
    code = compile(ast.Module(body=nodes, type_ignores=[]), str(SOURCE), "exec")
    exec(code, values)
    return values


class ShareCardTest(unittest.TestCase):
    def test_keep_name_and_book_for_every_language_when_fonts_missing(self):
        main = next(n for n in TREE.body if isinstance(n, ast.FunctionDef) and n.name == "main")
        keep_files = next(n for n in main.body if isinstance(n, ast.For)
                          and isinstance(n.target, ast.Name) and n.target.id == "f")
        with tempfile.TemporaryDirectory() as tmp:
            assets = Path(tmp)
            translated = ("en", "ja", "ru", "es", "fr")
            cards = {stem + suffix + ".jpg" for stem in ("og", "og-book")
                     for suffix in [""] + ["-" + lang for lang in translated]}
            for card in cards:
                (assets / card).write_bytes(card.encode())
            saved = run_nodes([keep_files], ASSETS=assets, TR=translated, keep={})["keep"]
            self.assertEqual(set(saved), cards)
            for card in cards:
                self.assertEqual(saved[card], card.encode())

    def test_empty_photo_list_uses_name_card_for_photo_and_video(self):
        import shutil
        make = next(n for n in TREE.body if isinstance(n, ast.FunctionDef) and n.name == "make_og_pages")
        with tempfile.TemporaryDirectory() as tmp:
            assets = Path(tmp)
            langs = ("ko", "en", "ja", "ru", "es", "fr")
            keep = {}
            for lang in langs:
                suffix = "" if lang == "ko" else "-" + lang
                (assets / f"og{suffix}.jpg").write_bytes(lang.encode())
                keep[f"og-guestbook{suffix}.jpg"] = b"guestbook"
            ns = run_nodes([make], ASSETS=assets, LANGS=langs, TR=langs[1:], shutil=shutil,
                           OG_PAGES=("photo", "video", "guestbook"), load=lambda _: {},
                           ui_lang=lambda *_: {})
            ns["make_og_pages"]({"base_url": "https://example.invalid"}, {"items": []}, {}, keep)
            for lang in langs:
                suffix = "" if lang == "ko" else "-" + lang
                for page in ("photo", "video", "guestbook"):
                    image = assets / f"og-{page}{suffix}.jpg"
                    self.assertEqual(image.read_bytes(), b"guestbook" if page == "guestbook" else lang.encode())
