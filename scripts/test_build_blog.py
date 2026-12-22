"""Unit tests for build_blog.py. Run: python -m unittest discover -s scripts"""

import copy
import io
import json
import logging
import re
import sys
import tempfile
import unittest
import urllib.error
import xml.etree.ElementTree as ET
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_blog as bb  # noqa: E402

PATH = "/blog/a-post"
EVIL = "</script><script>alert(1)</script>"
RAW = {
    "slug": "a-post",
    "title": {"rendered": "Tom &#038; Jerry&#8217;s"},
    "content": {"rendered": "<h2>One</h2><p>text</p><h3>Two &amp; three</h3>", "protected": False},
    "excerpt": {"rendered": "<p>Short &#8220;excerpt&#8221;</p>\n"},
    "date": "2026-10-12T12:43:30",
    "date_gmt": "2026-10-12T12:43:30",
    "modified": "2026-11-26T08:16:14",
    "modified_gmt": "2026-11-26T08:16:14",
    "categories": [37],
    "_embedded": {
        "wp:featuredmedia": [{
            "source_url": "https://codevelop.us/x.png", "alt_text": "",
            "media_details": {"width": 1536, "height": 1024},
        }],
        "wp:term": [[{"name": "Rethinkingweb"}]],
    },
}


def raw_post(**changes):
    return {**copy.deepcopy(RAW), **changes}


def raw_posts(count):
    return [raw_post(slug=f"post-{i}") for i in range(count)]


def sanitise(markup):
    return bb.process_content(markup, PATH)[0]


def json_ld_blocks(page):
    return [json.loads(block) for block in
            re.findall(r'<script type="application/ld\+json">(.*?)</script>', page, re.S)]


class SlugTests(unittest.TestCase):
    def test_validation(self):
        for slug in ("a", "a-b-2", "x" * 200):
            self.assertTrue(bb.is_valid_slug(slug), slug)
        for slug in ("", "-a", "a-", "a--b", "A", "a_b", "../index", "a/b", "a\\b", "a.html",
                     "a\n", "%2e%2e", "é", "x" * 201, None, 5):
            self.assertFalse(bb.is_valid_slug(slug), slug)

    def test_path_containment(self):
        root = Path(tempfile.gettempdir()).resolve() / "blog"
        self.assertEqual(bb.post_file(root, "ok").name, "ok.html")
        for slug in ("../index", "..", "/etc/x", "C:\\x"):
            with self.assertRaises(bb.BuildError):
                bb.post_file(root, slug)

    def test_unsafe_slug_is_skipped(self):
        self.assertIsNone(bb.parse_post(raw_post(slug="../index")))

    def test_other_category_is_skipped(self):
        self.assertIsNone(bb.parse_post(raw_post(categories=[1])))


class EscapingTests(unittest.TestCase):
    def test_json_ld_cannot_break_out(self):
        out = bb.json_ld({"x": EVIL + "&\u2028\u2029"})
        self.assertEqual(out.count("</script>"), 1)
        self.assertNotIn("\u2028", out)
        self.assertEqual(json_ld_blocks(out)[0]["x"], EVIL + "&\u2028\u2029")

    def test_script_payload_in_every_text_field(self):
        encoded = '&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;" onerror="x'
        raw = raw_post(title={"rendered": encoded}, excerpt={"rendered": encoded})
        raw["_embedded"]["wp:term"][0][0]["name"] = encoded
        raw["_embedded"]["wp:featuredmedia"][0]["alt_text"] = encoded
        post = bb.parse_post(raw)
        self.assertIn(EVIL, post.title)
        template = bb.read_text(bb.REPO_ROOT / "blog-post.html")
        for page in (bb.render_post(template, post), bb.render_card(post)):
            self.assertNotIn("<script>alert", page)
            self.assertNotIn('" onerror="', page)
        self.assertEqual(json_ld_blocks(bb.render_post(template, post))[0]["headline"], post.title)


class SanitiserTests(unittest.TestCase):
    def test_dangerous_markup_is_removed(self):
        cases = {
            "<p>a<script>alert(1)</script>b</p>": "<p>ab</p>",
            "<style>p{}</style><p>x</p>": "<p>x</p>",
            "<object><p>x</p></object>y": "y",
            "<embed src=x>y": "y",
            "<form><input name=a>q</form>y": "y",
            "<svg><svg></svg><a>x</a></svg>y": "y",
            '<iframe src="https://evil.example/"></iframe>y': "y",
            '<iframe src="https://youtube.com.evil.example/"></iframe>y': "y",
            '<iframe srcdoc="<b>x"></iframe>y': "y",
            '<a href="javascript:alert(1)">x</a>': "<a>x</a>",
            '<a href=" JaVa\tScript&#58;alert(1)">x</a>': "<a>x</a>",
            '<a href="data:text/html,x">x</a>': "<a>x</a>",
            '<img src="data:image/svg+xml;base64,AAAA">': "<img>",
            '<img src="https://a.b/c.png" onerror="alert(1)">': '<img src="https://a.b/c.png">',
            '<p style="background:url(x);position:fixed;color:red">x</p>':
                '<p style="color:red">x</p>',
            "<!-- c --><unknown>x</unknown>": "x",
        }
        for markup, expected in cases.items():
            with self.subTest(markup):
                self.assertEqual(sanitise(markup), expected)

    def test_formatting_is_kept(self):
        for markup in (
            '<figure class="wp-block-table"><table><tbody><tr><td colspan="2">x</td></tr></tbody>'
            "</table><figcaption>c</figcaption></figure>",
            "<pre><code>a &lt; b &amp;&amp; c</code></pre>",
            '<iframe src="https://www.youtube.com/embed/x" allowfullscreen></iframe>',
            '<img src="data:image/png;base64,AAAA" alt="a &quot;b&quot;">',
        ):
            with self.subTest(markup):
                self.assertEqual(sanitise(markup), markup)

    def test_output_is_balanced(self):
        self.assertEqual(sanitise("</div></article><p>a<p>b<strong>c"),
                         "<p>a</p><p>b<strong>c</strong></p>")

    def test_blank_target_rel(self):
        self.assertEqual(
            sanitise('<a href="https://x.example/" target="_blank" rel="nofollow noopener">x</a>'),
            '<a href="https://x.example/" target="_blank" rel="nofollow noopener noreferrer">x</a>')

    def test_wordpress_images_become_absolute_https(self):
        self.assertEqual(sanitise('<img src="/a.png" srcset="http://codevelop.us/b.png 300w">'),
                         '<img src="https://codevelop.us/a.png" '
                         'srcset="https://codevelop.us/b.png 300w">')


class HelperTests(unittest.TestCase):
    def test_excerpt(self):
        self.assertEqual(bb.plain_text("<p>It&#8217;s\n <b>ok</b></p>"), "It’s ok")
        self.assertEqual(bb.truncate("abc", 3), "abc")
        self.assertEqual(bb.truncate("ab cdef", 4), "ab…")
        self.assertLessEqual(len(bb.truncate("word " * 99, 155)), 155)

    def test_read_time(self):
        for words, minutes in ((0, 1), (299, 1), (300, 2), (500, 3)):
            self.assertEqual(bb.read_time("<p>" + "w " * words + "</p>"), minutes)

    def test_format_date(self):
        self.assertEqual(bb.format_date("2026-01-07T09:13:44"), "Jan 7, 2026")

    def test_toc(self):
        content, headings = bb.process_content(
            '<h2 class="c"><strong>What&#8217;s New?</strong></h2><h3>A &amp; B</h3><h2></h2>', PATH)
        self.assertIn('<h2 id="rw-toc-0-whats-new" class="c"><strong>', content)
        self.assertIn('<h3 id="rw-toc-1-a-b">A &amp; B</h3>', content)
        toc = bb.render_toc(headings, PATH)
        self.assertIn(f'href="{PATH}#rw-toc-0-whats-new" class="rw-toc-link rw-toc-link--h2"', toc)
        self.assertIn(">A &amp; B</a>", toc)
        self.assertEqual(toc.count("<a "), 2)  # the empty heading is not listed
        self.assertEqual(bb.render_toc([], PATH), "")

    def test_fragment_links_follow_renamed_headings(self):
        self.assertIn(f'<a href="{PATH}#rw-toc-0-faq">',
                      sanitise('<a href="#old">x</a><h2 id="old">FAQ</h2>'))


class ParseTests(unittest.TestCase):
    def test_yoast_description_is_preferred(self):
        self.assertEqual(bb.parse_post(raw_post()).description, "Short “excerpt”")
        post = bb.parse_post(raw_post(yoast_head_json={"description": "SEO"}))
        self.assertEqual(post.description, "SEO")

    def test_missing_image_uses_placeholder(self):
        raw = raw_post()
        del raw["_embedded"]["wp:featuredmedia"]
        post = bb.parse_post(raw)
        self.assertIsNone(post.image)
        self.assertIn(bb.PLACEHOLDER_IMAGE, bb.render_card(post))
        self.assertTrue((bb.REPO_ROOT / bb.PLACEHOLDER_IMAGE.lstrip("/")).is_file())

    def test_bad_shapes_abort(self):
        for raw in ([], "x", raw_post(title=None), raw_post(date="soon")):
            with self.subTest(raw=raw), self.assertRaises(bb.BuildError):
                bb.parse_post(raw)

    def test_order_does_not_depend_on_the_api(self):
        posts = raw_posts(3) + [raw_post(slug="newer", date="2026-12-01T00:00:00")]
        slugs = [post.slug for post in bb.parse_posts(posts)]
        self.assertEqual(slugs, ["newer", "post-0", "post-1", "post-2"])
        self.assertEqual(slugs, [post.slug for post in bb.parse_posts(posts[::-1])])


class SitemapTests(unittest.TestCase):
    BASE = ('<?xml version="1.0" encoding="UTF-8"?>\n'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
            "  <url>\n    <loc>https://www.rethinkingweb.com/about</loc>\n"
            "    <priority>0.8</priority>\n  </url>\n"
            "  <url>\n    <loc>https://www.rethinkingweb.com/blog</loc>\n"
            "    <priority>0.7</priority>\n  </url>\n\n</urlset>")

    def test_only_the_block_and_blog_lastmod_change(self):
        first = bb.render_sitemap(self.BASE, bb.parse_posts(raw_posts(2)))
        self.assertEqual(first, bb.render_sitemap(first, bb.parse_posts(raw_posts(2))))
        second = bb.render_sitemap(first, bb.parse_posts(raw_posts(1)))
        self.assertIn("/blog/post-1<", first)
        self.assertNotIn("/blog/post-1<", second)
        self.assertIn("/blog</loc>\n    <lastmod>2026-11-26</lastmod>\n    <priority>0.7", second)
        self.assertIn(self.BASE.split("</url>")[0], second)
        self.assertEqual(len(ET.fromstring(second.encode())), 3)


class FetchTests(unittest.TestCase):
    def test_host_allowlist(self):
        for url in ("http://codevelop.us/", "https://codevelop.us.evil.example/", "file:///etc/x"):
            with self.assertRaises(bb.BuildError):
                bb.check_api_url(url)

    def run_fetch(self, *effects):
        opener = mock.Mock()
        opener.open.side_effect = effects
        with mock.patch.object(bb.urllib.request, "build_opener", return_value=opener), \
                mock.patch.object(bb.time, "sleep"):
            try:
                return bb.fetch_json(bb.API_BASE), opener.open.call_count
            except bb.BuildError as err:
                return err, opener.open.call_count

    @staticmethod
    def http_error(code):
        return urllib.error.HTTPError(bb.API_BASE, code, "x", {}, io.BytesIO())

    @staticmethod
    def response(body):
        response = mock.MagicMock(status=200, headers={})
        response.__enter__.return_value = response
        response.read.return_value = body
        return response

    def test_retries_then_succeeds(self):
        result, calls = self.run_fetch(self.http_error(503), TimeoutError(), self.response(b"[]"))
        self.assertEqual((result, calls), (([], {}), 3))

    def test_gives_up(self):
        for effects, expected in (([self.http_error(429)] * 3, 3), ([self.http_error(404)], 1),
                                  ([self.response(b"<html>")], 1)):
            result, calls = self.run_fetch(*effects)
            self.assertIsInstance(result, bb.BuildError)
            self.assertEqual(calls, expected)

    def test_incomplete_list_aborts(self):
        headers = {"X-WP-Total": "5", "X-WP-TotalPages": "1"}
        with mock.patch.object(bb, "fetch_json", return_value=(raw_posts(4), headers)), \
                self.assertRaises(bb.BuildError):
            bb.fetch_raw_posts()

    def test_pagination(self):
        headers = {"X-WP-Total": "3", "X-WP-TotalPages": "2"}
        pages = [(raw_posts(2), headers), (raw_posts(1), headers)]
        with mock.patch.object(bb, "fetch_json", side_effect=pages) as fetch:
            self.assertEqual(len(bb.fetch_raw_posts()), 3)
        self.assertIn("&page=2&", fetch.call_args.args[0])


class EndToEndTests(unittest.TestCase):
    """Runs main() against a throwaway copy of the templates."""

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for name in ("blog.html", "blog-post.html", "sitemap.xml"):
            (self.root / name).write_bytes((bb.REPO_ROOT / name).read_bytes())
        logging.disable(logging.CRITICAL)
        self.addCleanup(logging.disable, logging.NOTSET)

    def run_main(self, posts, *args):
        source = {"side_effect": posts} if isinstance(posts, Exception) else {"return_value": posts}
        with mock.patch.object(bb, "REPO_ROOT", self.root), \
                mock.patch.object(bb, "fetch_raw_posts", **source):
            return bb.main(list(args))

    def snapshot(self):
        return {str(path.relative_to(self.root)): (path.read_bytes(), path.stat().st_mtime_ns)
                for path in self.root.rglob("*") if path.is_file()}

    def test_second_run_changes_nothing(self):
        self.assertEqual(self.run_main(raw_posts(3)), 0)
        before = self.snapshot()
        self.assertEqual(self.run_main(raw_posts(3)), 0)
        self.assertEqual(self.snapshot(), before)
        self.assertEqual(self.run_main(raw_posts(3), "--check"), 0)
        self.assertEqual(self.run_main(raw_posts(4), "--check"), bb.EXIT_DIFFERS)
        self.assertEqual(self.snapshot(), before)

    def test_page_metadata(self):
        self.run_main([raw_post()])
        page = (self.root / "blog/a-post.html").read_text(encoding="utf-8")
        self.assertEqual(re.findall(r'rel="canonical" href="([^"]*)"', page),
                         [f"{bb.SITE}/blog/a-post"])
        self.assertEqual(page.count("<title>"), 1)
        self.assertEqual(page.count("<h1"), 1)
        self.assertNotIn("noindex", page)
        self.assertNotIn("js/blog-post.js", page)
        self.assertEqual([block["@type"] for block in json_ld_blocks(page)],
                         ["BlogPosting", "BreadcrumbList", "Organization"])

    def test_failures_write_nothing(self):
        self.run_main(raw_posts(4))
        before = self.snapshot()
        for posts in (bb.BuildError("down"), [], raw_posts(1), [{"slug": "x"}],
                      raw_posts(4) + [raw_post(slug="new", title={})]):
            self.assertEqual(self.run_main(posts), bb.EXIT_ERROR)
            self.assertEqual(self.snapshot(), before)

    def test_only_manifest_files_are_deleted(self):
        self.run_main(raw_posts(4))
        manual = self.root / "blog/manual.html"
        manual.write_text("mine")
        self.assertEqual(self.run_main(raw_posts(3)), 0)
        self.assertFalse((self.root / "blog/post-3.html").exists())
        self.assertTrue((self.root / "blog/post-2.html").exists())
        self.assertTrue(manual.exists())

    def test_tampered_manifest_is_rejected(self):
        self.run_main(raw_posts(2))
        (self.root / "blog/.manifest.json").write_text('{"posts": ["../index"]}')
        self.assertEqual(self.run_main(raw_posts(2)), bb.EXIT_ERROR)

    def test_out_leaves_the_repo_alone(self):
        before = self.snapshot()
        with tempfile.TemporaryDirectory() as out:
            self.assertEqual(self.run_main(raw_posts(2), "--out", out), 0)
            self.assertTrue((Path(out) / "blog/post-1.html").is_file())
            self.assertTrue((Path(out) / "blog.html").is_file())
        self.assertEqual(self.snapshot(), before)


if __name__ == "__main__":
    unittest.main()
