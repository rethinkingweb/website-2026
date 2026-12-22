#!/usr/bin/env python3
"""Pre-render the RethinkingWeb blog as static HTML.

Fetches every post of WordPress category 37 from codevelop.us and writes:

  blog.html            listing (only the region between the BLOG:GRID markers)
  blog/<slug>.html     one page per post, using blog-post.html as the template
  sitemap.xml          one <url> per post, inside the BLOG-POSTS markers
  blog/.manifest.json  slugs written by this script (the only files it may delete)

Everything is fetched, rendered and validated in memory first. If anything is
wrong the script exits non-zero without writing a single file.

Python standard library only. See scripts/README.md for usage.
"""

from __future__ import annotations

import argparse
import html
import http.client
import json
import logging
import os
import re
import sys
import tempfile
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlsplit

log = logging.getLogger("build_blog")

REPO_ROOT = Path(__file__).resolve().parent.parent

# --- Source -----------------------------------------------------------------
API_BASE = "https://codevelop.us/wp-json/wp/v2"
WP_ORIGIN = "https://codevelop.us/"
ALLOWED_API_HOSTS = frozenset({"codevelop.us"})
CATEGORY_ID = 37  # "Rethinkingweb"; must be passed or WordPress hides these posts
PER_PAGE = 100
MAX_PAGES = 50
TIMEOUT_SECONDS = 20
MAX_ATTEMPTS = 3
MAX_RESPONSE_BYTES = 30 * 1024 * 1024
USER_AGENT = "static-blog-builder/1.0"

# --- Site -------------------------------------------------------------------
SITE = "https://www.rethinkingweb.com"
SITE_HOSTS = frozenset({"www.rethinkingweb.com", "rethinkingweb.com"})
SITE_NAME = "RethinkingWeb"
LOGO_URL = f"{SITE}/images/rtw_logo.webp"
PLACEHOLDER_IMAGE = "/images/blog-placeholder.jpg"

SLUG_RE = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
MAX_SLUG_LENGTH = 200
MIN_KEEP_RATIO = 0.5  # anti-wipe guard
CARD_EXCERPT_LENGTH = 130
META_DESCRIPTION_LENGTH = 155

MANIFEST_NAME = ".manifest.json"

EXIT_DIFFERS = 1
EXIT_ERROR = 2


class BuildError(Exception):
    """Any problem that must abort the build before files are written."""


@dataclass(frozen=True)
class Image:
    """A featured image. Width and height are None when WordPress omits them."""

    url: str
    alt: str
    width: int | None = None
    height: int | None = None


@dataclass(frozen=True)
class Post:
    """A validated post. Text fields are plain text (not HTML-escaped)."""

    slug: str
    title: str
    category: str
    excerpt: str
    seo_description: str  # from Yoast when available, otherwise ""
    content: str  # raw, unsanitised HTML from WordPress
    image: Image | None
    date: str  # site-local ISO time, used for display and ordering
    published: str  # ISO time with UTC offset
    modified: str  # ISO time with UTC offset

    @property
    def path(self) -> str:
        return f"/blog/{self.slug}"

    @property
    def url(self) -> str:
        return SITE + self.path

    @property
    def description(self) -> str:
        return truncate(self.seo_description or self.excerpt, META_DESCRIPTION_LENGTH)


# ----------------------------------------------------------------------------
# Small pure helpers
# ----------------------------------------------------------------------------

def esc(value: object) -> str:
    """Escape a value for use in HTML text or a quoted attribute."""
    return html.escape(str(value), quote=True)


def is_valid_slug(slug: object) -> bool:
    """True for lowercase, hyphen-separated slugs of a sane length."""
    return (
        isinstance(slug, str)
        and len(slug) <= MAX_SLUG_LENGTH
        and SLUG_RE.fullmatch(slug) is not None
    )


def post_file(blog_dir: Path, slug: str) -> Path:
    """Return blog_dir/<slug>.html, refusing anything that escapes blog_dir."""
    if not is_valid_slug(slug):
        raise BuildError(f"unsafe slug: {slug!r}")
    root = blog_dir.resolve()
    target = (root / f"{slug}.html").resolve()
    if target.parent != root:
        raise BuildError(f"path for slug {slug!r} is outside {root}")
    return target


def plain_text(markup: str) -> str:
    """Strip tags, decode entities and collapse whitespace."""
    text = html.unescape(re.sub(r"<[^>]+>", "", markup))
    return re.sub(r"\s+", " ", text).strip()


def truncate(text: str, limit: int) -> str:
    """Shorten text to at most `limit` characters, including the ellipsis."""
    if len(text) <= limit:
        return text
    return text[: limit - 1].rstrip() + "…"


def format_date(iso: str) -> str:
    """'2026-10-12T12:43:30' -> 'Oct 12, 2026' (independent of the locale)."""
    months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
    d = datetime.fromisoformat(iso)
    return f"{months[d.month - 1]} {d.day}, {d.year}"


def read_time(markup: str) -> int:
    """Minutes to read at 200 words a minute, rounded like JS Math.round."""
    words = len(re.sub(r"<[^>]+>", " ", markup).split())
    return max(1, int(words / 200 + 0.5))


def heading_id(text: str, index: int) -> str:
    """Anchor id for the index-th heading (same scheme as the old JS page)."""
    base = re.sub(r"[^A-Za-z0-9_\s-]", "", text.lower().strip())
    base = re.sub(r"\s+", "-", base)[:60]
    return f"rw-toc-{index}" + (f"-{base}" if base else "")


def json_ld(data: Mapping[str, Any]) -> str:
    """Serialise JSON-LD so that no value can close the surrounding <script>."""
    text = json.dumps(data, ensure_ascii=False, indent=2)
    for char in "<>&\u2028\u2029":
        text = text.replace(char, f"\\u{ord(char):04x}")
    return f'<script type="application/ld+json">\n{text}\n</script>'


def replace_block(text: str, name: str, body: str) -> str:
    """Replace what is between <!-- name:START --> and <!-- name:END -->."""
    start, end = f"<!-- {name}:START -->", f"<!-- {name}:END -->"
    if text.count(start) != 1 or text.count(end) != 1:
        raise BuildError(f"expected exactly one {name} marker pair")
    head, rest = text.split(start)
    if end not in rest:
        raise BuildError(f"{name} markers are in the wrong order")
    old, tail = rest.split(end)
    indent = old.rpartition("\n")[2]
    return f"{head}{start}\n{body}\n{indent}{end}{tail}"


# ----------------------------------------------------------------------------
# Content sanitiser
# ----------------------------------------------------------------------------

VOID_TAGS = frozenset({"br", "hr", "img", "col", "wbr", "source"})
ALLOWED_TAGS = VOID_TAGS | frozenset(
    "a abbr article aside audio b blockquote caption cite code colgroup dd del details "
    "div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 i ins kbd li mark ol p picture pre "
    "q s samp section small span strong sub summary sup table tbody td tfoot th thead "
    "time tr u ul var video".split()
)
# Removed together with everything inside them. Any other unknown tag is
# removed but its text is kept.
DROP_WITH_CONTENT = frozenset(
    "script style object form iframe noscript noembed noframes template svg math "
    "select textarea button title head xmp applet".split()
)
GLOBAL_ATTRS = frozenset({"class", "id", "title", "lang", "dir", "style"})
TAG_ATTRS: dict[str, frozenset[str]] = {
    "a": frozenset({"href", "target", "rel", "download"}),
    "img": frozenset({"src", "srcset", "sizes", "alt", "width", "height", "loading", "decoding"}),
    "source": frozenset({"src", "srcset", "sizes", "type", "media"}),
    "video": frozenset({"src", "poster", "controls", "width", "height", "preload",
                        "muted", "loop", "playsinline"}),
    "audio": frozenset({"src", "controls", "preload", "loop"}),
    "td": frozenset({"colspan", "rowspan", "headers"}),
    "th": frozenset({"colspan", "rowspan", "headers", "scope"}),
    "col": frozenset({"span"}),
    "colgroup": frozenset({"span"}),
    "ol": frozenset({"start", "reversed", "type"}),
    "li": frozenset({"value"}),
    "blockquote": frozenset({"cite"}),
    "q": frozenset({"cite"}),
    "del": frozenset({"cite", "datetime"}),
    "ins": frozenset({"cite", "datetime"}),
    "time": frozenset({"datetime"}),
    "details": frozenset({"open"}),
}
IFRAME_ATTRS = frozenset({"src", "title", "width", "height", "allow", "allowfullscreen",
                          "loading", "referrerpolicy"})
IFRAME_HOSTS = frozenset({"youtube.com", "www.youtube.com", "youtube-nocookie.com",
                          "www.youtube-nocookie.com", "player.vimeo.com"})
URL_ATTRS = frozenset({"href", "src", "poster", "cite"})
MEDIA_URL_ATTRS = frozenset({"src", "poster"})
SAFE_STYLE_PROPS = frozenset(
    "text-align width height max-width min-width aspect-ratio object-fit color "
    "background-color font-size font-weight font-style line-height text-decoration "
    "text-transform vertical-align margin margin-top margin-right margin-bottom "
    "margin-left padding padding-top padding-right padding-bottom padding-left "
    "border border-radius border-width border-style border-color list-style-type "
    "flex-basis".split()
)
SAFE_STYLE_VALUE_RE = re.compile(r"[\w\s.,%#()+/*-]*")
DATA_IMAGE_RE = re.compile(r"data:image/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=]+", re.I)
# <p>a<p>b and <li>a<li>b: the second tag implicitly closes the first
SELF_CLOSING_SIBLINGS = frozenset({"p", "li", "tr", "td", "th", "dt", "dd"})


def safe_url(value: str, *, media: bool = False) -> str | None:
    """Return a cleaned URL, or None when its scheme is not allowed.

    Media URLs become absolute https URLs on the WordPress host.
    """
    # Browsers ignore control characters and whitespace inside a scheme
    url = re.sub(r"[\x00-\x20\x7f-\xa0]+", "", value)
    if media and DATA_IMAGE_RE.fullmatch(url):
        return url
    scheme = re.match(r"([^/?#:]*):", url)
    allowed = {"http", "https"} if media else {"http", "https", "mailto", "tel"}
    if scheme and scheme.group(1).lower() not in allowed:
        return None
    try:
        if media:
            url = urljoin(WP_ORIGIN, url)
            if url.lower().startswith("http://"):
                url = "https://" + url[len("http://"):]
        urlsplit(url)
    except ValueError:
        return None
    return url


def safe_srcset(value: str) -> str | None:
    """Clean every candidate of a srcset, or return None if one is unsafe."""
    candidates = []
    for candidate in re.split(r",\s+", value.strip()):
        url, _, descriptor = candidate.strip().partition(" ")
        cleaned = safe_url(url, media=True)
        if not cleaned or not re.fullmatch(r"\s*(?:[\d.]+[wx])?\s*", descriptor):
            return None
        candidates.append(f"{cleaned} {descriptor.strip()}".strip())
    return ", ".join(candidates)


def safe_style(value: str) -> str:
    """Keep only simple formatting declarations (no url(), no positioning)."""
    kept = []
    for declaration in value.split(";"):
        prop, _, val = declaration.partition(":")
        prop, val = prop.strip().lower(), val.strip()
        if (
            prop in SAFE_STYLE_PROPS
            and val
            and SAFE_STYLE_VALUE_RE.fullmatch(val)
            and not re.search(r"url|expression|image", val, re.I)
        ):
            kept.append(f"{prop}:{val}")
    return ";".join(kept)


def is_external(url: str) -> bool:
    """True when a link leaves the RethinkingWeb site."""
    host = urlsplit(url).hostname
    return host is not None and host not in SITE_HOSTS


@dataclass
class Heading:
    """An h2/h3 found in the content."""

    level: str
    id: str = ""
    text: str = ""


class ContentParser(HTMLParser):
    """Allowlist sanitiser that also assigns h2/h3 ids and collects the TOC.

    The output is always balanced, so post content can never close (or leave
    open) an element of the surrounding page.
    """

    def __init__(self, page_path: str) -> None:
        super().__init__(convert_charrefs=True)
        self.page_path = page_path
        self.headings: list[Heading] = []
        self._out: list[str | Callable[[], str]] = []
        self._stack: list[str] = []
        self._skip_tag: str | None = None
        self._skip_depth = 0
        self._heading: Heading | None = None
        self._renamed_ids: dict[str, str] = {}

    # -- HTMLParser callbacks ------------------------------------------------

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if self._skip_tag:
            self._skip_depth += tag == self._skip_tag
            return
        if tag in DROP_WITH_CONTENT:
            if tag == "iframe":
                self._emit_iframe(attrs)
            self._skip_tag, self._skip_depth = tag, 1
            return
        if tag not in ALLOWED_TAGS:
            return
        if tag in SELF_CLOSING_SIBLINGS and self._stack and self._stack[-1] == tag:
            self._close(tag)
        clean = self._clean_attrs(tag, attrs)
        if tag in ("h2", "h3") and self._heading is None:
            self._open_heading(tag, clean)
        elif tag == "a" and clean.get("href", "").startswith("#"):
            self._emit_fragment_link(clean)
        else:
            self._out.append(self._render_tag(tag, clean))
        if tag not in VOID_TAGS:
            self._stack.append(tag)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        # HTML ignores the slash in <div/>; treat it as a normal start tag
        self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag: str) -> None:
        if self._skip_tag:
            if tag == self._skip_tag:
                self._skip_depth -= 1
                if self._skip_depth == 0:
                    self._skip_tag = None
            return
        if tag in self._stack:
            self._close(tag)

    def handle_data(self, data: str) -> None:
        if self._skip_tag:
            return
        if self._heading:
            self._heading.text += data
        self._out.append(html.escape(data, quote=False))

    # Comments, doctypes and processing instructions are dropped by the
    # HTMLParser defaults.

    # -- Result --------------------------------------------------------------

    def result(self) -> str:
        """Close whatever is still open and return the sanitised HTML."""
        self.close()
        if self._skip_tag:
            log.warning("%s: unclosed <%s>; the rest of the post was dropped",
                        self.page_path, self._skip_tag)
        while self._stack:
            self._close(self._stack[-1])
        return "".join(part if isinstance(part, str) else part() for part in self._out)

    # -- Internals -----------------------------------------------------------

    def _close(self, tag: str) -> None:
        """Emit end tags up to and including the innermost open `tag`."""
        while True:
            top = self._stack.pop()
            self._out.append(f"</{top}>")
            if self._heading and top == self._heading.level:
                self._finish_heading()
            if top == tag:
                return

    def _open_heading(self, tag: str, clean: dict[str, str | None]) -> None:
        heading = Heading(level=tag)
        old_id = clean.pop("id", None)
        self._heading = heading
        self.headings.append(heading)
        # The id depends on the heading's text, so it is rendered at the end
        self._out.append(lambda: self._render_tag(tag, {"id": heading.id, **clean}))
        self._heading_old_id = old_id

    def _finish_heading(self) -> None:
        heading = self._heading
        assert heading is not None
        heading.id = heading_id(heading.text, len(self.headings) - 1)
        if self._heading_old_id:
            self._renamed_ids[self._heading_old_id] = heading.id
        self._heading = None

    def _emit_fragment_link(self, clean: dict[str, str | None]) -> None:
        # <base href="/"> would send "#x" to the homepage, so include the path
        fragment = (clean["href"] or "")[1:]

        def render() -> str:
            target = self._renamed_ids.get(fragment, fragment)
            return self._render_tag("a", {**clean, "href": f"{self.page_path}#{target}"})

        self._out.append(render)

    def _emit_iframe(self, attrs: list[tuple[str, str | None]]) -> None:
        clean = {k: v for k, v in attrs if k in IFRAME_ATTRS}
        src = safe_url(clean.get("src") or "", media=True)
        if not src or urlsplit(src).hostname not in IFRAME_HOSTS:
            log.warning("%s: dropped an iframe from a host that is not allowed", self.page_path)
            return
        clean["src"] = src
        self._out.append(self._render_tag("iframe", clean) + "</iframe>")

    @staticmethod
    def _clean_attrs(tag: str, attrs: list[tuple[str, str | None]]) -> dict[str, str | None]:
        allowed = GLOBAL_ATTRS | TAG_ATTRS.get(tag, frozenset())
        clean: dict[str, str | None] = {}
        for name, value in attrs:
            if name not in allowed or name in clean:  # browsers use the first duplicate
                continue
            if name in URL_ATTRS:
                value = safe_url(value or "", media=name in MEDIA_URL_ATTRS)
            elif name == "srcset":
                value = safe_srcset(value or "")
            elif name == "style":
                value = safe_style(value or "") or None
            elif value is None:
                clean[name] = None  # boolean attribute such as <video controls>
                continue
            if value is not None:
                clean[name] = value
        if tag == "a" and (clean.get("target") or "").lower() == "_blank" \
                and is_external(clean.get("href") or ""):
            rel = (clean.get("rel") or "").split()
            rel += [token for token in ("noopener", "noreferrer") if token not in rel]
            clean["rel"] = " ".join(rel)
        return clean

    @staticmethod
    def _render_tag(tag: str, attrs: Mapping[str, str | None]) -> str:
        parts = [tag]
        parts += [name if value is None else f'{name}="{esc(value)}"'
                  for name, value in attrs.items()]
        return f"<{' '.join(parts)}>"


def process_content(markup: str, page_path: str) -> tuple[str, list[Heading]]:
    """Sanitise post HTML; return it with the h2/h3 headings it contains."""
    parser = ContentParser(page_path)
    parser.feed(markup)
    return parser.result(), parser.headings


# ----------------------------------------------------------------------------
# WordPress API
# ----------------------------------------------------------------------------

def check_api_url(url: str) -> None:
    """Allow https requests to the known WordPress host only."""
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.hostname not in ALLOWED_API_HOSTS:
        raise BuildError(f"refusing to request {parts.scheme}://{parts.hostname}")


class SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Apply the host allowlist to redirects as well."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[no-untyped-def]
        check_api_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch_json(url: str) -> tuple[Any, Mapping[str, str]]:
    """GET a JSON document, retrying timeouts, connection errors, 429 and 5xx."""
    check_api_url(url)
    opener = urllib.request.build_opener(SafeRedirectHandler)
    request = urllib.request.Request(
        url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"}
    )
    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            with opener.open(request, timeout=TIMEOUT_SECONDS) as response:
                if response.status != 200:
                    raise BuildError(f"API returned HTTP {response.status}")
                body = response.read(MAX_RESPONSE_BYTES + 1)
                headers = response.headers
            break
        except BuildError:
            raise
        except urllib.error.HTTPError as err:
            if err.code != 429 and err.code < 500:
                raise BuildError(f"API returned HTTP {err.code}") from err
            problem = f"HTTP {err.code}"
        except (OSError, http.client.HTTPException) as err:  # timeouts, resets, short reads
            problem = str(err) or type(err).__name__
        if attempt == MAX_ATTEMPTS:
            raise BuildError(f"API request failed after {MAX_ATTEMPTS} attempts: {problem}")
        delay = 2**attempt
        log.warning("attempt %d failed (%s), retrying in %ds", attempt, problem, delay)
        time.sleep(delay)

    if len(body) > MAX_RESPONSE_BYTES:
        raise BuildError(f"API response is larger than {MAX_RESPONSE_BYTES} bytes")
    try:
        return json.loads(body.decode("utf-8")), headers
    except ValueError as err:
        raise BuildError("API response is not valid JSON") from err


def header_int(headers: Mapping[str, str], name: str) -> int:
    """Read a required non-negative integer response header."""
    value = headers.get(name) or ""
    if not re.fullmatch(r"[0-9]{1,9}", value):
        raise BuildError(f"API response has no valid {name} header")
    return int(value)


def fetch_raw_posts() -> list[Any]:
    """Fetch every page of the category and check that nothing is missing."""
    raw: list[Any] = []
    page = total_pages = 1
    while page <= total_pages:
        url = (f"{API_BASE}/posts?categories={CATEGORY_ID}"
               f"&per_page={PER_PAGE}&page={page}&_embed")
        log.debug("GET %s", url)
        data, headers = fetch_json(url)
        if not isinstance(data, list):
            raise BuildError("API response is not a list of posts")
        total_pages = header_int(headers, "X-WP-TotalPages")
        total = header_int(headers, "X-WP-Total")
        if total_pages > MAX_PAGES:
            raise BuildError(f"API reports {total_pages} pages, limit is {MAX_PAGES}")
        raw.extend(data)
        page += 1
    if len(raw) != total:
        raise BuildError(f"API reports {total} posts but returned {len(raw)}")
    log.info("fetched %d posts", len(raw))
    return raw


def _text_field(raw: Mapping[str, Any], *path: str) -> str:
    """Read a required (nested) string, normalising newlines."""
    value: Any = raw
    for key in path:
        value = value.get(key) if isinstance(value, Mapping) else None
    if not isinstance(value, str):
        raise BuildError(f"post {raw.get('slug')!r}: missing field {'.'.join(path)}")
    return value.replace("\r\n", "\n").replace("\r", "\n")


def _iso_field(raw: Mapping[str, Any], name: str) -> str:
    value = _text_field(raw, name)
    if not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d", value):
        raise BuildError(f"post {raw.get('slug')!r}: {name} is not a date")
    try:
        datetime.fromisoformat(value)
    except ValueError as err:
        raise BuildError(f"post {raw.get('slug')!r}: {name} is not a date") from err
    return value


def _first(value: Any) -> Any:
    return value[0] if isinstance(value, list) and value else None


def _embedded(raw: Mapping[str, Any], key: str) -> Any:
    embedded = raw.get("_embedded")
    return _first(embedded.get(key)) if isinstance(embedded, Mapping) else None


def _positive_int(value: Any) -> int | None:
    return value if type(value) is int and value > 0 else None


def parse_image(raw: Mapping[str, Any], title: str) -> Image | None:
    """Featured image of a post, or None when it has no usable one."""
    media = _embedded(raw, "wp:featuredmedia")
    source = media.get("source_url") if isinstance(media, Mapping) else None
    if not isinstance(source, str) or not source:
        return None
    url = safe_url(source, media=True)
    if not url or not url.startswith("https://"):
        return None
    alt = media.get("alt_text")
    details = media.get("media_details")
    details = details if isinstance(details, Mapping) else {}
    width, height = _positive_int(details.get("width")), _positive_int(details.get("height"))
    if not (width and height):
        width = height = None
    return Image(url, (plain_text(alt) if isinstance(alt, str) else "") or title, width, height)


def parse_post(raw: Any) -> Post | None:
    """Validate one API object. Returns None for posts that must be skipped."""
    if not isinstance(raw, Mapping):
        raise BuildError("API returned a post that is not an object")
    slug = raw.get("slug")
    if not is_valid_slug(slug):
        log.warning("skipping post with unsafe slug %.80r", slug)
        return None
    categories = raw.get("categories")
    if not isinstance(categories, list) or CATEGORY_ID not in categories:
        log.warning("skipping %s: not in category %d", slug, CATEGORY_ID)
        return None
    content = raw.get("content")
    if isinstance(content, Mapping) and content.get("protected"):
        log.warning("skipping %s: password protected", slug)
        return None

    title = plain_text(_text_field(raw, "title", "rendered"))
    if not title:
        raise BuildError(f"post {slug!r} has no title")
    term = _first(_embedded(raw, "wp:term"))
    category = term.get("name") if isinstance(term, Mapping) else None
    yoast = raw.get("yoast_head_json")
    yoast = yoast if isinstance(yoast, Mapping) else {}
    seo = yoast.get("description") or yoast.get("og_description")
    return Post(
        slug=str(slug),
        title=title,
        category=plain_text(category) if isinstance(category, str) else "",
        excerpt=plain_text(_text_field(raw, "excerpt", "rendered")),
        seo_description=plain_text(seo) if isinstance(seo, str) else "",
        content=_text_field(raw, "content", "rendered"),
        image=parse_image(raw, title),
        date=_iso_field(raw, "date"),
        published=_iso_field(raw, "date_gmt") + "+00:00",
        modified=_iso_field(raw, "modified_gmt") + "+00:00",
    )


def parse_posts(raw_posts: Iterable[Any]) -> list[Post]:
    """Validate all posts and return them newest first, in a stable order."""
    posts = [post for post in map(parse_post, raw_posts) if post]
    if len({post.slug for post in posts}) != len(posts):
        raise BuildError("API returned the same slug more than once")
    posts.sort(key=lambda post: post.slug)
    posts.sort(key=lambda post: post.date, reverse=True)
    return posts


def guard_against_wipe(new_count: int, previous_count: int) -> None:
    """Refuse to publish an empty or suspiciously small set of posts."""
    if new_count == 0:
        raise BuildError("no usable posts returned; refusing to empty the blog")
    if new_count < previous_count * MIN_KEEP_RATIO:
        raise BuildError(
            f"only {new_count} posts returned but {previous_count} are published; "
            "refusing to delete more than half of the blog"
        )


# ----------------------------------------------------------------------------
# Rendering
# ----------------------------------------------------------------------------

def render_card(post: Post) -> str:
    """One listing card (same markup as the former js/blog-list.js)."""
    image = post.image or Image(PLACEHOLDER_IMAGE, post.title)
    category = (
        f'<span class="rw-cat">{esc(post.category)}</span><span>&middot;</span>\n            '
        if post.category else ""
    )
    return f"""\
        <a class="rw-blog-card" href="{esc(post.path)}">
          <div class="rw-blog-card-image-wrap">
            <img class="rw-blog-card-image" src="{esc(image.url)}" alt="{esc(image.alt)}" loading="lazy" />
          </div>
          <div class="rw-blog-card-body">
            <div class="rw-blog-card-meta">
            {category}<span class="rw-blog-card-date"><i class="fa-regular fa-calendar"></i>{format_date(post.date)}</span>
            </div>
            <h3>{esc(post.title)}</h3>
            <p>{esc(truncate(post.excerpt, CARD_EXCERPT_LENGTH))}</p>
            <span class="rw-blog-card-readmore">Read More <i class="fa-solid fa-arrow-right"></i></span>
          </div>
        </a>"""


def render_listing(template: str, posts: Iterable[Post]) -> str:
    """blog.html with every post in the grid."""
    return replace_block(template, "BLOG:GRID", "\n".join(map(render_card, posts)))


def render_head(post: Post) -> str:
    """Title, meta tags and JSON-LD of a post page."""
    image = post.image or Image(SITE + PLACEHOLDER_IMAGE, post.title)
    publisher = {
        "@type": "Organization",
        "name": SITE_NAME,
        "url": SITE,
        "logo": {"@type": "ImageObject", "url": LOGO_URL},
    }
    article = {
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        "headline": post.title,
        "description": post.description,
        "image": image.url,
        "datePublished": post.published,
        "dateModified": post.modified,
        "author": {"@type": "Organization", "name": SITE_NAME, "url": SITE},
        "publisher": publisher,
        "mainEntityOfPage": {"@type": "WebPage", "@id": post.url},
    }
    trail = [("Home", f"{SITE}/"), ("Blog", f"{SITE}/blog"), (post.title, post.url)]
    breadcrumbs = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": position, "name": name, "item": url}
            for position, (name, url) in enumerate(trail, 1)
        ],
    }
    properties = [
        ("og:type", "article"),
        ("og:site_name", SITE_NAME),
        ("og:title", post.title),
        ("og:description", post.description),
        ("og:url", post.url),
        ("og:image", image.url),
    ]
    if image.width and image.height:
        properties += [("og:image:width", image.width), ("og:image:height", image.height)]
    properties += [
        ("og:image:alt", image.alt),
        ("article:published_time", post.published),
        ("article:modified_time", post.modified),
    ]
    names = [
        ("twitter:card", "summary_large_image"),
        ("twitter:title", post.title),
        ("twitter:description", post.description),
        ("twitter:image", image.url),
    ]
    lines = [
        "<!-- Generated by scripts/build_blog.py. Do not edit: change blog-post.html instead. -->",
        f"<title>{esc(post.title)} | RethinkingWeb Blog</title>",
        f'<meta name="description" content="{esc(post.description)}" />',
        f'<link rel="canonical" href="{esc(post.url)}" />',
        *(f'<meta property="{key}" content="{esc(value)}" />' for key, value in properties),
        *(f'<meta name="{key}" content="{esc(value)}" />' for key, value in names),
    ]
    return "\n".join(f"  {line}" for line in lines) + f"\n{json_ld(article)}\n{json_ld(breadcrumbs)}"


def render_toc(headings: Iterable[Heading], page_path: str) -> str:
    """Sidebar table of contents, or an empty string without headings."""
    links = "\n".join(
        f'              <a href="{esc(f"{page_path}#{h.id}")}" '
        f'class="rw-toc-link rw-toc-link--{h.level}">{esc(h.text.strip())}</a>'
        for h in headings if h.text.strip()
    )
    if not links:
        return ""
    return f"""
          <div class="rw-toc">
            <div class="rw-toc-header"><i class="fa-regular fa-rectangle-list"></i> On This Page</div>
            <nav class="rw-toc-list" aria-label="On this page">
{links}
            </nav>
          </div>"""


def render_body(post: Post) -> str:
    """The article and sidebar (same markup as the former js/blog-post.js)."""
    content, headings = process_content(post.content, post.path)
    crumb = badge = hero = ""
    if post.category:
        crumb = (
            '\n            <span class="rw-breadcrumb-sep">/</span>'
            f'\n            <span class="rw-breadcrumb-current">{esc(post.category)}</span>'
        )
        badge = f'\n          <span class="rw-post-badge">{esc(post.category)}</span>'
    if post.image:
        size = (f' width="{post.image.width}" height="{post.image.height}"'
                if post.image.width else "")
        hero = (f'\n          <img class="rw-post-image" src="{esc(post.image.url)}" '
                f'alt="{esc(post.image.alt)}"{size} fetchpriority="high" />\n')
    return f"""\
        <div class="rw-post-layout">
        <div class="rw-post-main">
          <nav class="rw-breadcrumb" aria-label="Breadcrumb">
            <a href="/">Home</a>
            <span class="rw-breadcrumb-sep">/</span>
            <a href="/blog">Blog</a>{crumb}
          </nav>
{badge}
          <h1>{esc(post.title)}</h1>

          <div class="rw-post-meta-row">
            <span class="rw-post-avatar">RW</span>
            <span class="rw-post-author">RethinkingWeb Team</span>
            <span class="rw-post-meta-sep">&middot;</span>
            <span class="rw-post-meta-item"><i class="fa-regular fa-calendar"></i>{format_date(post.date)}</span>
            <span class="rw-post-meta-sep">&middot;</span>
            <span class="rw-post-meta-item"><i class="fa-regular fa-clock"></i>{read_time(post.content)} min read</span>
          </div>
{hero}
          <div class="rw-post-content">
{content.strip()}
          </div>

          <a class="rw-post-back" href="/blog">&larr; Back to all posts</a>
        </div>

        <aside class="rw-post-sidebar">
          <div class="rw-post-cta">
            <span class="rw-post-cta-eyebrow">Like what you're reading?</span>
            <h3>Let's build something like this for you</h3>
            <p>From integrations to full web builds, our team can help you ship it.</p>
            <a href="/contact" class="rw-post-cta-btn">Schedule Consultation <i class="fa-solid fa-arrow-right"></i></a>
          </div>{render_toc(headings, post.path)}
        </aside>
        </div>"""


def render_post(template: str, post: Post) -> str:
    """A complete blog/<slug>.html page."""
    page = template
    # The template's own script only forwards legacy ?slug= URLs
    page = re.sub(
        r"[ \t]*<!-- BLOG-POST:SCRIPTS:START -->.*?<!-- BLOG-POST:SCRIPTS:END -->\n",
        "", page, count=1, flags=re.S,
    )
    if "js/blog-post.js" in page:
        raise BuildError("blog-post.html: BLOG-POST:SCRIPTS markers are missing")
    # Body last, so that post content is never searched for markers
    page = replace_block(page, "BLOG-POST:HEAD", render_head(post))
    return replace_block(page, "BLOG-POST:BODY", render_body(post))


def render_sitemap(sitemap: str, posts: list[Post]) -> str:
    """Refresh /blog's lastmod and the marked block of post URLs."""
    newest = max(post.modified for post in posts)[:10]
    blog_entry = re.compile(
        rf"(<loc>{re.escape(SITE)}/blog</loc>)(\s*)(?:<lastmod>[^<]*</lastmod>\s*)?"
    )
    sitemap, count = blog_entry.subn(rf"\1\2<lastmod>{newest}</lastmod>\2", sitemap)
    if count != 1:
        raise BuildError("sitemap.xml must contain exactly one /blog entry")
    if "<!-- BLOG-POSTS:START -->" not in sitemap:
        head, closing, tail = sitemap.rpartition("</urlset>")
        sitemap = (f"{head.rstrip()}\n\n  <!-- BLOG-POSTS:START -->\n"
                   f"  <!-- BLOG-POSTS:END -->\n\n{closing}{tail}")
    entries = "\n".join(
        f"  <url>\n    <loc>{esc(post.url)}</loc>\n    <lastmod>{post.modified[:10]}</lastmod>\n"
        "    <changefreq>monthly</changefreq>\n    <priority>0.6</priority>\n  </url>"
        for post in posts
    )
    result = replace_block(sitemap, "BLOG-POSTS", entries)
    try:
        ET.fromstring(result.encode("utf-8"))
    except ET.ParseError as err:
        raise BuildError(f"generated sitemap.xml is not valid XML: {err}") from err
    return result


# ----------------------------------------------------------------------------
# Files
# ----------------------------------------------------------------------------

def read_text(path: Path) -> str:
    """Read UTF-8 with LF newlines. A BOM, if any, stays the first character."""
    try:
        return path.read_text(encoding="utf-8")  # universal newlines
    except (OSError, UnicodeDecodeError) as err:
        raise BuildError(f"cannot read {path}: {err}") from err


def uses_crlf(path: Path) -> bool:
    """True when a file has CRLF newlines (Windows checkouts)."""
    return path.is_file() and b"\r\n" in path.read_bytes()


def read_manifest(blog_dir: Path) -> list[str]:
    """Slugs generated by the previous run; empty before the first run."""
    path = blog_dir / MANIFEST_NAME
    if not path.exists():
        return []
    try:
        slugs = json.loads(read_text(path))["posts"]
    except (ValueError, KeyError, TypeError) as err:
        raise BuildError(f"{path} is corrupt") from err
    if not isinstance(slugs, list) or not all(map(is_valid_slug, slugs)):
        raise BuildError(f"{path} contains invalid slugs")
    return slugs


def atomic_write(path: Path, text: str, *, crlf: bool) -> None:
    """Write via a temp file and os.replace, so a crash leaves no partial file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temp_name = tempfile.mkstemp(dir=path.parent, prefix=".tmp-", suffix=".tmp")
    try:
        with os.fdopen(handle, "w", encoding="utf-8", newline="\r\n" if crlf else "\n") as file:
            file.write(text)
        os.chmod(temp_name, 0o644)  # mkstemp creates 0600
        os.replace(temp_name, path)
    except BaseException:
        Path(temp_name).unlink(missing_ok=True)
        raise


def build(root: Path, posts: list[Post]) -> dict[str, str]:
    """Render everything in memory: path relative to the site root -> content."""
    guard_against_wipe(len(posts), len(read_manifest(root / "blog")))
    template = read_text(root / "blog-post.html")
    files = {"blog.html": render_listing(read_text(root / "blog.html"), posts)}
    for post in posts:
        name = post_file(root / "blog", post.slug).name
        files[f"blog/{name}"] = render_post(template, post)
    files["sitemap.xml"] = render_sitemap(read_text(root / "sitemap.xml"), posts)
    files[f"blog/{MANIFEST_NAME}"] = (
        json.dumps({"posts": sorted(post.slug for post in posts)}, indent=2) + "\n"
    )
    return files


def find_changes(out: Path, files: Mapping[str, str]) -> tuple[list[str], list[Path]]:
    """Compare with the disk: (names to write, stale generated pages to delete)."""
    changed = [
        name for name, text in files.items()
        if not (out / name).is_file() or read_text(out / name) != text
    ]
    stale = [
        path for slug in read_manifest(out / "blog")
        if f"blog/{slug}.html" not in files
        and (path := post_file(out / "blog", slug)).is_file()
    ]
    return changed, stale


def apply_changes(root: Path, out: Path, files: Mapping[str, str],
                  changed: Iterable[str], stale: Iterable[Path]) -> None:
    """Write changed files and delete stale ones (the manifest goes last)."""
    default_crlf = uses_crlf(root / "blog-post.html")
    manifest = f"blog/{MANIFEST_NAME}"
    names = sorted(changed, key=lambda name: name == manifest)
    pages = [name for name in names if name != manifest]
    for name in pages:
        target = out / name
        atomic_write(target, files[name],
                     crlf=uses_crlf(target) if target.exists() else default_crlf)
        log.info("wrote %s", name)
    for path in stale:
        path.unlink()
        log.info("deleted blog/%s", path.name)
    if manifest in names:
        atomic_write(out / manifest, files[manifest], crlf=default_crlf)
        log.info("wrote %s", manifest)


def main(argv: list[str] | None = None) -> int:
    """Command line entry point."""
    parser = argparse.ArgumentParser(description="Generate the static RethinkingWeb blog.")
    parser.add_argument("--out", type=Path, metavar="DIR",
                        help="write to DIR instead of the repository (dry run)")
    parser.add_argument("--check", action="store_true",
                        help="write nothing; exit 1 if the generated files are out of date")
    parser.add_argument("--verbose", action="store_true", help="log every request and file")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(levelname)s: %(message)s")

    out = (args.out or REPO_ROOT).resolve()
    try:
        files = build(REPO_ROOT, parse_posts(fetch_raw_posts()))
        changed, stale = find_changes(out, files)
        if args.check:
            for name in [*changed, *(f"blog/{path.name} (stale)" for path in stale)]:
                log.error("out of date: %s", name)
            return EXIT_DIFFERS if changed or stale else 0
        apply_changes(REPO_ROOT, out, files, changed, stale)
    except (BuildError, OSError) as err:
        log.error("%s", err)
        return EXIT_ERROR
    log.info("%d written, %d deleted, %d unchanged",
             len(changed), len(stale), len(files) - len(changed))
    return 0


if __name__ == "__main__":
    sys.exit(main())
