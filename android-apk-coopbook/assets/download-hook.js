(function () {
  if (window.__coopbookDownloadHook) return;
  window.__coopbookDownloadHook = true;

  // The app builds a File, clicks an <a download>, then revokes the URL a
  // second later. Keep the blob reachable so the bridge can read it.
  var blobs = new Map();
  var createObjectURL = URL.createObjectURL.bind(URL);
  var revokeObjectURL = URL.revokeObjectURL.bind(URL);

  URL.createObjectURL = function (blob) {
    var url = createObjectURL(blob);
    blobs.set(url, blob);
    return url;
  };

  URL.revokeObjectURL = function (url) {
    setTimeout(function () {
      blobs.delete(url);
      revokeObjectURL(url);
    }, 30000);
  };

  function readBlob(blob, done) {
    if (typeof blob.text === 'function') {
      blob.text().then(done).catch(function () {});
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      done(String(reader.result || ''));
    };
    reader.readAsText(blob);
  }

  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    var name = this.download;
    var blob = name && this.href ? blobs.get(this.href) : null;
    if (blob && window.AndroidDownloads) {
      readBlob(blob, function (text) {
        window.AndroidDownloads.save(name, text);
      });
      return;
    }
    return click.apply(this, arguments);
  };
})();
