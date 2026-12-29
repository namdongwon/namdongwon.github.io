"""가상 영상으로 build.py의 메뉴·검색·메타 분기를 대조한다."""
import ast
import html
import unittest
from pathlib import Path


SOURCE = Path(__file__).resolve().parents[1] / "build.py"
TREE = ast.parse(SOURCE.read_text(encoding="utf-8"))


def function(body, name):
    return next(n for n in body if isinstance(n, ast.FunctionDef) and n.name == name)


RENDER = function(TREE.body, "render").body


def run_nodes(nodes, **values):
    code = compile(ast.Module(body=nodes, type_ignores=[]), str(SOURCE), "exec")
    exec(code, values)
    return values


class VideoLinksTest(unittest.TestCase):
    def test_search_only_links_to_rendered_chapters(self):
        search = next(n for n in RENDER if isinstance(n, ast.If)
                      and any(isinstance(x, ast.Constant) and x.value == "#v-stills"
                              for x in ast.walk(n)))
        for detail in (False, True):
            with self.subTest(detail=detail):
                upcoming = {"title": "sample", "stills": ["one.jpg"], "thumb": "thumb.jpg"}
                videos = {"upcoming": upcoming, "items": [] if detail else [{"title": "published"}]}
                ix = {"video": []}
                run_nodes([search], ix=ix, up_=upcoming, V=videos, lang="ko", html=html,
                          vx_sec='<section id="v-stills"></section><section id="v-credits"></section>' if detail else "",
                          a_="assets/img/", sr_th={"video": ("assets/img/next.jpg", "", "")},
                          tg={"video": "video"}, t=lambda key, **kw: "1|2|3|4")
                self.assertEqual([row[3] for row in ix["video"]], ["#v-stills", "#v-credits"] if detail else [])

    def test_thumbnail_refs_follow_the_file_writer(self):
        page = function(RENDER, "page").body
        meta = next(n for n in page if isinstance(n, ast.If) and "VideoObject" in ast.unparse(n))
        writer = next(n for n in function(TREE.body, "main").body if isinstance(n, ast.If)
                      and "img/next.jpg" in ast.unparse(n))
        search = next(n for n in RENDER if isinstance(n, ast.Assign)
                      and ast.unparse(n.targets[0]) == "sr_th")
        for published in (False, True):
            for thumb in ("", "thumb.jpg"):
                with self.subTest(published=published, thumb=thumb):
                    up = {"title": "sample", "thumb": thumb, "credit": "test"}
                    videos = {"upcoming": up, "items": [{"title": "published"}] if published else []}
                    outputs = []
                    run_nodes([writer], videos=videos, up=up, CONTENT=Path("input"), ASSETS=Path("assets"),
                              save_jpg=lambda src, dst, *a, **kw: outputs.append(str(dst)))
                    ns = run_nodes([function(RENDER, "mm_vid"), search, meta], html=html, e=html.escape,
                                   P="", V=videos, videos=videos, up_raw=up, lang="ko", L={"kinds": {}},
                                   ch={"name": "test"}, S={"name": "sample"}, site={}, k="video",
                                   wall_first=[], mu_cover="", sr_d=lambda *a: "", rc_t=lambda *a: "",
                                   marked=lambda k, title, lang: title, mhref=str, t=lambda *a, **kw: "",
                                   page_soon=lambda *a: False, base="https://example.invalid",
                                   image_ld=lambda url, *a: url, pld=[])
                    expected = "assets/img/next.jpg" in outputs
                    if not published:
                        menu = ns["mm_vid"]("video", {"hero": {"href": "#video"}})
                        self.assertIn("sample", menu)
                        self.assertEqual('data-src="assets/img/next.jpg"' in menu, expected)
                    self.assertEqual("https://example.invalid/assets/img/next.jpg" in ns["pld"], expected)
                    self.assertEqual(ns["sr_th"]["video"][0] == "assets/img/next.jpg", expected)

    def test_detail_with_stills_without_thumb(self):
        search = next(n for n in RENDER if isinstance(n, ast.If) and "#v-stills" in ast.unparse(n))
        ns = run_nodes([search], ix={"video": []}, up_={"title": "sample", "stills": ["1.jpg"]},
                       lang="ko", html=html, vx_sec="detail", a_="assets/img/", sr_th={"video": ("", "", "")},
                       tg={"video": "video"}, t=lambda key, **kw: "1|2|3|4")
        self.assertEqual([row[5][0] for row in ns["ix"]["video"]], ["", ""])

    def test_menu_card_skips_thumbnail_that_is_not_written(self):
        mimg = function(RENDER, "mimg")
        writer = next(n for n in function(TREE.body, "main").body if isinstance(n, ast.If)
                      and "img/next.jpg" in ast.unparse(n))
        for published in (False, True):
            for thumb in ("", "thumb.jpg"):
                with self.subTest(published=published, thumb=thumb):
                    up = {"thumb": thumb}
                    videos = {"upcoming": up, "items": [{"title": "published"}] if published else []}
                    outputs = []
                    run_nodes([writer], videos=videos, up=up, CONTENT=Path("input"), ASSETS=Path("assets"),
                              save_jpg=lambda src, dst, *a, **kw: outputs.append(str(dst)))
                    ns = run_nodes([mimg], videos=videos, P="", Path=Path, walls=[], mu_cover="")
                    self.assertEqual(ns["mimg"]("img/next.jpg") is not None, "assets/img/next.jpg" in outputs)
