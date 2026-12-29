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
                          a_="assets/img/", tg={"video": "video"}, t=lambda key, **kw: "1|2|3|4")
                self.assertEqual([row[3] for row in ix["video"]], ["#v-stills", "#v-credits"] if detail else [])
