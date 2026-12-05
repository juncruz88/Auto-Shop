/**
 * Sites entry point for Coopbook. The book is a static app with no server side,
 * so every request (index.html, app.js, styles.css, sw.js, icon, manifest) is
 * served from the Sites asset binding.
 *
 * The one exception is /downloads/: the asset host answers a request for
 * coopbook.html with a redirect to the extensionless path, so the download
 * would arrive named "coopbook". These paths are served straight from the
 * asset binding with their filename in content-disposition instead.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname.startsWith('/downloads/')) {
      const name = url.pathname.slice('/downloads/'.length);
      if (name.length > 0 && !name.includes('/')) {
        const asset = new URL(request.url);
        if (name.endsWith('.html')) asset.pathname = `/downloads/${name.slice(0, -'.html'.length)}`;
        const response = await env.ASSETS.fetch(asset);
        if (response.ok) {
          const headers = new Headers(response.headers);
          headers.set('content-disposition', `attachment; filename="${name}"`);
          return new Response(response.body, { status: response.status, headers });
        }
      }
    }
    return env.ASSETS.fetch(request);
  },
};
