/* The theme of the first frame (QA G6). The window's ground is painted by the host before the page loads, in the theme the page saved
   with it; this puts the same theme on the body (a v7 root from the first paint: index.html) before anything paints, so the page's own
   canvas is that ground and not a default of the engine's. It reads what the app itself saved (core/settings: `hx.v7.look` follows the
   system, `hx.v6.theme` the preset; the test hooks `?preset=bone` and `?theme=light` as the shell reads them), and the app takes over
   from `syncV7Theme` when its script runs. A classic script, because the page's CSP allows scripts of its own origin only. */
(function () {
  var light = false;
  try {
    var query = new URLSearchParams(window.location.search);
    var asked = query.get('preset') || (query.get('theme') === 'light' ? 'bone' : null);
    var look = JSON.parse(window.localStorage.getItem('hx.v7.look') || 'null');
    var theme = JSON.parse(window.localStorage.getItem('hx.v6.theme') || 'null');
    if (asked) light = asked === 'bone';
    else if (look && look.followSystem === true) light = !!window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
    else light = !!theme && theme.preset === 'bone';
  } catch (e) { /* storage blocked: the app's default, dark */ }
  document.body.setAttribute('data-theme', light ? 'light' : 'dark');
})();
