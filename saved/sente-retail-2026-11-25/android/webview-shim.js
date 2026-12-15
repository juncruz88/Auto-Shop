/* Injected after each page load. A WebView cannot handle blob: downloads, so the
   app's own "Download backup" / "Export CSV" links are forwarded to Android. */
(function () {
  if (window.__senteNative || !window.AndroidBridge) return;
  window.__senteNative = true;

  var proto = HTMLAnchorElement.prototype;
  var nativeClick = proto.click;

  function send(name, blob) {
    var reader = new FileReader();
    reader.onload = function () {
      var text = String(reader.result || '');
      var comma = text.indexOf(',');
      AndroidBridge.saveFile(name || 'sente-export',
        blob.type || 'application/octet-stream',
        comma >= 0 ? text.slice(comma + 1) : '');
    };
    reader.onerror = function () { AndroidBridge.toast('Could not read the export file.'); };
    reader.readAsDataURL(blob);
  }

  proto.click = function () {
    var href = this.getAttribute('href') || '';
    if (href.indexOf('blob:') === 0 && this.hasAttribute('download')) {
      var name = this.getAttribute('download') || 'sente-export';
      fetch(href)
        .then(function (response) { return response.blob(); })
        .then(function (blob) { send(name, blob); })
        .catch(function (error) { AndroidBridge.toast('Export failed: ' + error.message); });
      return;
    }
    return nativeClick.apply(this, arguments);
  };
})();
