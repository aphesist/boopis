(function () {
  var light = false;
  try {
    var store = window.localStorage;
    var asked = new URLSearchParams(window.location.search).get('theme');
    var look = JSON.parse(store.getItem('hx.v7.look') || 'null');
    var saved = JSON.parse(store.getItem('hx.theme') || store.getItem('hx.v6.theme') || 'null');
    if (asked === 'light' || asked === 'dark') light = asked === 'light';
    else if (look && look.followSystem === true) light = !!window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
    else light = !!saved && (saved.theme === 'light' || saved.preset === 'bone');
  } catch (e) { light = false; }
  document.body.setAttribute('data-theme', light ? 'light' : 'dark');
})();
