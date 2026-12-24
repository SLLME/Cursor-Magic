(() => {
  if (window.__cursorMagicLoaded) return;
  window.__cursorMagicLoaded = true;

  const DEFAULT_THEME = 'rainbow';
  const THEMES = {
    rainbow: { hues: [0, 360] },
    ocean:   { hues: [170, 240] },
    sunset:  { hues: [0, 55] },
    aurora:  { hues: [120, 300] },
    sakura:  { hues: [290, 350] }
  };

  const reduceMotion = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const state = {
    theme: DEFAULT_THEME,
    mx: -100,
    my: -100,
    hover: false,
    pressed: false,
    visible: false,
    speed: 0,
    lastPoint: null,
    pendingPoint: null
  };

  const host = document.createElement('div');
  host.id = '__cursor-magic-host__';
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;opacity:0;contain:strict;';
  const shadow = host.attachShadow({ mode: 'open' });

  const styleEl = document.createElement('style');
  styleEl.textContent = [
    'canvas { position: fixed; left: 0; top: 0; width: 0; height: 0; pointer-events: none; }',
    '.cm-spark, .cm-burst { position: fixed; top: 0; left: 0; pointer-events: none; box-sizing: border-box; }',
    '.cm-spark {',
    '  width: 15px; height: 19px;',
    '  clip-path: polygon(54% 0, 61% 39%, 100% 48%, 61% 57%, 50% 100%, 42% 61%, 0 53%, 42% 43%);',
    '  background: linear-gradient(145deg, #fff 0%, #fff 17%, var(--cursor-color) 78%);',
    '  filter: drop-shadow(0 1px 1px rgba(8,12,24,.86)) drop-shadow(0 0 5px var(--cursor-color));',
    '  transition: width .14s cubic-bezier(.2,.8,.2,1), height .14s cubic-bezier(.2,.8,.2,1), filter .14s ease;',
    '}',
    '.cm-burst { width: 25px; height: 25px; transform: translate(-50%,-50%); }',
    '.cm-burst::before, .cm-burst::after {',
    '  content: ""; position: absolute; inset: 0;',
    '  clip-path: polygon(50% 0, 58% 40%, 100% 50%, 58% 60%, 50% 100%, 42% 60%, 0 50%, 42% 40%);',
    '  background: var(--ripple-color);',
    '  animation: cm-burst .46s cubic-bezier(.16,.7,.3,1) forwards;',
    '}',
    '.cm-burst::after { inset: 4px; opacity: .72; filter: blur(2px); animation-delay: .02s; }',
    '@keyframes cm-burst { 0% { transform: scale(.22) rotate(0); opacity: .95; } 100% { transform: scale(1.3) rotate(24deg); opacity: 0; } }',
    ':host([data-hover=true]) .cm-spark { width: 18px; height: 22px; filter: drop-shadow(0 1px 1px rgba(8,12,24,.86)) drop-shadow(0 0 7px var(--cursor-color)); }',
    ':host([data-pressed=true]) .cm-spark { width: 12px; height: 15px; }',
    ':host([data-reduced=true]) .cm-spark { transition: none; }',
    ':host([data-reduced=true]) .cm-burst::before, :host([data-reduced=true]) .cm-burst::after { animation: none; opacity: 0; }'
  ].join('\n');
  shadow.appendChild(styleEl);

  const canvas = document.createElement('canvas');
  shadow.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  const spark = document.createElement('div');
  spark.className = 'cm-spark';
  spark.setAttribute('aria-hidden', 'true');
  shadow.appendChild(spark);

  const trail = [];
  const MAX_TRAIL = 56;
  const MAX_TRAIL_LENGTH = 420;
  const MAX_SEGMENT = 140;
  const SAMPLE_DISTANCE = 14;
  const MIN_MOVE = 1.2;
  const TRAIL_LIFETIME = 900;
  const CURSOR_HIDDEN_CLASS = 'cm-cursor-hidden';
  let frameId = 0;
  let lastFrameTime = 0;
  let lastAccentTime = 0;
  let enabled = true;
  let scrollbarDragging = false;
  let mouseHeld = false;

  host.dataset.reduced = reduceMotion ? 'true' : 'false';

  function resize() {
    if (!ctx) return;
    if (trail.length || state.pendingPoint) requestFrame();
  }

  function clearCanvas() {
    if (!ctx) return;
    canvas.style.width = '0px';
    canvas.style.height = '0px';
    if (canvas.width !== 1) canvas.width = 1;
    if (canvas.height !== 1) canvas.height = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, 1, 1);
  }

  function measureTrailBounds(points, margin) {
    let minX = window.innerWidth;
    let minY = window.innerHeight;
    for (const point of points) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
    }
    return {
      x: Math.max(0, Math.min(window.innerWidth, minX - margin)),
      y: Math.max(0, Math.min(window.innerHeight, minY - margin))
    };
  }

  function renderTrail(points, timestamp) {
    if (!ctx || points.length < 2) return;
    const bounds = measureTrailBounds(points, 16);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const canvasPixels = Math.ceil(480 * dpr);
    if (canvas.width !== canvasPixels) canvas.width = canvasPixels;
    if (canvas.height !== canvasPixels) canvas.height = canvasPixels;
    canvas.style.left = bounds.x + 'px';
    canvas.style.top = bounds.y + 'px';
    canvas.style.width = '480px';
    canvas.style.height = '480px';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, -bounds.x * dpr, -bounds.y * dpr);
    drawTrail(points, timestamp);
  }

  window.addEventListener('resize', resize, { passive: true });
  resize();

  const INTERACTIVE = 'a,button,input,select,textarea,[role="button"],[onclick],label,summary,.btn,[data-cursor-hover]';
  function isInteractive(el) {
    return !!(el && el.closest && el.closest(INTERACTIVE));
  }

  function currentHue(now) {
    const hues = (THEMES[state.theme] || THEMES[DEFAULT_THEME]).hues;
    const progress = reduceMotion ? 0.5 : (now % 9000) / 9000;
    return (hues[0] + (hues[1] - hues[0]) * progress) % 360;
  }

  function updateAccent(now, force) {
    if (!force && now - lastAccentTime < 40) return;
    lastAccentTime = now;
    const hue = currentHue(now);
    const color = 'hsl(' + hue + ', 92%, 62%)';
    host.style.setProperty('--cursor-color', color);
    host.style.setProperty('--ripple-color', color);
  }
  updateAccent(performance.now(), true);

  function requestFrame() {
    if (!frameId && enabled && !reduceMotion) {
      frameId = window.requestAnimationFrame(drawFrame);
    }
  }

  function stopTrail() {
    trail.length = 0;
    state.pendingPoint = null;
    state.speed = 0;
    lastFrameTime = 0;
    if (frameId) {
      window.cancelAnimationFrame(frameId);
      frameId = 0;
    }
    clearCanvas();
  }

  function trimTrail() {
    while (trail.length > MAX_TRAIL) trail.shift();
    let length = 0;
    for (let i = 1; i < trail.length; i++) {
      length += Math.hypot(trail[i].x - trail[i - 1].x, trail[i].y - trail[i - 1].y);
    }
    while (trail.length > 1 && length > MAX_TRAIL_LENGTH) {
      const first = trail.shift();
      length -= Math.hypot(trail[0].x - first.x, trail[0].y - first.y);
    }
  }

  function addTrailSegment(point, now) {
    const last = state.lastPoint;
    if (!last) {
      trail.push({ x: point.x, y: point.y, bornAt: now });
      state.lastPoint = { x: point.x, y: point.y, time: now };
      return;
    }

    const dx = point.x - last.x;
    const dy = point.y - last.y;
    const distance = Math.hypot(dx, dy);
    if (distance > MAX_SEGMENT) {
      trail.length = 0;
      trail.push({ x: point.x, y: point.y, bornAt: now });
      state.speed = 0;
      state.lastPoint = { x: point.x, y: point.y, time: now };
      return;
    }
    // 低于阈值的移动不立即丢弃，而是保留 lastPoint 累加，
    // 避免慢速移动或高刷新率下每帧位移不足 1.2px 导致拖尾空白。
    if (distance < MIN_MOVE) return;

    state.speed += (Math.min(distance, 48) - state.speed) * 0.35;
    const steps = Math.max(1, Math.ceil(distance / SAMPLE_DISTANCE));
    for (let i = 1; i <= steps; i++) {
      const ratio = i / steps;
      trail.push({
        x: last.x + dx * ratio,
        y: last.y + dy * ratio,
        bornAt: last.time + (now - last.time) * ratio
      });
    }
    state.lastPoint = { x: point.x, y: point.y, time: now };
    trimTrail();
  }

  function smoothTrail(points) {
    if (points.length < 3) return points;
    const out = [points[0]];
    const subdivisions = 2;
    const mid = (a, b) => ({
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      life: (a.life + b.life) / 2
    });

    for (let i = 1; i < points.length - 1; i++) {
      const start = mid(points[i - 1], points[i]);
      const end = mid(points[i], points[i + 1]);
      const control = points[i];
      for (let s = 0; s < subdivisions; s++) {
        const t = s / subdivisions;
        const inverse = 1 - t;
        out.push({
          x: inverse * inverse * start.x + 2 * inverse * t * control.x + t * t * end.x,
          y: inverse * inverse * start.y + 2 * inverse * t * control.y + t * t * end.y,
          life: start.life + (end.life - start.life) * t
        });
      }
    }
    out.push(points[points.length - 1]);
    return out;
  }

  function drawTrail(points, timestamp) {
    if (!ctx || points.length < 2) return;
    const distances = [0];
    for (let i = 1; i < points.length; i++) {
      distances.push(distances[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
    }

    const total = distances[distances.length - 1] || 1;
    const hues = (THEMES[state.theme] || THEMES[DEFAULT_THEME]).hues;
    const flow = timestamp % 9000 / 9000;
    const boost = 1 + Math.min(state.speed / 48, 1) * 0.12;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.globalCompositeOperation = 'lighter';
    for (let i = 1; i < points.length; i++) {
      const point = points[i];
      const t = distances[i] / total;
      const edgeFade = Math.max(0, Math.min(1, t / 0.05)) * Math.max(0, Math.min(1, (1 - t) / 0.08));
      if (edgeFade === 0) continue;
      const hue = (hues[0] + (hues[1] - hues[0]) * ((t + flow) % 1)) % 360;
      const alpha = Math.max(0, point.life) * 0.12 * edgeFade;
      ctx.strokeStyle = 'hsla(' + hue + ', 92%, 60%, ' + alpha + ')';
      ctx.lineWidth = Math.max(0.8, (1 + t * 4.8) * point.life) * 2.2 * boost * edgeFade;
      ctx.beginPath();
      ctx.moveTo(points[i - 1].x, points[i - 1].y);
      ctx.lineTo(point.x, point.y);
      ctx.stroke();
    }

    ctx.globalCompositeOperation = 'source-over';
    for (let i = 1; i < points.length; i++) {
      const point = points[i];
      const t = distances[i] / total;
      const edgeFade = Math.max(0, Math.min(1, t / 0.05)) * Math.max(0, Math.min(1, (1 - t) / 0.08));
      if (edgeFade === 0) continue;
      const hue = (hues[0] + (hues[1] - hues[0]) * ((t + flow) % 1)) % 360;
      const alpha = Math.max(0, Math.min(1, point.life)) * edgeFade;
      const width = Math.max(0.5, (0.9 + t * 4.3) * point.life) * boost * edgeFade;
      ctx.strokeStyle = 'hsla(' + hue + ', 96%, 59%, ' + alpha * 0.9 + ')';
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(points[i - 1].x, points[i - 1].y);
      ctx.lineTo(point.x, point.y);
      ctx.stroke();
    }
  }

  function drawFrame(timestamp) {
    frameId = 0;
    if (!enabled || !state.visible || reduceMotion) {
      state.pendingPoint = null;
      lastFrameTime = 0;
      clearCanvas();
      return;
    }

    if (state.pendingPoint) {
      const point = state.pendingPoint;
      state.pendingPoint = null;
      addTrailSegment(point, point.time);
    }

    const points = [];
    while (trail.length && timestamp - trail[0].bornAt >= TRAIL_LIFETIME) trail.shift();
    if (trail.length < 2) {
      lastFrameTime = 0;
      clearCanvas();
      return;
    }
    for (const point of trail) {
      const life = Math.max(0, 1 - (timestamp - point.bornAt) / TRAIL_LIFETIME);
      if (life > 0) points.push({ x: point.x, y: point.y, life });
    }

    if (points.length > 1) renderTrail(smoothTrail(points), timestamp);
    else clearCanvas();
    const elapsed = lastFrameTime ? Math.max(0, timestamp - lastFrameTime) : 16.67;
    state.speed *= Math.pow(0.88, elapsed / 16.67);
    lastFrameTime = timestamp;

    if (trail.length) requestFrame();
    else lastFrameTime = 0;
  }

  function setHover(target) {
    const nextHover = isInteractive(target);
    if (nextHover === state.hover) return;
    state.hover = nextHover;
    host.dataset.hover = state.hover ? 'true' : 'false';
  }

  function onPointerMove(event) {
    if (event.pointerType === 'touch') return;

    const now = performance.now();
    const point = { x: event.clientX, y: event.clientY };
    if (!state.visible) {
      state.visible = true;
      host.style.opacity = '1';
    }

    state.mx = point.x;
    state.my = point.y;
    updateAccent(now);
    spark.style.transform = 'translate3d(' + point.x + 'px,' + point.y + 'px,0) translate(-50%,-50%)';

    if (enabled && !reduceMotion) {
      state.pendingPoint = { x: point.x, y: point.y, time: now };
      requestFrame();
    } else {
      state.lastPoint = { x: point.x, y: point.y, time: now };
    }
  }

  function hideCursor() {
    state.visible = false;
    state.hover = false;
    state.pressed = false;
    state.lastPoint = null;
    host.style.opacity = '0';
    host.dataset.hover = 'false';
    host.dataset.pressed = 'false';
    stopTrail();
    mouseHeld = false;
    setScrollbarDragging(false);
  }

  // 拖动原生滚动条时浏览器不会派发 pointermove/mousemove，自定义光标会“卡住”。
  // 这里在按住鼠标且发生滚动时临时切回原生光标，松手后再恢复彩带光标。
  function setScrollbarDragging(active) {
    if (scrollbarDragging === active) return;
    scrollbarDragging = active;
    document.documentElement.classList.toggle(CURSOR_HIDDEN_CLASS, enabled && !active);
    if (active) {
      state.visible = false;
      state.hover = false;
      host.style.opacity = '0';
      host.dataset.hover = 'false';
      host.dataset.pressed = 'false';
      stopTrail();
    }
  }

  function endScrollbarDrag(x, y) {
    if (!scrollbarDragging) return;
    setScrollbarDragging(false);
    if (enabled && typeof x === 'number' && typeof y === 'number') {
      state.mx = x;
      state.my = y;
      state.visible = true;
      host.style.opacity = '1';
      spark.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) translate(-50%,-50%)';
      updateAccent(performance.now());
    }
  }

  function spawnBurst(x, y) {
    const burst = document.createElement('div');
    burst.className = 'cm-burst';
    burst.style.left = x + 'px';
    burst.style.top = y + 'px';
    shadow.appendChild(burst);
    window.setTimeout(() => burst.remove(), 520);
  }

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('mouseover', (event) => setHover(event.target), { passive: true });
  document.addEventListener('mouseout', (event) => {
    setHover(event.relatedTarget);
  }, { passive: true });

  document.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch' || event.button !== 0) return;
    state.mx = event.clientX;
    state.my = event.clientY;
    if (enabled) {
      state.visible = true;
      host.style.opacity = '1';
      spark.style.transform = 'translate3d(' + state.mx + 'px,' + state.my + 'px,0) translate(-50%,-50%)';
      updateAccent(performance.now());
      if (!reduceMotion) {
        const now = performance.now();
        state.pendingPoint = { x: state.mx, y: state.my, time: now };
        requestFrame();
      } else {
        state.lastPoint = { x: state.mx, y: state.my, time: performance.now() };
      }
    }
    state.pressed = true;
    host.dataset.pressed = 'true';
    if (!reduceMotion && enabled) spawnBurst(state.mx, state.my);
  });
  document.addEventListener('pointerup', (event) => {
    state.pressed = false;
    host.dataset.pressed = 'false';
    mouseHeld = false;
    endScrollbarDrag(event.clientX, event.clientY);
  });
  document.addEventListener('pointercancel', () => {
    state.pressed = false;
    host.dataset.pressed = 'false';
    mouseHeld = false;
    endScrollbarDrag();
  });
  document.addEventListener('mouseup', (event) => {
    mouseHeld = false;
    endScrollbarDrag(event.clientX, event.clientY);
  });
  document.addEventListener('mousedown', (event) => {
    if (event.button !== 0) return;
    mouseHeld = true;
  });
  document.addEventListener('scroll', () => {
    if (enabled && mouseHeld) setScrollbarDragging(true);
  }, { capture: true, passive: true });
  document.addEventListener('mouseleave', hideCursor);
  window.addEventListener('blur', hideCursor);

  function applyTheme(name) {
    state.theme = THEMES[name] ? name : DEFAULT_THEME;
    updateAccent(performance.now(), true);
  }

  function setEnabled(value) {
    enabled = value !== false;
    host.style.display = enabled ? 'block' : 'none';
    document.documentElement.classList.toggle(CURSOR_HIDDEN_CLASS, enabled && !scrollbarDragging);
    if (!enabled) {
      state.pressed = false;
      host.dataset.pressed = 'false';
      stopTrail();
      shadow.querySelectorAll('.cm-burst').forEach((burst) => burst.remove());
    }
  }

  function loadStyle() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
      chrome.storage.sync.get(['cursorTheme', 'enabled'], (result) => {
        applyTheme(result.cursorTheme);
        setEnabled(result.enabled !== false);
      });
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'sync') return;
        if (changes.cursorTheme) applyTheme(changes.cursorTheme.newValue);
        if (changes.enabled) setEnabled(changes.enabled.newValue !== false);
      });
    } else {
      applyTheme(localStorage.getItem('cursorTheme'));
      setEnabled(localStorage.getItem('enabled') !== 'false');
    }
  }

  function mount() {
    if (!host.isConnected) {
      (document.body || document.documentElement).appendChild(host);
      if (!document.getElementById('__cm-hidden-style__')) {
        const hiddenStyle = document.createElement('style');
        hiddenStyle.id = '__cm-hidden-style__';
        hiddenStyle.textContent = 'html.cm-cursor-hidden, html.cm-cursor-hidden * { cursor: none !important; }';
        (document.head || document.documentElement).appendChild(hiddenStyle);
      }
    }
    loadStyle();
  }

  if (document.body) mount();
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();
