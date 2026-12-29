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

    def test_long_word_fits_share_card_column_without_losing_letters(self):
        import unicodedata

        class Measure:
            def textlength(self, s, font):
                return sum(0 if unicodedata.combining(c) else font for c in s)

        funcs = [n for n in TREE.body if isinstance(n, ast.FunctionDef) and n.name == "_wrap"]
        wrap = run_nodes(funcs, unicodedata=unicodedata)["_wrap"]
        d = Measure()
        # 1200 폭에서 영상 그림 480과 좌우 여백·사이 간격을 뺀 실제 글 칸
        room = 1200 - 480 - 110 - 100 - 48
        for text in ["가" * 32, "one " + "a" * 29, ("e\u0301" * 20) + " two"]:
            with self.subTest(text=text):
                lines = wrap(d, text, 30, room)
                self.assertLessEqual(max(d.textlength(s, 30) for s in lines), room)
                self.assertLessEqual(len(lines), 3)
                self.assertEqual("".join(lines).replace(" ", ""), text.replace(" ", ""))
                self.assertTrue(all(s and not unicodedata.combining(s[0]) for s in lines))
        self.assertEqual(wrap(d, "one two three", 1, 7), ["one two", "three"])

    def test_tagline_stays_clear_of_cover_and_address(self):
        import unicodedata
        from types import SimpleNamespace
        from unittest.mock import MagicMock

        funcs = [n for n in TREE.body if isinstance(n, ast.FunctionDef)
                 and n.name in {"_wrap", "_wrap_ja", "make_og"}]
        draw, image, ops = MagicMock(), MagicMock(), MagicMock()
        draw.textlength.side_effect = lambda s, font: len(s) * 30
        ops.exif_transpose.return_value.convert.return_value.resize.return_value.width = 360
        face = SimpleNamespace(getlength=lambda s: 60)
        ns = run_nodes(funcs, Image=image, ImageOps=ops, ImageDraw=SimpleNamespace(Draw=lambda _: draw),
                       ASSETS=Path("."), TR=("en", "ja", "ru", "es", "fr"), NO_HEAD="、。",
                       font=lambda *a: face, vfont=lambda *a: face, unicodedata=unicodedata)
        fonts = dict.fromkeys(["BonMyeongjoKR-Bold.ttf", "BonMyeongjoKR-Regular.ttf", "SourceHanSerifJP-Bold.otf",
                               "SourceHanSerifJP-Regular.otf", "Pretendard-Light.otf", "PretendardJP-Light.otf", "NR"])
        for lang in ("ko", *ns["TR"]):
            with self.subTest(lang=lang):
                draw.reset_mock()
                site = {"name": "sample", "base_url": "https://example.invalid", "tagline": "abc " * 40}
                ns["make_og"](site, None, fonts, lang)
                lines = draw.text.call_args_list[1:-1]
                self.assertGreater(len(lines), 0)
                for call in lines:
                    (x, y), text = call.args
                    self.assertLessEqual(x + draw.textlength(text, face), 1200 - 110 - 360 - 48)
                    self.assertLessEqual(y + 40, 540)

    def test_explicit_line_breaks_are_measured_separately(self):
        import unicodedata
        from PIL import Image, ImageDraw, ImageFont

        funcs = [n for n in TREE.body if isinstance(n, ast.FunctionDef)
                 and n.name in {"_wrap", "_wrap_ja"}]
        ns = run_nodes(funcs, unicodedata=unicodedata, NO_HEAD="、。")
        d, face = ImageDraw.Draw(Image.new("L", (1, 1))), ImageFont.load_default()
        for name in ("_wrap", "_wrap_ja"):
            with self.subTest(name=name):
                lines = ns[name](d, "first\r\nsecond\nthird", face, 462)
                self.assertEqual(lines, ["first", "second", "third"])
