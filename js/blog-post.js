/* ==========================================================================
   RethinkingWeb Blog — legacy URL forwarder (blog-post.html stub only)
   /blog-post?slug=my-post  ->  /blog/my-post
   Posts are static files now, see scripts/build_blog.py.
   ========================================================================== */

(function () {
  const slug = new URLSearchParams(window.location.search).get('slug') || '';
  // Strict slug pattern, so the parameter can never point at another site or path
  const isValid = slug.length <= 200 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
  window.location.replace(isValid ? '/blog/' + slug : '/blog');
})();
