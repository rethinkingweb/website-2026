# Static blog generator

`/blog` and `/blog/<slug>` are plain HTML files, generated from WordPress
(codevelop.us, category 37) so that search engines see the full content.

## How it works

1. `.github/workflows/build-blog.yml` runs every hour.
2. It runs `scripts/build_blog.py`, which fetches all posts and writes:
   - `blog.html`: the cards between the `BLOG:GRID` markers
   - `blog/<slug>.html`: one page per post, from the template `blog-post.html`
   - `sitemap.xml`: the `BLOG-POSTS` block and the `lastmod` of `/blog`
   - `blog/.manifest.json`: the slugs it generated. Only these are ever deleted.
3. If something changed, it commits to `main`, and Cloudflare deploys that push.
   If nothing changed, there is no commit.

All posts are listed on `/blog` on one page, so every post is one plain link away
and no pagination is needed. Revisit this at around 50 posts.

**Do not edit `blog/*.html` by hand**, the next run overwrites it. To change the
nav, footer or `<head>` of all posts, edit `blog-post.html` and rebuild. The article
markup itself is in `render_body()` in `build_blog.py`.

Opened directly, `blog-post.html` is a `noindex` page that forwards old
`/blog-post?slug=x` links to `/blog/x`.

## Run it locally

Python 3.10 or newer, nothing to install. From the repo root:

```bash
python scripts/build_blog.py --out tmp_blog      # dry run, leaves the repo untouched
python -m http.server 8000                       # from the repo root, not from tmp_blog
# open http://localhost:8000/tmp_blog/blog.html
# and  http://localhost:8000/tmp_blog/blog/<slug>.html

python scripts/build_blog.py                     # update the real files
python scripts/build_blog.py --check             # 0 = up to date, 1 = outdated, 2 = error
python -m unittest discover -b -s scripts        # tests
```

Python's server does not know extension-less URLs, so links such as `/blog/<slug>`
only work on Cloudflare.

## Run it now instead of waiting for the hour

GitHub -> Actions -> Build blog -> Run workflow -> branch `main`.

## When a run fails

The live pages stay as they were: on any error nothing is written. Open the failed
run and read the last `ERROR:` line of the Build step.

| Message | Meaning |
| --- | --- |
| `API request failed after 3 attempts`, `API returned HTTP ...` | WordPress is down or blocks GitHub's servers. The next hourly run retries. |
| `only N posts returned but M are published` | More than half of the posts vanished. If that is intended, remove the deleted slugs from `blog/.manifest.json` and delete their `blog/<slug>.html` files, then re-run. |
| `expected exactly one ... marker pair` | A `<!-- BLOG...:START/END -->` comment was removed from a template. Restore it. |
| `skipping post with unsafe slug` (warning) | Give the post a slug of lowercase letters, digits and hyphens. |
| push rejected with 403 | Settings -> Actions -> General -> Workflow permissions must be "Read and write". If `main` gets branch protection, allow GitHub Actions to bypass it. |

GitHub disables scheduled workflows in public repos after 60 days without repo
activity. If posts stop syncing, re-enable the workflow on the Actions tab.
