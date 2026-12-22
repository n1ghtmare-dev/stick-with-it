// Shows one language at a time; without scripts both are simply on the page.
(function () {
  function pick() {
    var id = location.hash.slice(1);
    if (id !== 'ru' && id !== 'en') id = /^(ru|uk|be|kk|ky|uz|tg|hy|az)/.test(navigator.language || '') ? 'ru' : 'en';
    document.body.className = 'one';
    document.documentElement.lang = id;
    ['ru', 'en'].forEach(function (l) {
      document.getElementById(l).className = l === id ? 'on' : '';
      var a = document.querySelector('nav a[href="#' + l + '"]');
      if (l === id) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
    scrollTo(0, 0);
  }
  addEventListener('hashchange', pick);
  pick();
})();
