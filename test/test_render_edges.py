"""실제 원고·글꼴 없이 임시 폴더에서 공개 페이지 생성 함수를 시험한다."""
import ast
import html
import json
import re
import sys
import unittest
from collections import defaultdict
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image


SOURCE = Path(__file__).resolve().parents[1] / "build.py"
TREE = ast.parse(SOURCE.read_text(encoding="utf-8"))
# 모듈을 가져올 때의 시집 폴더 탐색과 외부 파일 읽기, 글꼴 도구만 건너뛴다.
CODE = compile(ast.Module(body=[
    n for n in TREE.body
    if not (isinstance(n, ast.ImportFrom) and n.module == "fontTools")
    and not (isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "")
             in {"POEM_DIR", "KYOBO_SVG", "PAGE_SHARE_JS"})
], type_ignores=[]), str(SOURCE), "exec")


def labels(ui, lang):
    words = defaultdict(lambda: "label", nav=list("ABCDEFGH"), kinds={}, photo_alt="photo {n}",
                        js=defaultdict(lambda: "control"), pgno="{book}", cover_alt="cover {book}",
                        photo_scene_view="{n} {scene}")
    words.update({key: "|".join(map(str, range(10))) for key in
                  ("theme_opts", "pointer_opts", "ficon_names", "search_tags", "search_sec_where", "search_sec_keys")})
    return words


def search_links(page):
    index = re.search(r'<script id="sidx" type="application/json">(.*?)</script>', page, re.S)
    return [row[3] for row in json.loads(index[1])]


class RenderTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.content = self.root / "content"
        self.content.mkdir()
        self.code = dict(__file__=str(self.root / "build.py"), __name__="fixture",
                         POEM_DIR=self.root, KYOBO_SVG="<svg></svg>", PAGE_SHARE_JS="")
        exec(CODE, self.code)
        self.menu = {"panes": {}}
        self.data = {"ui.json": {"og_locale": {lg: lg for lg in self.code["LANGS"]}},
                     "palette.json": {"glyphs": [], "total": 0}, "menu.json": self.menu}
        self.code.update(load=self.data.__getitem__, ui_lang=labels, build_day=lambda: date(2026, 1, 1))
        Image.new("RGB", (24, 32)).save(self.content / "sample.jpg")
        self.book = dict(title="title", title_lines=["title"], display={"big": ["a"], "small": ["b"]},
                         spec="100쪽 · publisher", published="2025-01-01", intro={"text": "intro"},
                         cover="sample.jpg", spine="sample.jpg", buy_url="https://store.invalid/",
                         buy_label="buy", store="store", colophon=[], toc=dict(label="toc", parts=[], tail=[]))
        self.site = dict(name="sample", logo="test", base_url="https://sample.invalid", copyright="test",
                         bio="bio", tagline="short", description="desc", book=self.book,
                         en={"name": "name", "book": {"title": "book"}},
                         poem=dict(title="example", file="sample.txt", pages="3"),
                         contact={"formspree_id": ""}, channel=dict(name="channel", link="video", desc="sample"),
                         links=[dict(name=k, id=k, url="https://sample.invalid/" + k) for k in ("video", "instagram")],
                         **{k: {"items": []} for k in self.code["TABLES"]})
        self.photos = {"items": [], "account": {}}
        self.videos = {"items": [], "upcoming": {"title": "Title", "kind": "영화", "creator": "test"}}

    def render(self, lang="ko"):
        return self.code["render"](self.site, "", self.videos, self.photos, lang)

    def test_empty_upcoming_uses_waiting_panel(self):
        for row in (None, {}, {"thumb": "sample.jpg"}, {"title": "Title & news"}):
            with self.subTest(row=row):
                self.videos["upcoming"] = row
                page = self.render()["video"]
                if row and row.get("title"):
                    self.assertIn('<cite>Title &amp; news</cite>', page)
                else:
                    self.assertIn('class="big soon"', page)
                    self.assertNotIn('class="vt"', page)
                self.assertNotIn('src="../assets/img/next.jpg"', page)

    def test_missing_published_list_matches_empty_list(self):
        self.menu["panes"]["video"] = {"cards": [{"n": "sample", "href": "#video", "img": "img/next.jpg"}]}
        self.videos["upcoming"]["thumb"] = "sample.jpg"
        with_list = self.render()
        del self.videos["items"]
        with self.subTest(place="menu"):
            self.assertEqual(self.render(), with_list)
        writer = next(n for n in next(f for f in TREE.body if getattr(f, "name", "") == "main").body
                      if isinstance(n, ast.If) and "img/next.jpg" in ast.unparse(n))
        self.code.update(videos=self.videos, up=self.videos["upcoming"])
        with self.subTest(place="image"):
            exec(compile(ast.Module(body=[writer], type_ignores=[]), str(SOURCE), "exec"), self.code)
            self.assertTrue((self.root / "docs/assets/img/next.jpg").is_file())

    def test_empty_contents_menu_and_first_six_titles(self):
        card = {"n": "contents", "fit": "tc", "lines": "@toc6", "href": "#toc"}
        self.menu["panes"]["book"] = {"cards": [card]}
        for count in (0, 8):
            with self.subTest(count=count):
                rows = [dict(title=f"entry{i}", page=str(i + 1)) for i in range(count)]
                self.book["toc"]["parts"] = [dict(name="first", items=rows)] if count else []
                menu = re.search(r'class="mm-ph mm-tc">(.*?)</span>', self.render()[""])[1]
                self.assertEqual(menu, "".join(f"<i>{r['title']}</i>" for r in rows[:6]))

    def test_book_cover_region_uses_the_heading_after_the_drawings(self):
        self.code["story_sizes"] = lambda: [(1320, 980)] * 7
        words = labels({}, "ko")
        words.update(story_label="drawings", story_alt="one|two|three|four|five|six|seven")
        self.code["ui_lang"] = lambda ui, lang: words
        doc = self.render()["book"]
        main = re.search(r"<main\b[^>]*>(.*?)</main>", doc, re.S)[1]
        drawings, cover = main.split('<section id="home"', 1)
        self.assertIn('aria-label="drawings"', drawings)
        self.assertEqual(re.findall(r'<img [^>]*alt="([^"]+)"', drawings),
                         ["one", "two", "three", "four", "five", "six", "seven"])
        self.assertEqual(len(re.findall(r"<h1\b", main)), 1)
        heading = re.search(r'<h1\b[^>]* id="([^"]+)"', cover)
        self.assertIsNotNone(heading)
        self.assertIn(f'aria-labelledby="{heading[1]}"', cover.split(">", 1)[0])

    def test_book_metadata_without_a_page_count(self):
        cases = [("", None), ("publisher", None), ("120쪽 · publisher", 120)]
        limit = getattr(sys, "get_int_max_str_digits", lambda: 0)()
        if limit:
            cases.append(("9" * (limit + 1) + "쪽 · publisher", None))
        for spec, count in cases:
            with self.subTest(spec=spec[:24]):
                self.book["spec"] = spec
                doc = self.render()["book"]
                data = json.loads(re.search(r'<script type="application/ld\+json">(.*?)</script>', doc)[1])
                book = next(x for x in data["@graph"] if x["@type"] == "Book")
                if count is None:
                    self.assertNotIn("numberOfPages", book)
                else:
                    self.assertEqual(book["numberOfPages"], count)
                if spec:
                    self.assertEqual(book["publisher"]["name"], "publisher")
                else:
                    self.assertNotIn("publisher", book)

    def test_about_menu_works_with_fewer_than_three_visible_cards(self):
        cards = [dict(n=f"card{i}", href=f"#y{i}", show=False) for i in range(1, 4)]
        self.menu["panes"][""] = {"about": {"photo": "img/me.webp"}, "cards": cards}
        for count in range(4):
            with self.subTest(count=count):
                for i, card in enumerate(cards):
                    card["show"] = i < count
                page = self.render()[""]
                if count == 3:
                    self.assertIn('class="mm-ab"', page)
                else:
                    menu = re.search(r'class="mm-in" data-pg="" hidden>(.*?)</div>', page)[1]
                    self.assertEqual(re.findall(r"card\d", menu), [c["n"] for c in cards[:count]])

    def set_photo(self, **row):
        self.code["_PHOTO"].clear()
        self.code["_XSC"].clear()
        folder = self.content / "photos"
        folder.mkdir(exist_ok=True)
        Image.new("RGB", (24, 32)).save(folder / "pic.jpg")
        self.photos["items"] = [dict(file="pic.jpg", **row)]

    def test_optional_photo_caption_fields_can_be_absent(self):
        for art in ({}, {"title": "sample", "show": "show"}):
            with self.subTest(art=art):
                self.set_photo(art=art, where="", when="", credit="")
                expected = self.render()["photo"]
                self.set_photo(art=art)
                self.assertEqual(self.render()["photo"], expected)

    def test_photo_with_only_venue_still_has_a_name(self):
        for where, expected in [("", "photo 1"), ("place", "place")]:
            with self.subTest(where=where):
                self.set_photo(art={"venue": "hall"}, where=where, when="", credit="")
                page = self.render()["photo"]
                self.assertEqual(re.search(r'id="mp-name"[^>]*>([^<]*)', page)[1], expected)
                self.assertEqual(re.search(r'data-mp-name="([^"]*)"', page)[1], expected)
                self.assertEqual(re.search(r'class="pop wt [^>]*aria-label="([^"]*)"', page)[1],
                                 expected + " — 1 / 1")

    def test_music_waiting_page_has_no_unreachable_track_results(self):
        (self.content / "music").mkdir()
        (self.content / "music" / "dummy").touch()
        (self.content / "music.json").touch()
        self.data["music.json"] = {"items": [dict(id="one", file="dummy", title="sample", dur=42)]}
        for waiting in (False, True):
            with self.subTest(waiting=waiting):
                self.site["soon"] = {"music": waiting}
                pages = self.render()
                self.assertEqual('id="mu1"' in pages["music"], not waiting)
                for page in pages.values():
                    links = search_links(page)
                    self.assertTrue(any(link.endswith(("music/", "#music")) for link in links))
                    self.assertEqual(any(link.endswith("#mu1") for link in links), not waiting)

    def test_contact_index_skips_questions_not_rendered_on_page(self):
        self.site["contact"]["faq"] = [dict(q="old question", a="old answer")]
        pages = self.render()
        self.assertNotIn('id="fq1"', pages["contact"])
        for page in pages.values():
            links = search_links(page)
            self.assertTrue(any(link.endswith(("contact/", "#contact")) for link in links))
            self.assertFalse(any(link.endswith("#fq1") for link in links))

    def write_images(self):
        main = next(n for n in TREE.body if getattr(n, "name", "") == "main")
        writers = [n for n in main.body if isinstance(n, (ast.For, ast.If))
                   and any(path in ast.unparse(n) for path in ("img/photos/thumb", "img/end.jpg"))]
        self.assertEqual(len(writers), 2)
        self.code.update(photos=self.photos)
        (self.code["ASSETS"] / "img/photos").mkdir(parents=True, exist_ok=True)
        exec(compile(ast.Module(body=writers, type_ignores=[]), str(SOURCE), "exec"), self.code)

    def test_panorama_never_shrinks_to_zero_height(self):
        self.set_photo()
        pic = self.content / "photos/pic.jpg"
        (self.content / "img").mkdir()
        panorama = Image.new("RGB", (4096, 1))
        panorama.save(pic)
        panorama.save(self.content / "img/end.jpg")
        with self.subTest(place="dimensions"):
            self.assertEqual(self.code["out_size"](pic, 480), (480, 1))
        with self.subTest(place="jpeg"):
            self.assertEqual(self.code["save_jpg"](pic, self.root / "thumb.jpg", 240), (240, 1))
        with self.subTest(place="photo"):
            self.render()
        with self.subTest(place="files"):
            self.write_images()
            for file in (self.code["ASSETS"] / "img").rglob("*.*"):
                with Image.open(file) as image:
                    self.assertEqual(image.height, 1)

    def check_sources(self, srcset, expected):
        advertised = []
        for option in srcset.split(", "):
            src, width = option.split()
            self.assertTrue(width.endswith("w"))
            with Image.open(self.root / "docs" / src.removeprefix("../")) as im:
                self.assertEqual(width, f"{im.width}w")
                advertised.append(im.width)
        self.assertEqual(advertised, expected)

    def test_strip_candidates_match_generated_files(self):
        for width in (270, 360, 420, 600):
            with self.subTest(width=width):
                self.set_photo()
                Image.new("RGB", (width, 180)).save(self.content / "photos/pic.jpg")
                page = self.render()["photo"]
                self.write_images()
                srcset = re.search(r'<source media="\(min-width: 768px\)" srcset="([^"]+)"', page)[1]
                self.check_sources(srcset, sorted({min(360, width), min(480, width)}))
                self.assertIn('class="xs-wave" alt="" loading="lazy"', page)

    def test_end_image_candidates_match_generated_files(self):
        (self.content / "img").mkdir()
        for width in (600, 800, 1200, 1800):
            with self.subTest(width=width):
                Image.new("RGB", (width, 400)).save(self.content / "img/end.jpg")
                page = self.render()[""]
                self.write_images()
                tag = re.search(r'<img src="assets/img/end-1536.webp"[^>]+>', page)[0]
                self.check_sources(re.search(r'srcset="([^"]+)"', tag)[1],
                                   sorted({min(800, width), min(1536, width)}))
                with Image.open(self.code["ASSETS"] / "img/end-1536.webp") as im:
                    self.assertIn(f'width="{im.width}" height="{im.height}"', tag)
                self.assertIn('loading="lazy"', tag)

    def test_blank_photo_description_uses_the_next_available_name(self):
        for art, where, expected in [({}, "  ", "photo 1"), ({"title": "piece"}, "place", "〈piece〉"),
                                     ({"title": "  ", "year": "  ", "artist": "artist"}, "place", "artist")]:
            with self.subTest(art=art):
                self.set_photo(alt=" \t ", art=art, where=where, when="", credit="")
                pages = self.render()
                self.assertEqual(re.search(r'<meta property="og:title" content="([^"]*)"', pages[""])[1],
                                 "sample — short")
                page = pages["photo"]
                self.assertEqual(re.search(r'id="mp-name"[^>]*>([^<]*)', page)[1], expected)
                self.assertEqual(re.search(r'data-mp-name="([^"]*)"', page)[1], expected)
                self.assertNotIn(" data-scene-alt=", page)

    def test_album_cover_description_is_escaped_once_in_each_language(self):
        (self.content / "poem_en.txt").touch()
        (self.content / "music").mkdir()
        (self.content / "music" / "dummy").touch()
        (self.content / "music.json").touch()
        album = dict(id="ab", title="title", cover="sample.jpg")
        self.data["music.json"] = {"items": [dict(id="one", file="dummy", title="track", dur=42, album="ab")],
                                   "albums": [album]}
        name = 'A & B "art" <example>'
        for lang, desc in [("ko", name), ("ko", {"ko": name}), ("en", {"en": name}), ("fr", {"en": name})]:
            with self.subTest(lang=lang, desc=desc):
                album["cover_alt"] = desc
                page = self.render(lang)["music"]
                alt = re.search(r'<img src="[^"]*/music/sample\.jpg" alt="([^"]*)"', page)[1]
                self.assertEqual(html.unescape(alt), name)

    def test_empty_upcoming_kind_in_video_menu_matches_missing_kind(self):
        self.menu["panes"]["video"] = dict(hero={"href": "#video"}, cards=[])
        upcoming = self.videos["upcoming"]
        del upcoming["kind"]
        expected = self.render()
        self.assertIn('class="mm-vh">〈Title〉', expected[""])
        upcoming["kind"] = "unknown"
        with self.assertRaises(ValueError):
            self.render()
        upcoming["kind"] = ""
        self.assertEqual(self.render(), expected)
