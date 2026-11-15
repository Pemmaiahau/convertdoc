(function () {
  try {
    var KEY = 'pf-theme';
    var stored = localStorage.getItem(KEY);
    var mode = stored === 'light' || stored === 'dark' ? stored : 'system';
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    function apply() {
      var resolved = mode === 'system' ? (mq.matches ? 'dark' : 'light') : mode;
      document.documentElement.setAttribute('data-theme', resolved);
      document.documentElement.setAttribute('data-theme-mode', mode);
    }
    apply();
    mq.addEventListener('change', function () { if (mode === 'system') apply(); });
    window.addEventListener('pf-theme-change', function (e) {
      mode = (e && e.detail) || 'system';
      apply();
    });
  } catch (e) {
    document.documentElement.setAttribute('data-theme', 'light');
  }
})();
