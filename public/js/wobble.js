/* $wobbles jelly: deforms the mascot image as a spring mesh. No dependencies. */
(function () {
  'use strict';

  // Lengths are fractions of the mascot's square, times are seconds.
  var CFG = {
    grid: 28,            // cells per side
    overscan: 0.25,      // extra canvas on each side
    step: 1 / 180,       // physics timestep
    maxFrame: 0.05,      // most time simulated per frame
    restHead: 230,       // pull back to the rest pose (higher = stiffer, faster ring)
    restLegs: 80,
    linkHead: 2600,      // pull between neighbours (higher = wider, smoother stretch)
    linkLegs: 1500,
    damping: 4.4,        // overall decay (lower = rings longer)
    viscosity: 12,       // damps the difference between neighbours, keeps the art smooth
    grabForce: 2200,
    grabRadius: 0.23,
    grabMax: 0.23,       // furthest a drag can stretch
    nudge: 3.2,          // hover push
    nudgeRadius: 0.13,
    tap: 1.5,
    jolt: 1.5,
    maxOffset: 0.34,
    maxSpeed: 9,
    swayAmp: 0.02,       // idle tentacle sway
    swaySpeed: 1.9,
    floatAmp: 0.011,     // idle bob
    tilt: 0.014          // idle tilt, radians
  };

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function smooth(a, b, v) { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); }

  /* ---------- physics: offsets from the rest pose ---------- */

  function Jelly() {
    var side = CFG.grid + 1, n = side * side, i, x, y;
    this.n = n;
    this.rx = new Float32Array(n); this.ry = new Float32Array(n);
    this.dx = new Float32Array(n); this.dy = new Float32Array(n);
    this.vx = new Float32Array(n); this.vy = new Float32Array(n);
    this.rest = new Float32Array(n); this.link = new Float32Array(n);
    this.legs = new Float32Array(n);
    this.grab = new Float32Array(n);
    this.near = new Uint16Array(n * 4);
    this.held = false;
    this.gx = 0; this.gy = 0;
    for (y = 0; y < side; y++) {
      for (x = 0; x < side; x++) {
        i = y * side + x;
        this.rx[i] = x / CFG.grid;
        this.ry[i] = y / CFG.grid;
        var soft = smooth(0.5, 0.85, this.ry[i]);
        this.rest[i] = CFG.restHead + (CFG.restLegs - CFG.restHead) * soft;
        this.link[i] = CFG.linkHead + (CFG.linkLegs - CFG.linkHead) * soft;
        this.legs[i] = smooth(0.56, 1, this.ry[i]);
        // A missing neighbour points back at itself, so it adds no force.
        this.near[i * 4] = x > 0 ? i - 1 : i;
        this.near[i * 4 + 1] = x < side - 1 ? i + 1 : i;
        this.near[i * 4 + 2] = y > 0 ? i - side : i;
        this.near[i * 4 + 3] = y < side - 1 ? i + side : i;
      }
    }
  }

  Jelly.prototype.reset = function () {
    this.dx.fill(0); this.dy.fill(0); this.vx.fill(0); this.vy.fill(0);
  };

  Jelly.prototype.step = function (h) {
    var dx = this.dx, dy = this.dy, vx = this.vx, vy = this.vy, near = this.near;
    var i, j, a, b, c, d, k, l, damp, g, ax, ay, m, s, ok = true;
    for (i = 0, j = 0; i < this.n; i++, j += 4) {
      a = near[j]; b = near[j + 1]; c = near[j + 2]; d = near[j + 3];
      k = this.rest[i]; l = this.link[i]; damp = CFG.damping;
      ax = l * (dx[a] + dx[b] + dx[c] + dx[d] - 4 * dx[i]) - k * dx[i] +
        CFG.viscosity * (vx[a] + vx[b] + vx[c] + vx[d] - 4 * vx[i]);
      ay = l * (dy[a] + dy[b] + dy[c] + dy[d] - 4 * dy[i]) - k * dy[i] +
        CFG.viscosity * (vy[a] + vy[b] + vy[c] + vy[d] - 4 * vy[i]);
      if (this.held) {
        g = this.grab[i]; // the target fades out with distance too, so the mesh never folds
        ax += CFG.grabForce * g * (this.gx * g - dx[i]);
        ay += CFG.grabForce * g * (this.gy * g - dy[i]);
        damp += 30 * g;
      }
      vx[i] += (ax - damp * vx[i]) * h;
      vy[i] += (ay - damp * vy[i]) * h;
    }
    for (i = 0; i < this.n; i++) {
      s = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]);
      if (s > CFG.maxSpeed) { vx[i] *= CFG.maxSpeed / s; vy[i] *= CFG.maxSpeed / s; }
      dx[i] += vx[i] * h;
      dy[i] += vy[i] * h;
      m = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]);
      if (m > CFG.maxOffset) { dx[i] *= CFG.maxOffset / m; dy[i] *= CFG.maxOffset / m; }
      if (!(m < 1e6) || !(s < 1e6)) ok = false;
    }
    if (!ok) this.reset();
  };

  Jelly.prototype.hold = function (px, py) {
    var r2 = 2 * CFG.grabRadius * CFG.grabRadius, i, x, y;
    for (i = 0; i < this.n; i++) {
      x = this.rx[i] + this.dx[i] - px;
      y = this.ry[i] + this.dy[i] - py;
      this.grab[i] = Math.exp(-(x * x + y * y) / r2);
    }
    this.held = true;
    this.gx = this.gy = 0;
  };

  Jelly.prototype.pull = function (x, y) {
    var len = Math.sqrt(x * x + y * y);
    if (!(len < 1e6)) return;
    // Resists more the further it goes, and never passes grabMax.
    var s = len > 1e-5 ? CFG.grabMax * Math.tanh(len / CFG.grabMax) / len : 1;
    this.gx = x * s; this.gy = y * s;
  };

  Jelly.prototype.release = function () { this.held = false; };

  // Push along the pointer's path from (x0, y0) to (x1, y1).
  Jelly.prototype.nudge = function (x0, y0, x1, y1) {
    var mx = x1 - x0, my = y1 - y0, l2 = mx * mx + my * my;
    if (!(l2 > 1e-9 && l2 < 4)) return;
    var len = Math.sqrt(l2), gain = CFG.nudge * Math.min(1, 0.3 / len);
    var r2 = 2 * CFG.nudgeRadius * CFG.nudgeRadius, i, t, x, y, w;
    for (i = 0; i < this.n; i++) {
      x = this.rx[i] - x0; y = this.ry[i] - y0;
      t = clamp((x * mx + y * my) / l2, 0, 1);
      x -= mx * t; y -= my * t;
      w = gain * Math.exp(-(x * x + y * y) / r2);
      this.vx[i] += mx * w; this.vy[i] += my * w;
    }
  };

  // A finger prod: a dent that pushes the jelly away from the point.
  Jelly.prototype.tap = function (px, py) {
    var i, x, y, w;
    for (i = 0; i < this.n; i++) {
      x = this.rx[i] - px; y = this.ry[i] - py;
      w = CFG.tap * Math.exp(-(x * x + y * y) / 0.06);
      this.vx[i] += w * (x * 5 + (0.5 - px) * 0.8);
      this.vy[i] += w * (y * 5 + 0.7);
    }
  };

  // Whole body squash plus a sideways lurch.
  Jelly.prototype.jolt = function (strength) {
    var s = CFG.jolt * strength, dir = Math.random() < 0.5 ? -1 : 1, i, x, up;
    for (i = 0; i < this.n; i++) {
      x = this.rx[i] - 0.5; up = 1 - this.ry[i];
      this.vx[i] += s * (x * 1.3 + dir * (0.35 * up + 0.7 * this.legs[i]));
      this.vy[i] += s * (up * 1.1 - 0.35 * this.legs[i]);
    }
  };

  Jelly.prototype.quiet = function () {
    if (this.held) return false;
    for (var i = 0; i < this.n; i++) {
      if (Math.abs(this.dx[i]) + Math.abs(this.dy[i]) > 4e-4 ||
        Math.abs(this.vx[i]) + Math.abs(this.vy[i]) > 4e-3) return false;
    }
    return true;
  };

  // Clip-space vertices. Idle motion is added here, not simulated: the head only
  // moves rigidly (bob and tilt), so the face keeps its drawn shape.
  Jelly.prototype.write = function (out, time, idle, lead) {
    var scale = 2 / (1 + 2 * CFG.overscan);
    var bob = idle * CFG.floatAmp * Math.sin(time * 1.25);
    var drift = idle * CFG.floatAmp * 0.5 * Math.sin(time * 0.8 + 1);
    var tilt = idle * CFG.tilt * Math.sin(time * 0.95);
    var i, x, y, w, ph;
    for (i = 0; i < this.n; i++) {
      x = this.rx[i]; y = this.ry[i];
      w = idle * CFG.swayAmp * this.legs[i];
      ph = time * CFG.swaySpeed - y * 5;
      var ox = this.dx[i] + this.vx[i] * lead + drift - (y - 0.45) * tilt +
        w * (Math.sin(ph + x * 2.4) + 0.35 * Math.sin(ph * 1.7 + x * 5));
      var oy = this.dy[i] + this.vy[i] * lead + bob + (x - 0.5) * tilt +
        w * 0.6 * Math.sin(ph * 0.9 + x * 6.5);
      out[i * 2] = (x + ox - 0.5) * scale;
      out[i * 2 + 1] = (0.5 - y - oy) * scale;
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = { Jelly: Jelly, CFG: CFG };
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  /* ---------- rendering ---------- */

  var VERT = 'attribute vec2 p;attribute vec2 t;varying vec2 v;' +
    'void main(){v=t;gl_Position=vec4(p,0.,1.);}';
  var FRAG = 'precision mediump float;varying vec2 v;uniform sampler2D s;' +
    'void main(){gl_FragColor=texture2D(s,v,-.5);}'; // output is premultiplied

  function createRenderer(gl, image, jelly) {
    var isGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;

    function shader(type, src) {
      var sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    }
    var prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('wobble: shader failed');
    gl.useProgram(prog);

    var i, x, y, side = CFG.grid + 1;
    var uv = new Float32Array(jelly.n * 2);
    for (i = 0; i < jelly.n; i++) { uv[i * 2] = jelly.rx[i]; uv[i * 2 + 1] = jelly.ry[i]; }
    var index = [];
    for (y = 0; y < CFG.grid; y++) {
      for (x = 0; x < CFG.grid; x++) {
        i = y * side + x;
        index.push(i, i + 1, i + side, i + 1, i + side + 1, i + side);
      }
    }

    var locT = gl.getAttribLocation(prog, 't'), locP = gl.getAttribLocation(prog, 'p');
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(locT);
    gl.vertexAttribPointer(locT, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW);

    var verts = new Float32Array(jelly.n * 2);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); // stays bound for draw()
    gl.bufferData(gl.ARRAY_BUFFER, verts.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(locP);
    gl.vertexAttribPointer(locP, 2, gl.FLOAT, false, 0, 0);

    var source = image;
    if (!isGL2) { // WebGL1 only makes mipmaps for power-of-two textures
      source = document.createElement('canvas');
      source.width = source.height = 1024;
      source.getContext('2d').drawImage(image, 0, 0, 1024, 1024);
    }
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
    if (gl.getError()) throw new Error('wobble: WebGL setup failed');

    return function draw(time, idle, lead) {
      jelly.write(verts, time, idle, lead);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, verts);
      gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0);
    };
  }

  /* ---------- one mascot ---------- */

  var calm = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var instances = [];

  function mount(box, img, image) {
    var canvas = document.createElement('canvas');
    var opts = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false };
    var gl = canvas.getContext('webgl2', opts) || canvas.getContext('webgl', opts);
    if (!gl) return;

    var jelly = new Jelly();
    var draw = createRenderer(gl, image, jelly);
    var oldOpacity = img.style.opacity, oldTransition = img.style.transition;
    var raf = 0, last = 0, acc = 0, time = 0;
    var idle = calm.matches ? 0 : 1;
    var visible = !('IntersectionObserver' in window);

    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;display:block;margin:0;max-width:none;max-height:none;' +
      'pointer-events:none;left:' + -CFG.overscan * 100 + '%;top:' + -CFG.overscan * 100 + '%;' +
      'width:' + (1 + 2 * CFG.overscan) * 100 + '%;height:' + (1 + 2 * CFG.overscan) * 100 + '%';

    function paint() { if (draw) draw(time, idle, acc); }

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var size = clamp(Math.round(box.clientWidth * (1 + 2 * CFG.overscan) * dpr), 1, 2048);
      if (canvas.width !== size) {
        canvas.width = canvas.height = size;
        paint();
      }
    }

    function frame(now) {
      raf = 0;
      if (!draw || !visible || document.hidden) return;
      var dt = last ? clamp((now - last) / 1000, 0, CFG.maxFrame) : 0;
      last = now;
      time += dt;
      idle += ((calm.matches ? 0 : 1) - idle) * Math.min(1, dt * 4);
      for (acc += dt; acc >= CFG.step; acc -= CFG.step) jelly.step(CFG.step);
      if (calm.matches && idle < 0.002 && jelly.quiet()) {
        idle = 0;
        jelly.reset();
        paint();
        return; // nothing moves until the next touch
      }
      paint();
      raf = requestAnimationFrame(frame);
    }

    function wake() {
      if (raf || !draw || !visible || document.hidden) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    }

    function show() {
      img.style.transition = 'none';
      img.style.opacity = '0';
      canvas.style.visibility = 'visible';
    }
    function fallback() {
      img.style.opacity = oldOpacity;
      img.style.transition = oldTransition;
      canvas.style.visibility = 'hidden';
    }

    canvas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      draw = null;
      endDrag();
      fallback();
    });
    canvas.addEventListener('webglcontextrestored', function () {
      try {
        draw = createRenderer(gl, image, jelly);
        jelly.reset();
        paint();
        show();
        wake();
      } catch (err) { draw = null; }
    });

    /* pointer */
    var dragId = null, startX = 0, startY = 0, startT = 0, moved = 0, hover = null;

    function at(e) {
      var r = box.getBoundingClientRect();
      return { x: (e.clientX - r.left) / (r.width || 1), y: (e.clientY - r.top) / (r.height || 1) };
    }
    function endDrag() {
      dragId = null;
      hover = null;
      jelly.release();
      box.style.cursor = 'grab';
    }

    box.style.touchAction = 'pan-y'; // the page still scrolls vertically
    box.style.cursor = 'grab';
    box.style.userSelect = box.style.webkitUserSelect = 'none';
    box.style.webkitTouchCallout = 'none';
    box.addEventListener('dragstart', function (e) { e.preventDefault(); });

    box.addEventListener('pointerdown', function (e) {
      if (!draw || dragId !== null || e.button > 0) return;
      var p = at(e);
      dragId = e.pointerId;
      startX = p.x; startY = p.y; startT = e.timeStamp; moved = 0;
      try { box.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
      jelly.hold(p.x, p.y);
      box.style.cursor = 'grabbing';
      wake();
    });
    box.addEventListener('pointermove', function (e) {
      if (!draw) return;
      var p = at(e);
      if (e.pointerId === dragId) {
        var x = p.x - startX, y = p.y - startY;
        moved = Math.max(moved, Math.abs(x) + Math.abs(y));
        jelly.pull(x, y);
        wake();
      } else if (dragId === null && e.pointerType !== 'touch' && !calm.matches) {
        if (hover) jelly.nudge(hover.x, hover.y, p.x, p.y);
        hover = p;
      }
    });
    box.addEventListener('pointerup', function (e) {
      if (e.pointerId !== dragId) return;
      var tapped = moved < 0.03 && e.timeStamp - startT < 350;
      endDrag();
      if (tapped) jelly.tap(startX, startY);
      wake();
    });
    function cancel(e) { if (e.pointerId === dragId) endDrag(); }
    box.addEventListener('pointercancel', cancel);
    box.addEventListener('lostpointercapture', cancel);
    box.addEventListener('pointerleave', function () { hover = null; });

    /* lifecycle */
    box.appendChild(canvas);
    resize();
    paint();
    show();
    if ('ResizeObserver' in window) new ResizeObserver(resize).observe(box);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', wake);
    if (calm.addEventListener) calm.addEventListener('change', wake);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        visible = entries[entries.length - 1].isIntersecting;
        wake();
      }, { rootMargin: '15%' }).observe(box);
    }
    wake();

    instances.push(function (strength) {
      if (!draw || !visible) return;
      jelly.jolt(strength);
      wake();
    });
  }

  function setup(box) {
    var img = box.querySelector('img');
    if (!img || box.hasAttribute('data-wobble-on')) return;
    box.setAttribute('data-wobble-on', '');
    var image = new Image();
    image.onload = function () {
      try { mount(box, img, image); } catch (err) { /* the plain image stays */ }
    };
    image.src = img.currentSrc || img.src;
  }

  window.wobblePoke = function (strength) {
    var s = strength === undefined ? 1 : Number(strength);
    if (!isFinite(s)) s = 1;
    s = clamp(s, 0, 3);
    instances.forEach(function (poke) { poke(s); });
  };

  function init() { Array.prototype.forEach.call(document.querySelectorAll('[data-wobble]'), setup); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
