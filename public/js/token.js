(function () {
  'use strict';

  var CA = 'FEw2LaQKPiMrChS651CzPk7bFU3tesmx77UJupmkpump';
  var PAIR = '3r9C5uwnavugAHkUqzMLtpnscbpjJNA87JSngfHDz8vT';
  var API = 'https://api.dexscreener.com/latest/dex/tokens/' + CA;
  var DEX = 'https://dexscreener.com/solana/' + PAIR;
  var EMBED = DEX + '?embed=1&loadChartSettings=0&trades=0&tabs=0&info=0&chartLeftToolbar=0' +
    '&chartTheme=dark&theme=dark&chartStyle=1&chartType=usd&interval=5';
  var REFRESH = 30000;
  var NONE = '–';

  /* formatters */
  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  // Returns { text } or, for very small prices, { lead, zeros, digits }; `full` is the plain decimal.
  function price(v) {
    var n = num(v);
    if (n === null || n <= 0) return null;
    if (n >= 0.01) {
      var t = '$' + n.toLocaleString('en-US', {
        minimumFractionDigits: n >= 1 ? 2 : 4, maximumFractionDigits: n >= 1 ? 2 : 4
      });
      return { text: t, full: t };
    }
    var parts = n.toExponential(3).split('e');
    var digits = parts[0].replace('.', '');
    var zeros = -Number(parts[1]) - 1;
    var full = '$0.' + '0'.repeat(zeros) + digits;
    if (zeros < 4) return { text: full, full: full };
    return { lead: '$0.0', zeros: String(zeros), digits: digits, full: full };
  }

  var compact = new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', notation: 'compact',
    minimumFractionDigits: 0, maximumFractionDigits: 1
  });
  function usd(v) { var n = num(v); return n === null ? NONE : compact.format(n); }
  function count(v) { var n = num(v); return n === null ? NONE : n.toLocaleString('en-US'); }
  function change(v) {
    var n = num(v);
    if (n === null) return { text: NONE, dir: '' };
    var a = Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: Math.abs(n) >= 100 ? 0 : 2 });
    if (a === '0') return { text: '0%', dir: '' };
    return { text: (n > 0 ? '+' : '−') + a + '%', dir: n > 0 ? 'up' : 'down' };
  }
  function bestPair(data) {
    var liq = function (p) { return num(p.liquidity && p.liquidity.usd) || 0; };
    return ((data && data.pairs) || []).filter(function (p) {
      return p.chainId === 'solana' && p.baseToken && p.baseToken.address === CA;
    }).sort(function (a, b) { return liq(b) - liq(a); })[0] || null;
  }
  /* end formatters */

  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

  /* Panel */
  var ext = ' target="_blank" rel="noopener"';
  function mount(root) {
    root.innerHTML =
      '<div class="tp-top">' +
        '<div class="tp-chart">' +
          '<div class="tp-frame"><p>Loading chart</p></div>' +
          '<a class="tp-link" href="' + DEX + '"' + ext + '>Open on DexScreener</a>' +
        '</div>' +
        '<div class="tp-figures">' +
          '<dl>' +
            '<div class="tp-price"><dt>Price</dt>' +
              '<dd><span class="tp-value" data-m="price"></span>' +
              '<span class="tp-change"><span data-m="change"></span> in 24 hours</span></dd></div>' +
            '<div><dt>Market cap</dt><dd data-m="mcap"></dd></div>' +
            '<div><dt>24h volume</dt><dd data-m="vol"></dd></div>' +
            '<div><dt>Liquidity</dt><dd data-m="liq"></dd></div>' +
          '</dl>' +
          '<div class="tp-split">' +
            '<p class="tp-split-title">Trades in 24 hours</p>' +
            '<p class="tp-split-labels"><span><b data-m="buys"></b> buys</span>' +
              '<span><b data-m="sells"></b> sells</span></p>' +
            '<div class="tp-bar" aria-hidden="true"><i></i></div>' +
          '</div>' +
          '<p class="tp-status" data-m-status>Loading market data</p>' +
        '</div>' +
      '</div>' +
      '<div class="tp-buy">' +
        '<h3>How to buy</h3>' +
        '<ol role="list">' +
          '<li><h4>Get a wallet</h4><p>Install a Solana wallet such as Phantom. Keep the recovery phrase private.</p></li>' +
          '<li><h4>Add some SOL</h4><p>Put SOL in the wallet, and leave a little over for network fees.</p></li>' +
          '<li><h4>Swap for $wobbles</h4><p>Open pump.fun or Jupiter, paste the contract address, check that it matches, then swap.</p>' +
            '<p class="tp-links"><a class="tp-link" href="https://pump.fun/coin/' + CA + '"' + ext + '>pump.fun</a>' +
            '<a class="tp-link" href="https://jup.ag/swap/SOL-' + CA + '"' + ext + '>Jupiter</a></p></li>' +
        '</ol>' +
        '<button class="tp-ca" type="button" data-copy-ca>' +
          '<span class="tp-ca-address">' + CA + '</span>' +
          '<span class="tp-ca-label" data-copy-label>Copy address</span>' +
        '</button>' +
      '</div>';

    var frame = root.querySelector('.tp-frame');
    function load() {
      var f = document.createElement('iframe');
      f.title = '$wobbles price chart on DexScreener';
      f.src = EMBED;
      f.allowFullscreen = true;
      frame.appendChild(f);
    }
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) { io.disconnect(); load(); }
      }, { rootMargin: '500px 0px' });
      io.observe(frame);
    } else { load(); }
  }

  /* Copy */
  var live = document.createElement('div');
  live.setAttribute('aria-live', 'polite');
  live.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
  document.body.appendChild(live);

  function legacyCopy(text) {
    var active = document.activeElement;
    var t = document.createElement('textarea');
    t.value = text;
    t.readOnly = true;
    t.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
    document.body.appendChild(t);
    t.select();
    t.setSelectionRange(0, text.length);
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { /* reported below */ }
    t.remove();
    if (active && active.focus) active.focus({ preventScroll: true });
    return ok;
  }
  function copy(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }

  var labels = new WeakMap();
  function flash(btn, text) {
    var el = btn.querySelector('[data-copy-label]');
    if (!el) return;
    var s = labels.get(el);
    if (s) clearTimeout(s.timer); else { s = { text: el.textContent }; labels.set(el, s); }
    el.textContent = text;
    s.timer = setTimeout(function () { el.textContent = s.text; labels.delete(el); }, 1600);
  }
  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-copy-ca]');
    if (!btn) return;
    e.preventDefault();
    copy(CA).then(function (ok) {
      flash(btn, ok ? 'Copied' : 'Copy failed');
      live.textContent = '';
      setTimeout(function () {
        live.textContent = ok ? 'Contract address copied' : 'The address could not be copied. Select it and copy it by hand.';
      }, 50);
      if (ok) window.wobblePoke?.(1);
    });
  });

  /* Market */
  function set(name, text) { all('[data-m="' + name + '"]').forEach(function (el) { el.textContent = text; }); }

  function setPrice(p) {
    all('[data-m="price"]').forEach(function (el) {
      el.textContent = p ? (p.text || '') : NONE;
      if (p && !p.text) {
        var sub = document.createElement('sub');
        sub.textContent = p.zeros;
        el.append(p.lead, sub, p.digits);
        el.setAttribute('role', 'img');
        el.setAttribute('aria-label', p.full);
      } else {
        el.removeAttribute('role');
        el.removeAttribute('aria-label');
      }
    });
  }

  function render(pair) {
    var p = pair || {};
    var tx = (p.txns && p.txns.h24) || {};
    var ch = change(p.priceChange && p.priceChange.h24);
    setPrice(price(p.priceUsd));
    set('mcap', usd(p.marketCap));
    set('vol', usd(p.volume && p.volume.h24));
    set('liq', usd(p.liquidity && p.liquidity.usd));
    set('buys', count(tx.buys));
    set('sells', count(tx.sells));
    set('change', ch.text);
    all('[data-m="change"]').forEach(function (el) {
      if (ch.dir) el.setAttribute('data-dir', ch.dir); else el.removeAttribute('data-dir');
    });
    var bar = document.querySelector('#token-panel .tp-bar');
    if (bar) {
      var b = num(tx.buys), s = num(tx.sells);
      var known = b !== null && s !== null && b + s > 0;
      bar.toggleAttribute('data-ready', known);
      bar.firstChild.style.width = known ? (b / (b + s) * 100) + '%' : '0';
    }
  }
  function status(text) { all('[data-m-status]').forEach(function (el) { el.textContent = text; }); }

  var timer = 0, last = 0, busy = false;
  function schedule() {
    clearTimeout(timer);
    if (!document.hidden && !busy) timer = setTimeout(refresh, Math.max(0, last + REFRESH - Date.now()));
  }
  function refresh() {
    if (busy || document.hidden) return;
    busy = true;
    last = Date.now();
    var ctl = new AbortController();
    var limit = setTimeout(function () { ctl.abort(); }, 12000);
    fetch(API, { signal: ctl.signal }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (data) {
      var pair = bestPair(data);
      if (!pair) throw new Error('No pair');
      render(pair);
      status('Live from DexScreener');
    }).catch(function () {
      render(null);
      status('Market data is unavailable right now');
    }).then(function () {
      clearTimeout(limit);
      busy = false;
      schedule();
    });
  }

  var root = document.getElementById('token-panel');
  if (root) mount(root);
  render(null);
  document.addEventListener('visibilitychange', schedule);
  schedule();
})();
