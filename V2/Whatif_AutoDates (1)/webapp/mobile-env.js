/* Written by scripts/build-android.mjs — do not edit by hand before release builds. */
(function () {
  'use strict';
  if (window.DATEIFY_API_BASE) return;
  try {
    var stored = localStorage.getItem('dateify.apiBase');
    if (stored) {
      window.DATEIFY_API_BASE = stored;
      return;
    }
  } catch (e) {}
  window.DATEIFY_API_BASE = '__DATEIFY_API_BASE__';
  window.DATEIFY_BUILD = '__DATEIFY_BUILD__';
})();
