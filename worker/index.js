const DOWNLOADS = new Map([
  [
    '/downloads/ridgeline-auto-shop.apk',
    {
      assetPath: '/downloads/ridgeline-auto-shop.apk',
      filename: 'ridgeline-auto-shop.apk',
      type: 'application/vnd.android.package-archive',
    },
  ],
  [
    '/downloads/ridgeline-auto-shop.html',
    {
      // Workers Assets redirect .html URLs to the extensionless path, so read it there.
      assetPath: '/downloads/ridgeline-auto-shop',
      filename: 'ridgeline-auto-shop.html',
      type: 'text/html; charset=utf-8',
    },
  ],
]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const download = DOWNLOADS.get(url.pathname);
    if (!download || (request.method !== 'GET' && request.method !== 'HEAD')) {
      return env.ASSETS.fetch(request);
    }

    const assetUrl = new URL(request.url);
    assetUrl.pathname = download.assetPath;
    assetUrl.search = '';
    const asset = await env.ASSETS.fetch(
      new Request(assetUrl.toString(), { method: 'GET', headers: request.headers }),
    );
    if (!asset.ok) return asset;

    const headers = new Headers(asset.headers);
    headers.set('Content-Type', download.type);
    headers.set('Content-Disposition', `attachment; filename="${download.filename}"`);
    return new Response(request.method === 'HEAD' ? null : asset.body, {
      status: asset.status,
      headers,
    });
  },
};
