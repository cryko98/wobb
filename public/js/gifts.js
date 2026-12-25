(function () {
  'use strict';
  var root = document.getElementById('tank');
  if (!root) return;

  // Totals by country only. Used until /api/gifts answers.
  var SNAPSHOT_DATE = '25 Dec 2026';
  var SNAPSHOT = {
    given_cents: 72950, people: 38,
    places: [
      ['ET', 20000, 2], ['HK', 10000, 1], ['IN', 5050, 6], ['PR', 5000, 1], ['ZW', 5000, 2],
      ['KE', 3000, 2], ['PA', 3000, 2], ['PK', 3000, 2], ['IL', 2500, 1], ['LB', 2500, 1],
      ['MX', 2500, 1], ['SO', 2500, 1], ['GE', 1500, 1], ['UA', 1000, 1], ['EC', 700, 2],
      ['US', 600, 2], ['BL', 500, 1], ['CR', 500, 1], ['GY', 500, 1], ['IQ', 500, 1],
      ['KH', 500, 1], ['LK', 500, 1], ['PH', 500, 1], ['PS', 500, 1], ['SN', 500, 1],
      ['SY', 500, 1], ['MA', 100, 1]
    ].map(function (p) { return { place: p[0], cents: p[1], people: p[2] }; })
  };
  var SHORT = { HK: 'Hong Kong', MO: 'Macao', PS: 'Palestine', BL: 'St. Barts', US: 'United States', GB: 'United Kingdom' };
  var regions = null;
  try { regions = new Intl.DisplayNames(['en'], { type: 'region' }); } catch (e) { /* codes are shown instead */ }

  function nameOf(place) {
    if (!/^[A-Za-z]{2}$/.test(place)) return place;
    var code = place.toUpperCase();
    if (SHORT[code]) return SHORT[code];
    try { return (regions && regions.of(code)) || code; } catch (e) { return code; }
  }
  function money(cents) {
    var whole = cents % 100 === 0;
    return '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
  }
  function givers(n) { return n + (n === 1 ? ' giver' : ' givers'); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function fill(id, text) { var n = document.getElementById(id); if (n) n.textContent = text; }

  // ---------- Markup ----------
  var HINT = 'Point at or tap a blob to see its country. Drag one to throw it.';
  var stage = el('div', 'tank-stage');
  var canvas = el('canvas');
  var ctx = canvas.getContext('2d');
  var caption = el('p', 'tank-caption', HINT);
  var note = el('p', 'tank-note', 'Bigger blob, more dollars. The smallest ones are drawn slightly larger so you can see them.');
  var details = el('details', 'tank-list');
  var list = el('ol');
  list.setAttribute('role', 'list');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Pile of jelly blobs, one per country, sized by dollars given. The same figures are in the list below.');
  details.append(el('summary', '', 'See all countries as a list'), list);
  stage.append(canvas);
  root.replaceChildren(stage, caption, note, details);

  // ---------- State ----------
  var TONES = {
    blue: { base: '#12b4ff', light: '#55d8ff', shade: '#0b8fdc', text: '#000' },
    pink: { base: '#ffabb5', light: '#ffd0d6', shade: '#f28a98', text: '#000' },
    black: { base: '#000', light: '#3d3d3d', shade: '#000', text: '#fff' }
  };
  var PINK = [1, 7, 12, 18, 24], BLACK = [4, 10, 16];
  var FONT = '"Grandstander", sans-serif';
  var GRAVITY = 2300, SUBSTEPS = 8, DT = 1 / 60, H = DT / SUBSTEPS;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  var blobs = [], W = 0, HT = 0, dpr = 1;
  var started = false, visible = false, raf = 0, last = 0, acc = 0, calm = 0, awakeFor = 0;
  var drag = null, active = null;
  var seed = 11;
  function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }

  // ---------- Data ----------
  function setData(data, asOf) {
    fill('gift-total', '$' + Math.floor(data.given_cents / 100).toLocaleString('en-US'));
    fill('gift-people', data.people.toLocaleString('en-US'));
    fill('gift-places', String(data.places.length));
    fill('gift-asof', asOf);

    var sorted = data.places.slice().sort(function (a, b) { return b.cents - a.cents; });
    list.replaceChildren.apply(list, sorted.map(function (p) {
      var li = el('li');
      li.append(el('span', 'place', nameOf(p.place)), el('span', 'sum', money(p.cents)), el('span', 'givers', givers(p.people)));
      return li;
    }));

    var old = new Map(blobs.map(function (b) { return [b.place, b]; }));
    var fresh = [], changed = old.size !== sorted.length;
    blobs = sorted.map(function (p, i) {
      var b = old.get(p.place);
      if (!b) {
        b = {
          place: p.place, name: nameOf(p.place), x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, r: 0,
          s: 0, sv: 0, a: 0,
          tone: PINK.indexOf(i % 27) >= 0 ? 'pink' : BLACK.indexOf(i % 27) >= 0 ? 'black' : 'blue'
        };
        fresh.push(b);
      } else if (b.cents !== p.cents) changed = true;
      b.cents = p.cents; b.people = p.people; b.rank = i;
      return b;
    });
    if (active && blobs.indexOf(active) < 0) setActive(null);
    if (drag && blobs.indexOf(drag.b) < 0) drag = null;
    if (active) setActive(active, true);
    if (!W || !(changed || fresh.length)) return;
    size();
    if (started) { spawn(fresh); wake(); }
  }

  // One area-per-dollar scale for every blob, solved so the pile fills half the tank.
  function size() {
    if (!blobs.length) return;
    var min = Math.max(10, Math.min(16, W / 80)), goal = W * HT * 0.5;
    var top = Math.sqrt(blobs[0].cents), lo = 0, hi = HT * 0.4 / top, i;
    hi = Math.min(hi, W * 0.4 / top);
    function area(k) {
      return blobs.reduce(function (t, b) { var r = Math.max(min, k * Math.sqrt(b.cents)); return t + Math.PI * r * r; }, 0);
    }
    if (area(hi) > goal) for (i = 0; i < 30; i++) { var mid = (lo + hi) / 2; if (area(mid) > goal) hi = mid; else lo = mid; }
    blobs.forEach(function (b) { b.r = Math.max(min, hi * Math.sqrt(b.cents)); b.label = null; });
  }

  // Stack new blobs above the tank without overlaps, so they rain in.
  function spawn(set) {
    var placed = blobs.filter(function (b) { return set.indexOf(b) < 0; });
    set.map(function (b) { return [rnd(), b]; }).sort(function (a, b) { return a[0] - b[0]; }).forEach(function (pair) {
      var b = pair[1], hit = true, guard = 0;
      b.x = b.r + rnd() * (W - 2 * b.r);
      b.y = -b.r - 10;
      while (hit && guard++ < 2000) {
        hit = placed.some(function (o) { return Math.hypot(o.x - b.x, o.y - b.y) < o.r + b.r + 4; });
        if (hit) b.y -= 12;
      }
      b.vx = (rnd() - 0.5) * 80; b.vy = 0; b.s = b.sv = 0;
      placed.push(b);
    });
  }

  // ---------- Physics ----------
  function dent(b, speed, angle) {
    if (speed < 90 || reduced.matches) return;
    b.a = angle;
    b.sv += Math.min(speed / 1500, 1) * 3.2;
  }
  function bounce(b, nx, ny, was) {
    // n points away from the surface; "was" is the speed into it before the hit.
    var vn = b.vx * nx + b.vy * ny;
    if (was > 70) { var add = was * 0.28 - vn; if (add > 0) { b.vx += nx * add; b.vy += ny * add; } }
    var tx = -ny, ty = nx, vt = b.vx * tx + b.vy * ty;
    b.vx -= tx * vt * 0.02; b.vy -= ty * vt * 0.02;
    dent(b, was, Math.atan2(ny, nx));
  }
  function substep() {
    var n = blobs.length, hits = [], i, j, k, a, b;
    for (i = 0; i < n; i++) {
      b = blobs[i];
      if (drag && drag.b === b) {
        b.vx = (drag.x - b.x) * 22; b.vy = (drag.y - b.y) * 22;
        var sp = Math.hypot(b.vx, b.vy); if (sp > 2400) { b.vx *= 2400 / sp; b.vy *= 2400 / sp; }
      } else b.vy += GRAVITY * H;
      b.ox = b.vx; b.oy = b.vy;
      b.px = b.x; b.py = b.y;
      b.x += b.vx * H; b.y += b.vy * H;
      b.wall = b.floor = 0;
    }
    for (k = 0; k < 4; k++) {
      for (i = 0; i < n; i++) {
        a = blobs[i];
        for (j = i + 1; j < n; j++) {
          b = blobs[j];
          var dx = b.x - a.x, dy = b.y - a.y, min = a.r + b.r, d2 = dx * dx + dy * dy;
          if (d2 >= min * min) continue;
          var d = Math.sqrt(d2) || 0.01, nx = d2 ? dx / d : 1, ny = dy / d;
          var ma = 1 / (a.r * a.r), mb = 1 / (b.r * b.r);
          if (drag && drag.b === a) ma *= 0.15;
          if (drag && drag.b === b) mb *= 0.15;
          // Limit each push so overlaps after a resize ease apart instead of exploding.
          var push = Math.min(min - d, 2.5) / (ma + mb);
          a.x -= nx * push * ma; a.y -= ny * push * ma;
          b.x += nx * push * mb; b.y += ny * push * mb;
          if (k === 0) hits.push(a, b, nx, ny, ma, mb);
        }
      }
      for (i = 0; i < n; i++) {
        b = blobs[i];
        if (b.x < b.r) { b.x = b.r; b.wall = 1; } else if (b.x > W - b.r) { b.x = W - b.r; b.wall = -1; }
        if (b.y > HT - b.r) { b.y = HT - b.r; b.floor = 1; }
        else if (drag && drag.b === b && b.y < b.r) b.y = b.r;
      }
    }
    for (i = 0; i < n; i++) {
      b = blobs[i];
      b.vx = (b.x - b.px) / H * 0.9995; b.vy = (b.y - b.py) / H * 0.9995;
      if (b.floor) bounce(b, 0, -1, b.oy);
      if (b.wall) bounce(b, b.wall, 0, -b.ox * b.wall);
    }
    for (i = 0; i < hits.length; i += 6) {
      a = hits[i]; b = hits[i + 1];
      var hx = hits[i + 2], hy = hits[i + 3], wa = hits[i + 4], wb = hits[i + 5], ws = wa + wb;
      var into = (a.ox - b.ox) * hx + (a.oy - b.oy) * hy;
      var rvx = b.vx - a.vx, rvy = b.vy - a.vy, out = rvx * hx + rvy * hy;
      if (into > 70 && out < into * 0.28) {
        var imp = (into * 0.28 - out) / ws;
        a.vx -= hx * imp * wa; a.vy -= hy * imp * wa; b.vx += hx * imp * wb; b.vy += hy * imp * wb;
      }
      // Friction along the contact, plus damping so a resting pile goes quiet.
      var tv = (-rvx * hy + rvy * hx) * 0.03 / ws;
      a.vx += -hy * tv * wa; a.vy += hx * tv * wa; b.vx -= -hy * tv * wb; b.vy -= hx * tv * wb;
      var ang = Math.atan2(hy, hx);
      dent(a, into * wa / ws, ang); dent(b, into * wb / ws, ang);
    }
  }
  function step() {
    var i, b, fastest = 0;
    for (i = 0; i < SUBSTEPS; i++) substep();
    for (i = 0; i < blobs.length; i++) {
      b = blobs[i];
      b.sv += (-420 * b.s - 11 * b.sv) * DT;
      b.s = Math.max(-0.16, Math.min(0.16, b.s + b.sv * DT));
      fastest = Math.max(fastest, Math.hypot(b.vx, b.vy), Math.abs(b.s) * 1500, Math.abs(b.sv) * 60);
      if (b.y < -b.r) fastest = 1e4;
    }
    awakeFor += DT;
    calm = fastest < (awakeFor > 8 ? 40 : 9) ? calm + 1 : 0;
    return calm > 24 && !drag;
  }
  function rest() { blobs.forEach(function (b) { b.vx = b.vy = b.s = b.sv = 0; }); }
  function settle() { for (var i = 0; i < 900; i++) if (step()) break; rest(); draw(); }

  function wake() {
    calm = 0; awakeFor = 0;
    if (reduced.matches && !drag) { settle(); return; }
    run();
  }
  function run() { if (!raf && visible && started) { last = 0; acc = 0; raf = requestAnimationFrame(frame); } }
  function frame(t) {
    raf = 0;
    if (!visible) return;
    acc += last ? Math.min((t - last) / 1000, 0.05) : DT;
    last = t;
    var asleep = false;
    while (acc >= DT && !asleep) { asleep = step(); acc -= DT; }
    if (asleep) rest();
    draw();
    if (!asleep) raf = requestAnimationFrame(frame);
  }

  // ---------- Drawing ----------
  function fits(text, y, r, max, min) {
    // Largest font size at which text stays inside the circle at height y.
    ctx.font = '700 100px ' + FONT;
    var w = ctx.measureText(text).width / 100, s = max;
    for (; s >= min; s -= 0.5) {
      var edge = Math.abs(y) + s * 0.4;
      if (edge < r * 0.92 && w * s <= 2 * Math.sqrt(r * r * 0.846 - edge * edge)) return s;
    }
    return 0;
  }
  function layout(b) {
    var r = b.r, sum = money(b.cents), l = { sum: sum, face: false, rows: [] };
    var wantFace = b.tone === 'blue' && b.rank < 9 && r >= 46;
    function pair(y1, y2, max1, max2) {
      var n = fits(b.name, y1, r, max1, 11.5), m = fits(sum, y2, r, max2, 11.5);
      return n && m ? [[b.name, y1, n], [sum, y2, m]] : null;
    }
    if (wantFace) { l.rows = pair(r * 0.24, r * 0.55, Math.min(r * 0.27, 40), Math.min(r * 0.25, 36)) || []; l.face = l.rows.length > 0; }
    if (!l.rows.length) l.rows = pair(-r * 0.17, r * 0.2, Math.min(r * 0.34, 40), Math.min(r * 0.34, 40)) || [];
    if (!l.rows.length) { var s = fits(sum, 0, r, Math.min(r * 0.7, 22), 11); if (s) l.rows = [[sum, 0, s]]; }
    return l;
  }
  function dot(x, y, r, color) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
  function face(r) {
    var y = -r * 0.3, dx = r * 0.3;
    [-1, 1].forEach(function (s) {
      dot(s * r * 0.45, y + r * 0.2, r * 0.095, '#ffabb5');
      ctx.fillStyle = '#0b2233';
      ctx.beginPath(); ctx.ellipse(s * dx, y, r * 0.072, r * 0.102, 0, 0, 7); ctx.fill();
      dot(s * dx - r * 0.018, y - r * 0.04, r * 0.027, '#fff');
    });
    ctx.strokeStyle = '#0b2233'; ctx.lineWidth = r * 0.038; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, y + r * 0.06, r * 0.14, 0.45, Math.PI - 0.45); ctx.stroke();
  }
  function paint(b) {
    var t = TONES[b.tone], r = b.r;
    if (!b.label) b.label = layout(b);
    ctx.save();
    ctx.translate(b.x, b.y);
    if (b.s) { ctx.rotate(b.a); ctx.scale(1 - b.s, 1 + b.s); ctx.rotate(-b.a); }
    ctx.save();
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.clip();
    ctx.fillStyle = t.light; ctx.fillRect(-r, -r, 2 * r, 2 * r);
    dot(r * 0.06, r * 0.06, r, t.base);
    ctx.fillStyle = t.shade;
    ctx.beginPath(); ctx.rect(-2 * r, -2 * r, 4 * r, 4 * r); ctx.arc(-r * 0.09, -r * 0.09, r, 0, Math.PI * 2); ctx.fill('evenodd');
    ctx.restore();
    if (b === active) {
      ctx.strokeStyle = b.tone === 'black' ? '#12b4ff' : '#000'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, r - 1.5, 0, 7); ctx.stroke();
    }
    if (b.label.face) face(r);
    ctx.fillStyle = t.text; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    b.label.rows.forEach(function (row) { ctx.font = '700 ' + row[2] + 'px ' + FONT; ctx.fillText(row[0], 0, row[1] + row[2] * 0.06); });
    ctx.restore();
  }
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, HT);
    if (!started) return;
    blobs.forEach(function (b) { if (b !== active) paint(b); });
    if (active) paint(active);
  }
  function redraw() { if (!raf) draw(); }

  // ---------- Pointer ----------
  function setActive(b, force) {
    if (b === active && !force) return;
    active = b;
    caption.textContent = b ? b.name + ': ' + money(b.cents) + ', ' + givers(b.people) : HINT;
    redraw();
  }
  function at(e) { var q = canvas.getBoundingClientRect(); return { x: e.clientX - q.left, y: e.clientY - q.top }; }
  function pick(p, pad) {
    var best = null, gap = pad;
    blobs.forEach(function (b) { var d = Math.hypot(b.x - p.x, b.y - p.y) - b.r; if (d < gap) { gap = d; best = b; } });
    return best;
  }
  // Only a touch that lands on a blob stops the page from scrolling.
  canvas.addEventListener('touchstart', function (e) {
    if (started && e.touches.length === 1 && pick(at(e.touches[0]), 4)) e.preventDefault();
  }, { passive: false });
  canvas.addEventListener('pointerdown', function (e) {
    if (!started || drag || e.button) return;
    var p = at(e), b = pick(p, e.pointerType === 'touch' ? 4 : 1);
    setActive(b);
    if (!b) return;
    drag = { b: b, id: e.pointerId, dx: b.x - p.x, dy: b.y - p.y, x: b.x, y: b.y };
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
    canvas.style.cursor = 'grabbing';
    wake();
  });
  canvas.addEventListener('pointermove', function (e) {
    var p = at(e);
    if (drag) {
      if (e.pointerId === drag.id) { drag.x = p.x + drag.dx; drag.y = p.y + drag.dy; }
      return;
    }
    if (e.pointerType === 'touch' || !started) return;
    var b = pick(p, 1);
    canvas.style.cursor = b ? 'grab' : '';
    setActive(b);
  });
  function release(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var b = drag.b, sp = Math.hypot(b.vx, b.vy);
    if (sp > 1700) { b.vx *= 1700 / sp; b.vy *= 1700 / sp; }
    drag = null;
    canvas.style.cursor = '';
    wake();
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('lostpointercapture', release);
  canvas.addEventListener('pointerleave', function (e) { if (!drag && e.pointerType !== 'touch') setActive(null); });

  // ---------- Lifecycle ----------
  function resize() {
    var w = stage.clientWidth, h = stage.clientHeight, d = Math.min(window.devicePixelRatio || 1, 2);
    if (!w || !h || (w === W && h === HT && d === dpr)) return;
    var ow = W, oh = HT;
    W = w; HT = h; dpr = d;
    canvas.width = Math.round(w * d); canvas.height = Math.round(h * d);
    size();
    if (started && ow) {
      blobs.forEach(function (b) { b.x *= w / ow; b.y = h - (oh - b.y) * (h / oh); });
      draw();
      wake();
    }
  }
  function start() {
    if (started || !W) return;
    started = true;
    spawn(blobs);
    wake();
  }

  setData(SNAPSHOT, 'Snapshot from ' + SNAPSHOT_DATE);
  resize();
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(stage);
  window.addEventListener('resize', resize);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      var e = entries[entries.length - 1];
      visible = e.isIntersecting;
      if (visible && !started && (e.intersectionRatio >= 0.25 || reduced.matches)) start();
      else if (visible && started) run();
    }, { threshold: [0, 0.25] }).observe(stage);
  } else { visible = true; start(); }

  if (document.fonts) {
    var relabel = function () { blobs.forEach(function (b) { b.label = null; }); redraw(); };
    // Canvas text alone does not make the browser fetch a web font.
    document.fonts.load('700 20px "Grandstander"').then(relabel, function () {});
    document.fonts.ready.then(relabel);
  }

  function valid(d) {
    function num(v) { return typeof v === 'number' && isFinite(v) && v >= 0; }
    return d && num(d.given_cents) && num(d.people) && Array.isArray(d.places) && d.places.length > 0 &&
      d.places.every(function (p) { return p && typeof p.place === 'string' && num(p.cents) && p.cents > 0 && num(p.people); });
  }
  fetch('/api/gifts', { headers: { accept: 'application/json' } })
    .then(function (r) { if (!r.ok) throw new Error('unavailable'); return r.json(); })
    .then(function (d) { if (valid(d)) setData(d, 'Live from jellyjelly.com, refreshed every few minutes'); })
    .catch(function () { /* the snapshot stays */ });
})();
