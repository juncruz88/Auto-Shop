/**
 * Sites entry point for Coopbook. The book is a static app with no server side,
 * so every request (index.html, app.js, styles.css, sw.js, icon, manifest) is
 * served from the Sites asset binding.
 */
export default {
  fetch(request, env) {
    return env.ASSETS.fetch(request);
  },
};
