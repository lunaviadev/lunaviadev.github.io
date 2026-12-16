// Classic script (not a module) so the page also works when opened straight from disk.
// three.js itself still comes from the CDN through the import map in index.html.
window.loadPSP = async function loadPSP() {
const THREE = await import('three');
const [{ RoomEnvironment }, { EffectComposer }, { RenderPass }, { ShaderPass }, { OutputPass }] = await Promise.all([
  import('three/addons/environments/RoomEnvironment.js'),
  import('three/addons/postprocessing/EffectComposer.js'),
  import('three/addons/postprocessing/RenderPass.js'),
  import('three/addons/postprocessing/ShaderPass.js'),
  import('three/addons/postprocessing/OutputPass.js'),
]);

const FRONT = 0.115;                  // z of the flat front face
const SCREEN_W = 960, SCREEN_H = 544; // 2x the handheld's native 480x272
const SHOT_MS = 4200;
const NOISE_MS = 420;
const BOOT_MS = 1100;
const FONT_MONO = '"Geist Mono", ui-monospace, Consolas, monospace';
const FONT_DISPLAY = '"Unbounded", "Arial Black", sans-serif';

// Radial RGB split. Zero at the console's centre, stronger toward the edges and while moving.
const AberrationShader = {
  uniforms: { tDiffuse: { value: null }, uAmt: { value: 0.0025 }, uCenter: { value: new THREE.Vector2(0.5, 0.5) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uAmt; uniform vec2 uCenter; varying vec2 vUv;
    void main(){
      vec2 d = vUv - uCenter;
      vec2 off = d * uAmt * (0.6 + dot(d, d) * 6.0);
      vec4 r = texture2D(tDiffuse, vUv + off);
      vec4 g = texture2D(tDiffuse, vUv);
      vec4 b = texture2D(tDiffuse, vUv - off);
      gl_FragColor = vec4(r.r, g.g, b.b, max(max(r.a, g.a), b.a));
    }`,
};

function roundedRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

function canvasTex(w, h, paint) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function symbolTex(kind) {
  return canvasTex(128, 128, (g) => {
    g.fillStyle = '#151515'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#d6d2cb'; g.lineWidth = 9; g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath();
    if (kind === 'tri') { g.moveTo(64, 34); g.lineTo(96, 88); g.lineTo(32, 88); g.closePath(); }
    if (kind === 'circle') g.arc(64, 64, 28, 0, Math.PI * 2);
    if (kind === 'cross') { g.moveTo(40, 40); g.lineTo(88, 88); g.moveTo(88, 40); g.lineTo(40, 88); }
    if (kind === 'square') g.rect(38, 38, 52, 52);
    g.stroke();
  });
}

function createPSP(canvas, {
  reduced = false,
  onAction = () => {}, onShot = () => {}, onProgress = () => {}, onPause = () => {}, onHover = () => {},
} = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
  const DPR = Math.min(devicePixelRatio, 1.5);
  renderer.setPixelRatio(DPR);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; // keeps the screen's colours true

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
  camera.position.set(0, 0, 6);

  const key = new THREE.DirectionalLight(0xffffff, 1.7); key.position.set(2.5, 3, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 1.3); rim.position.set(-3, 1.5, -3); scene.add(rim);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x000000, 0.18));

  // post: render, aberration, sRGB output
  const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(DPR);
  composer.addPass(new RenderPass(scene, camera, null, new THREE.Color(0), 0));
  const ca = new ShaderPass(AberrationShader);
  composer.addPass(ca);
  composer.addPass(new OutputPass());

  // ── materials ─────────────────────────────
  const shell = new THREE.MeshPhysicalMaterial({ color: 0x0b0b0b, roughness: .3, metalness: 0, clearcoat: 1, clearcoatRoughness: .12, flatShading: true });
  const plastic = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: .45, flatShading: true });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: .85, flatShading: true });
  const recess = new THREE.MeshStandardMaterial({ color: 0x060606, roughness: .5, flatShading: true });
  const bezelMat = new THREE.MeshPhysicalMaterial({ color: 0x040404, roughness: .06, clearcoat: 1, clearcoatRoughness: .02 });

  const root = new THREE.Group(); scene.add(root);
  const psp = new THREE.Group(); root.add(psp);
  psp.rotation.order = 'YXZ';
  const pressables = [];
  const addPressable = (m, action, axis = 'z') => {
    Object.assign(m.userData, { action, axis, base: m.position[axis], press: 0, hover: 0, h: 0 });
    pressables.push(m);
  };

  // ── body ──────────────────────────────────
  const bodyGeo = new THREE.ExtrudeGeometry(roundedRect(1.62, 0.66, 0.29), {
    depth: 0.14, bevelEnabled: true, bevelThickness: 0.045, bevelSize: 0.04, bevelSegments: 2, curveSegments: 5,
  });
  bodyGeo.translate(0, 0, -0.07);
  psp.add(new THREE.Mesh(bodyGeo, shell));

  // ── screen ────────────────────────────────
  const bezel = new THREE.Mesh(new THREE.ShapeGeometry(roundedRect(1.0, 0.56, 0.025), 3), bezelMat);
  bezel.position.set(0, 0.025, FRONT + 0.001);
  psp.add(bezel);

  const sc = document.createElement('canvas'); sc.width = SCREEN_W; sc.height = SCREEN_H;
  const g = sc.getContext('2d');
  const screenTex = new THREE.CanvasTexture(sc);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  screenTex.anisotropy = 8;
  // NoBlending writes the texture's alpha straight through, so a cleared patch of the screen
  // becomes a window onto the media layer behind the canvas (used when opened from disk)
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.51), new THREE.MeshBasicMaterial({ map: screenTex, blending: THREE.NoBlending }));
  screen.position.set(0, 0.025, FRONT + 0.004);
  screen.userData.action = 'view';
  screen.userData.screen = true;
  psp.add(screen);

  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(1.0, 0.56),
    new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: .04, clearcoat: 1, transparent: true, opacity: .5, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  glass.position.set(0, 0.025, FRONT + 0.007);
  glass.raycast = () => {};
  psp.add(glass);

  // ── left: d-pad, analog, wordmark ─────────
  const L = -0.655;
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.012, 8), recess);
  pad.rotation.x = Math.PI / 2; pad.position.set(L, 0.085, FRONT); psp.add(pad);
  const dpad = new THREE.Group(); dpad.position.set(L, 0.085, FRONT + 0.012); psp.add(dpad);
  const dpadTilt = { x: 0, y: 0 };
  const arm = (w, h, x, y, action, dir) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), plastic);
    m.position.set(x, y, 0);
    m.userData.dir = dir;
    if (action) addPressable(m, action);
    dpad.add(m); return m;
  };
  arm(0.06, 0.06, 0, 0);
  arm(0.075, 0.058, -0.066, 0, 'prev', [-1, 0]);
  arm(0.075, 0.058, 0.066, 0, 'next', [1, 0]);
  arm(0.058, 0.075, 0, 0.066, 'prev', [0, 1]);
  arm(0.058, 0.075, 0, -0.066, 'next', [0, -1]);

  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.01, 10), recess);
  ring.rotation.x = Math.PI / 2; ring.position.set(L, -0.2, FRONT); psp.add(ring);
  const stick = new THREE.Group(); stick.position.set(L, -0.2, FRONT); psp.add(stick);
  const nub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.056, 0.028, 8), rubber);
  nub.rotation.x = Math.PI / 2; nub.position.z = 0.014; stick.add(nub);
  const dimple = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.004, 8), plastic);
  dimple.rotation.x = Math.PI / 2; dimple.position.z = 0.029; stick.add(dimple);

  const mark = new THREE.Mesh(
    new THREE.PlaneGeometry(0.24, 0.035),
    new THREE.MeshBasicMaterial({ transparent: true, map: canvasTex(512, 76, (c) => {
      c.fillStyle = '#86837e'; c.font = `900 50px ${FONT_DISPLAY}`; c.textBaseline = 'middle'; c.textAlign = 'center';
      c.fillText('LUNAVIA', 256, 40);
    }) }),
  );
  mark.position.set(L, 0.255, FRONT + 0.001); psp.add(mark);

  const ledMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true });
  const led = new THREE.Mesh(new THREE.CircleGeometry(0.009, 10), ledMat);
  led.position.set(-0.47, -0.285, FRONT + 0.002); psp.add(led);

  // ── right: face buttons, speaker ──────────
  const R = 0.655;
  const faces = [['tri', 0, 0.084, 'home'], ['circle', 0.084, 0, 'shot'], ['cross', 0, -0.084, 'shot'], ['square', -0.084, 0, 'shotBack']];
  for (const [kind, x, y, action] of faces) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.026, 12), [plastic, new THREE.MeshStandardMaterial({ map: symbolTex(kind), roughness: .4 }), plastic]);
    b.rotation.x = Math.PI / 2;
    b.position.set(R + x, 0.07 + y, FRONT + 0.012);
    addPressable(b, action);
    psp.add(b);
  }
  const speaker = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.006, 0.006, 0.004, 6), recess, 18);
  const tmp = new THREE.Object3D();
  for (let i = 0; i < 18; i++) {
    tmp.position.set(R - 0.055 + (i % 6) * 0.022, -0.2 + Math.floor(i / 6) * 0.022, FRONT + 0.001);
    tmp.rotation.set(Math.PI / 2, 0, 0); tmp.updateMatrix(); speaker.setMatrixAt(i, tmp.matrix);
  }
  psp.add(speaker);

  // ── bottom row, shoulders, hold switch ────
  [['home', -0.36], [null, -0.24], [null, -0.12], ['pause', 0.2], [null, 0.32]].forEach(([action, x]) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.018, 0.012), plastic);
    b.position.set(x, -0.29, FRONT + 0.004);
    if (action) addPressable(b, action);
    psp.add(b);
  });
  for (const [x, action] of [[-0.56, 'prev'], [0.56, 'next']]) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.12), plastic);
    s.position.set(x, 0.345, -0.01);
    addPressable(s, action, 'y');
    psp.add(s);
  }
  const hold = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.022, 0.05), rubber);
  hold.position.set(0.5, -0.352, 0); psp.add(hold);

  // ── back: UMD window with a spinning disc ─
  const umdCanvas = document.createElement('canvas'); umdCanvas.width = umdCanvas.height = 512;
  const umdTex = new THREE.CanvasTexture(umdCanvas); umdTex.colorSpace = THREE.SRGBColorSpace;
  const umdWin = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.01, 22), bezelMat);
  umdWin.rotation.x = Math.PI / 2; umdWin.position.set(0, 0, -FRONT - 0.003); psp.add(umdWin);
  const umd = new THREE.Mesh(new THREE.CircleGeometry(0.26, 28), new THREE.MeshBasicMaterial({ map: umdTex }));
  umd.rotation.y = Math.PI; umd.position.set(0, 0, -FRONT - 0.009); psp.add(umd);

  function paintUMD(title, sub) {
    const c = umdCanvas.getContext('2d');
    c.clearRect(0, 0, 512, 512);
    const grd = c.createRadialGradient(256, 256, 40, 256, 256, 256);
    grd.addColorStop(0, '#2c2c2c'); grd.addColorStop(1, '#0d0d0d');
    c.fillStyle = grd; c.beginPath(); c.arc(256, 256, 256, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.08)';
    for (let r = 70; r < 250; r += 9) { c.lineWidth = 1; c.beginPath(); c.arc(256, 256, r, 0, Math.PI * 2); c.stroke(); }
    c.fillStyle = '#050505'; c.beginPath(); c.arc(256, 256, 46, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ebe7df'; c.textAlign = 'center';
    c.font = `900 ${title.length > 10 ? 34 : 46}px ${FONT_DISPLAY}`; c.fillText(title, 256, 160);
    c.font = `500 20px ${FONT_MONO}`; c.fillStyle = '#8c8a86'; c.fillText(sub, 256, 372);
    umdTex.needsUpdate = true;
  }

  // ── screen state ──────────────────────────
  const state = {
    mode: 'home', titles: [], homeSel: 0, homeT: 0,
    title: '', status: '', index: 0,
    shots: [], shot: 0, elapsed: 0, prev: null, fade: 1, dir: 1,
    noiseUntil: 0, bootAt: performance.now(),
    pausedManual: false, pausedHover: false, flash: 0,
  };
  const paused = () => state.pausedManual || state.pausedHover;
  let wasPaused = false;
  const cache = new Map();
  function media(src) {
    if (cache.has(src)) return cache.get(src);
    let el;
    if (/\.(mp4|webm)$/i.test(src)) {
      el = document.createElement('video');
      Object.assign(el, { muted: true, loop: false, playsInline: true, preload: 'metadata' });
      el.setAttribute('muted', ''); el.setAttribute('playsinline', '');
      el.src = src;
    } else {
      el = new Image(); el.decoding = 'async'; el.src = src;
    }
    cache.set(src, el); return el;
  }
  const ready = (el) => el && (el.tagName === 'VIDEO' ? el.readyState >= 2 : el.complete && el.naturalWidth > 0);
  const isVideo = (el) => el && el.tagName === 'VIDEO';
  // Opened straight from disk (double-clicking index.html), Chromium marks local files as foreign
  // and WebGL may not read them. Check each source once on a throwaway canvas. Blocked media is
  // shown as a real page element, warped every frame to sit exactly on the console's screen.
  function readable(el) {
    if (el._ok) return true;
    if (el._tainted) return false;
    const probe = document.createElement('canvas'); probe.width = probe.height = 1; // fresh each time: taint is permanent
    const pc = probe.getContext('2d');
    try { pc.drawImage(el, 0, 0, 1, 1); pc.getImageData(0, 0, 1, 1); el._ok = true; return true; }
    catch { el._tainted = true; return false; }
  }
  const layer = document.createElement('div');
  layer.className = 'psp-media'; layer.setAttribute('aria-hidden', 'true');
  layer.style.width = SCREEN_W + 'px'; layer.style.height = SCREEN_H + 'px';
  const layerIn = document.createElement('div'); layerIn.className = 'psp-media-in';
  layer.append(layerIn);
  canvas.before(layer);
  const lay = { el: null, on: false, s: 1, dx: 0, dy: 0, alpha: 1 };
  function useLayer(el) {
    if (lay.el === el) return;
    if (lay.el) lay.el.remove();
    lay.el = el;
    if (el) { el.classList.add('psp-media-el'); layerIn.append(el); }
  }
  // CSS matrix3d that maps a w×h box onto four screen points (tl, tr, br, bl)
  function quadMatrix(w, h, p) {
    const [x0, y0] = p[0], [x1, y1] = p[1], [x2, y2] = p[2], [x3, y3] = p[3];
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
    const gg = (dx3 * dy2 - dx2 * dy3) / den, hh = (dx1 * dy3 - dx3 * dy1) / den;
    const a = x1 - x0 + gg * x1, b = x3 - x0 + hh * x3, d = y1 - y0 + gg * y1, e = y3 - y0 + hh * y3;
    const m = [a / w, d / w, 0, gg / w, b / h, e / h, 0, hh / h, 0, 0, 1, 0, x0, y0, 0, 1];
    return `matrix3d(${m.map((v) => +v.toFixed(8)).join(',')})`;
  }
  const corners = [[-.45, .255], [.45, .255], [.45, -.255], [-.45, -.255]].map(([x, y]) => new THREE.Vector3(x, y, 0));
  const cv = new THREE.Vector3();
  function syncLayer() {
    if (!lay.on || !lay.el) { layer.style.visibility = 'hidden'; return; }
    const w = canvas.clientWidth, h = canvas.clientHeight;
    let behind = false;
    const pts = corners.map((c) => {
      cv.copy(c).applyMatrix4(screen.matrixWorld).project(camera);
      if (cv.z > 1) behind = true;
      return [(cv.x + 1) / 2 * w, (1 - cv.y) / 2 * h];
    });
    const facing = (pts[1][0] - pts[0][0]) * (pts[3][1] - pts[0][1]) - (pts[1][1] - pts[0][1]) * (pts[3][0] - pts[0][0]);
    if (behind || facing <= 0) { layer.style.visibility = 'hidden'; return; }
    layer.style.visibility = 'visible';
    layer.style.transform = quadMatrix(SCREEN_W, SCREEN_H, pts);
    layer.style.opacity = (cur.opacity * lay.alpha).toFixed(3);
    lay.el.style.transform = `translate(${lay.dx.toFixed(1)}px, ${lay.dy.toFixed(1)}px) scale(${lay.s.toFixed(4)})`;
  }

  function stopVideo(src) {
    const el = src && cache.get(src);
    if (isVideo(el)) el.pause();
  }

  const noise = document.createElement('canvas'); noise.width = 240; noise.height = 136;
  const nctx = noise.getContext('2d'); const nimg = nctx.createImageData(240, 136);
  const scan = document.createElement('canvas'); scan.width = 2; scan.height = 4;
  { const s = scan.getContext('2d'); s.fillStyle = 'rgba(0,0,0,.2)'; s.fillRect(0, 0, 2, 1); }
  const scanPat = g.createPattern(scan, 'repeat');

  const clock = () => {
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}  ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  function statusBar(left) {
    const grd = g.createLinearGradient(0, 0, 0, 74);
    grd.addColorStop(0, 'rgba(0,0,0,.8)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, SCREEN_W, 74);
    g.font = `500 22px ${FONT_MONO}`; g.textBaseline = 'middle';
    g.fillStyle = '#ebe7df'; g.textAlign = 'left'; g.fillText(left, 28, 32);
    g.textAlign = 'right'; g.fillText(clock(), SCREEN_W - 92, 32);
    g.strokeStyle = '#ebe7df'; g.lineWidth = 2; g.strokeRect(SCREEN_W - 76, 22, 42, 20);
    g.fillStyle = '#ebe7df'; g.fillRect(SCREEN_W - 33, 28, 4, 8); g.fillRect(SCREEN_W - 72, 26, 30, 12);
  }
  function cover(el, scale, dx, dy, alpha) {
    const iw = el.videoWidth || el.naturalWidth, ih = el.videoHeight || el.naturalHeight;
    const s = Math.max(SCREEN_W / iw, SCREEN_H / ih) * scale;
    const w = iw * s, h = ih * s;
    g.globalAlpha = alpha;
    g.drawImage(el, (SCREEN_W - w) / 2 + dx, (SCREEN_H - h) / 2 + dy, w, h);
    g.globalAlpha = 1;
  }
  function burns(elapsed, k, el) {
    if (isVideo(el)) return [1, 0, 0];
    const p = reduced ? 0 : Math.min(1, elapsed / (SHOT_MS + 900));
    const dir = k % 2 ? 1 : -1;
    return [1.1 - p * 0.08, dir * (p - .5) * 28, (k % 3 - 1) * (p - .5) * 12];
  }

  function drawBoot(t) {
    const p = (t - state.bootAt) / BOOT_MS;
    g.fillStyle = '#000'; g.fillRect(0, 0, SCREEN_W, SCREEN_H);
    if (p < .35) {
      // CRT-style power on: a line that opens into a frame
      const q = p / .35;
      const h = Math.max(2, q * q * SCREEN_H);
      const w = SCREEN_W * Math.min(1, q * 3);
      g.fillStyle = `rgba(255,255,255,${.9 - q * .5})`;
      g.fillRect((SCREEN_W - w) / 2, (SCREEN_H - h) / 2, w, h);
    } else {
      const q = Math.min(1, (p - .35) / .5);
      g.globalAlpha = q < .7 ? q / .7 : Math.max(0, 1 - (q - .7) * 3.3);
      g.fillStyle = '#ebe7df'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `900 64px ${FONT_DISPLAY}`; g.fillText('LUNAVIA', SCREEN_W / 2, SCREEN_H / 2 - 10);
      g.font = `500 18px ${FONT_MONO}`; g.fillStyle = '#8c8a86';
      g.fillText('JOSEPHINE .B', SCREEN_W / 2, SCREEN_H / 2 + 50);
      g.globalAlpha = 1;
    }
  }

  function drawHome(t, dt) {
    const grd = g.createLinearGradient(0, 0, 0, SCREEN_H);
    grd.addColorStop(0, '#171717'); grd.addColorStop(1, '#030303');
    g.fillStyle = grd; g.fillRect(0, 0, SCREEN_W, SCREEN_H);
    for (let i = 0; i < 5; i++) {
      g.beginPath();
      for (let x = 0; x <= SCREEN_W; x += 12) {
        const y = 340 + Math.sin(x * .007 + t * .0005 + i * .7) * (20 + i * 8) + Math.sin(x * .0023 - t * .0003 + i) * 26;
        x ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.strokeStyle = `rgba(235,231,223,${.05 + i * .045})`; g.lineWidth = 1 + i * .6; g.stroke();
    }
    statusBar('LUNAVIA');
    const cats = ['SETTINGS', 'PHOTO', 'MUSIC', 'GAME', 'NETWORK'];
    g.textAlign = 'center';
    cats.forEach((c, i) => {
      const on = c === 'GAME';
      g.font = `${on ? 700 : 500} ${on ? 26 : 18}px ${FONT_MONO}`;
      g.fillStyle = on ? '#ebe7df' : 'rgba(235,231,223,.3)';
      g.fillText(c, 150 + (i - 3) * 150 + 360, 128);
    });
    if (!state.titles.length) return;
    if (!reduced) state.homeT += dt;
    if (state.homeT > 1900) { state.homeSel = (state.homeSel + 1) % state.titles.length; state.homeT = 0; }
    g.textAlign = 'left';
    state.titles.forEach((title, i) => {
      const on = i === state.homeSel;
      const y = 196 + i * 58;
      g.font = `${on ? 900 : 400} ${on ? 32 : 22}px ${on ? FONT_DISPLAY : FONT_MONO}`;
      g.fillStyle = on ? '#ffffff' : 'rgba(235,231,223,.4)';
      g.fillText(title, 450, y);
      if (on) { g.fillStyle = '#ebe7df'; g.fillRect(420, y - 14, 10, 28); }
    });
    g.font = `500 17px ${FONT_MONO}`; g.fillStyle = 'rgba(235,231,223,.55)';
    g.fillText('L / R  SWITCH GAMES', 28, SCREEN_H - 30);
  }

  function drawProject(t, dt) {
    if (!paused()) state.elapsed += dt;
    state.fade = Math.min(1, state.fade + dt / 600);
    g.fillStyle = '#000'; g.fillRect(0, 0, SCREEN_W, SCREEN_H);
    if (state.prev && state.fade < 1 && ready(state.prev.el) && state.prev.el._ok) {
      const [s, dx, dy] = burns(state.prev.elapsed, state.prev.k, state.prev.el);
      cover(state.prev.el, s, dx, dy, 1);
    }
    const el = media(state.shots[state.shot]);
    const vid = isVideo(el);
    if (vid && el.preload !== 'auto') el.preload = 'auto';
    if (vid) { if (paused()) el.pause(); else if (el.paused && !el.ended) el.play().catch(() => {}); }
    const loaded = ready(el);
    const [s, dx, dy] = burns(state.elapsed, state.shot, el);
    const slide = reduced ? 0 : (1 - state.fade) ** 3 * 70 * state.dir;
    if (loaded && readable(el)) {
      cover(el, s, dx + slide, dy, state.prev ? state.fade : 1);
    } else if (loaded) {
      // blocked from WebGL: punch a window in the screen and let the page element show through
      g.clearRect(0, 0, SCREEN_W, SCREEN_H);
      useLayer(el);
      Object.assign(lay, { on: true, s, dx: dx + slide, dy, alpha: 1 });
    } else {
      g.fillStyle = 'rgba(235,231,223,.6)'; g.font = `500 18px ${FONT_MONO}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText((vid ? 'LOADING TRAILER' : 'LOADING') + '.'.repeat(Math.floor(t / 300) % 4), SCREEN_W / 2, SCREEN_H / 2);
    }
    const vg = g.createRadialGradient(SCREEN_W / 2, SCREEN_H / 2, SCREEN_H * .45, SCREEN_W / 2, SCREEN_H / 2, SCREEN_W * .62);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.5)');
    g.fillStyle = vg; g.fillRect(0, 0, SCREEN_W, SCREEN_H);
    statusBar(`UMD ${String(state.index + 1).padStart(2, '0')}  ${state.title}`);

    const bg = g.createLinearGradient(0, SCREEN_H - 96, 0, SCREEN_H);
    bg.addColorStop(0, 'rgba(0,0,0,0)'); bg.addColorStop(1, 'rgba(0,0,0,.82)');
    g.fillStyle = bg; g.fillRect(0, SCREEN_H - 96, SCREEN_W, 96);
    g.font = `500 18px ${FONT_MONO}`; g.textBaseline = 'middle'; g.textAlign = 'left';
    const tw = g.measureText(state.status).width;
    g.fillStyle = '#ebe7df'; g.beginPath(); g.roundRect(26, SCREEN_H - 62, tw + 28, 34, 17); g.fill();
    g.fillStyle = '#0a0a0a'; g.fillText(state.status, 40, SCREEN_H - 44);

    const n = state.shots.length;
    g.textAlign = 'right'; g.fillStyle = '#ebe7df';
    g.fillText(`${String(state.shot + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')}`, SCREEN_W - 28, SCREEN_H - 44);

    const p = vid ? (el.duration ? el.currentTime / el.duration : 0) : Math.min(1, state.elapsed / SHOT_MS);
    if (vid) {
      g.textAlign = 'left'; g.font = `600 15px ${FONT_MONO}`; g.fillStyle = 'rgba(235,231,223,.8)';
      g.fillText('▶ TRAILER · CLICK SCREEN FOR SOUND', 28, 92);
    }
    g.fillStyle = 'rgba(235,231,223,.18)'; g.fillRect(0, SCREEN_H - 6, SCREEN_W, 6);
    g.fillStyle = '#ebe7df'; g.fillRect(0, SCREEN_H - 6, SCREEN_W * p, 6);
    onProgress(p);

    if (paused()) {
      g.fillStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.roundRect(SCREEN_W / 2 - 54, SCREEN_H / 2 - 54, 108, 108, 20); g.fill();
      g.fillStyle = '#ebe7df';
      if (state.pausedManual) { g.fillRect(SCREEN_W / 2 - 20, SCREEN_H / 2 - 26, 14, 52); g.fillRect(SCREEN_W / 2 + 6, SCREEN_H / 2 - 26, 14, 52); }
      else { g.font = `600 17px ${FONT_MONO}`; g.textAlign = 'center'; g.fillText('HOLD', SCREEN_W / 2, SCREEN_H / 2); }
    }
    const done = vid ? el.ended : state.elapsed > SHOT_MS;
    if (!reduced && done && n > 1) go(state.shot + 1, 1);
  }

  function drawNoise(t) {
    const d = nimg.data;
    for (let i = 0; i < d.length; i += 4) { const v = Math.random() * 210; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
    nctx.putImageData(nimg, 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(noise, 0, 0, SCREEN_W, SCREEN_H);
    g.imageSmoothingEnabled = true;
    const y = ((t / 3) % (SCREEN_H + 120)) - 60;
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, y, SCREEN_W, 60);
    g.fillStyle = 'rgba(0,0,0,.65)'; g.fillRect(0, SCREEN_H / 2 - 34, SCREEN_W, 68);
    g.font = `700 24px ${FONT_MONO}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ebe7df';
    g.fillText('READING UMD' + '.'.repeat(Math.floor(t / 140) % 4), SCREEN_W / 2, SCREEN_H / 2);
  }

  let lastPaint = 0;
  function paint(t) {
    const dt = t - lastPaint;
    if (dt < 33) return;
    lastPaint = t;
    const step = Math.min(dt, 100);
    lay.on = false;
    if (t - state.bootAt < BOOT_MS && !reduced) drawBoot(t);
    else if (t < state.noiseUntil) drawNoise(t);
    else if (state.mode === 'home') drawHome(t, step);
    else drawProject(t, step);
    if (state.flash > .01) { g.fillStyle = `rgba(255,255,255,${state.flash * .3})`; g.fillRect(0, 0, SCREEN_W, SCREEN_H); state.flash *= .65; }
    g.fillStyle = scanPat; g.fillRect(0, 0, SCREEN_W, SCREEN_H);
    screenTex.needsUpdate = true;
    if (paused() !== wasPaused) { wasPaused = paused(); onPause(wasPaused, state.pausedManual); }
  }

  function go(k, dir = 1) {
    const n = state.shots.length;
    if (!n) return;
    k = ((k % n) + n) % n;
    if (k === state.shot && state.prev) return;
    stopVideo(state.shots[state.shot]);
    state.prev = { el: media(state.shots[state.shot]), elapsed: state.elapsed, k: state.shot };
    state.dir = dir;
    state.shot = k; state.elapsed = 0; state.fade = 0;
    const next = media(state.shots[k]);
    if (isVideo(next)) { try { next.currentTime = 0; } catch {} }
    media(state.shots[(k + 1) % n]);
    onShot(k);
  }

  // ── pose + interaction ────────────────────
  const goal = { nx: .4, ny: 0, frac: .44, rx: .2, ry: -.5, rz: 0, opacity: 1 };
  const cur = { ...goal, opacity: 0 };
  const drag = { rx: 0, ry: reduced ? 0 : -Math.PI * 1.25, vx: 0, vy: 0, on: false, lx: 0, ly: 0, moved: 0, hit: null };
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let hovered = null;

  function pick(e) {
    if (cur.opacity < .4) return null;
    ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObject(psp, true);
    return hits.length ? hits[0].object : null;
  }
  const blocked = (el) => el.closest && el.closest('a, button, input, textarea, select, label, dialog, .chapter p, .chapter h3, .chapter dl, .hero-copy, .deck, .bar');

  function setHover(hit) {
    const p = hit && hit.userData.base !== undefined ? hit : null;
    if (hovered && hovered !== p) hovered.userData.hover = 0;
    hovered = p;
    if (p) p.userData.hover = 1;
    state.pausedHover = !!hit && !reduced && state.mode === 'project';
    onHover(hit ? (hit.userData.screen ? 'view' : hit.userData.action ? 'press' : 'drag') : null);
  }

  addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || blocked(e.target)) return;
    const hit = pick(e);
    if (!hit) return;
    drag.on = true; drag.moved = 0; drag.hit = hit;
    drag.lx = e.clientX; drag.ly = e.clientY;
    if (e.pointerType === 'mouse') e.preventDefault();
    if (hit.userData.base !== undefined) hit.userData.press = 1;
    document.documentElement.classList.add('grabbing');
  });
  addEventListener('pointermove', (e) => {
    pointer.x = e.clientX / innerWidth * 2 - 1;
    pointer.y = -(e.clientY / innerHeight) * 2 + 1;
    if (drag.on) {
      const dx = e.clientX - drag.lx, dy = e.clientY - drag.ly;
      drag.lx = e.clientX; drag.ly = e.clientY;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      drag.ry += dx * .009; drag.rx += dy * .007;
      drag.vy = dx * .009; drag.vx = dy * .007;
      return;
    }
    if (e.pointerType !== 'mouse') return;
    setHover(blocked(e.target) ? null : pick(e));
  }, { passive: true });
  addEventListener('pointerup', (e) => {
    if (!drag.on) return;
    drag.on = false;
    document.documentElement.classList.remove('grabbing');
    if (drag.moved < 7 && drag.hit && drag.hit.userData.action) press(drag.hit);
    if (e.pointerType !== 'mouse') setHover(null);
  });
  addEventListener('pointercancel', () => { drag.on = false; document.documentElement.classList.remove('grabbing'); });
  document.documentElement.addEventListener('pointerleave', () => setHover(null));

  function press(mesh) {
    const a = mesh.userData.action;
    mesh.userData.press = 1;
    if (mesh.userData.dir) { dpadTilt.x = mesh.userData.dir[0]; dpadTilt.y = mesh.userData.dir[1]; }
    if (a === 'shot') { state.flash = 1; api.nextShot(1); }
    else if (a === 'shotBack') { state.flash = 1; api.nextShot(-1); }
    else if (a === 'pause') api.togglePause();
    else onAction(a);
  }

  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    composer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  let last = performance.now(), prevRy = 0, prevRx = 0, prevNy = 0, disc = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    const k = 1 - Math.exp(-dt * (reduced ? 30 : 5.5));
    for (const p in goal) cur[p] += (goal[p] - cur[p]) * k;

    if (!drag.on) {
      drag.ry += drag.vy; drag.rx += drag.vx;
      drag.vy *= .9; drag.vx *= .9;
      const spring = 1 - Math.exp(-dt * 3);
      drag.ry -= drag.ry * spring; drag.rx -= drag.rx * spring;
    }

    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
    const halfW = halfH * camera.aspect;
    const byW = cur.frac * 2 * halfW / 1.7;
    const byH = .62 * 2 * halfH / .74;
    root.scale.setScalar(Math.min(byW, byH));
    root.position.set(cur.nx * halfW, cur.ny * halfH, 0);

    const bob = reduced ? 0 : Math.sin(now / 1400) * .035;
    const lean = reduced ? 0 : 1;
    pointer.sx += (pointer.x - pointer.sx) * .06; pointer.sy += (pointer.y - pointer.sy) * .06;
    psp.rotation.set(
      cur.rx + drag.rx + bob * .6 - pointer.sy * .06 * lean,
      cur.ry + drag.ry + bob + pointer.sx * .1 * lean,
      cur.rz,
    );
    canvas.style.opacity = cur.opacity.toFixed(3);

    // moving parts: buttons lift on hover and sink when pressed
    const sk = 1 - Math.exp(-dt * 14);
    for (const m of pressables) {
      const u = m.userData;
      u.press = Math.max(0, u.press - dt * 6);
      u.h += (u.hover - u.h) * sk;
      const travel = u.axis === 'y' ? .012 : .014;
      m.position[u.axis] = u.base + u.h * .006 - u.press * travel;
      if (u.axis === 'z' && m.parent === psp) { const s = 1 + u.h * .08; m.scale.set(s, 1, s); }
    }
    dpadTilt.x *= .88; dpadTilt.y *= .88;
    dpad.rotation.y = dpadTilt.x * .22; dpad.rotation.x = -dpadTilt.y * .22;
    stick.rotation.y += (pointer.sx * .45 * lean - stick.rotation.y) * .15;
    stick.rotation.x += (-pointer.sy * .45 * lean - stick.rotation.x) * .15;

    const reading = now < state.noiseUntil;
    disc += dt * (reading ? 22 : state.mode === 'project' && !paused() ? 3 : .6);
    umd.rotation.z = disc;
    ledMat.opacity = reading ? (Math.floor(now / 90) % 2 ? 1 : .15)
      : paused() ? .35 + Math.sin(now / 260) * .3 : .55 + Math.sin(now / 900) * .25;
    hold.position.x += ((state.pausedManual ? 0.53 : 0.5) - hold.position.x) * .2;

    // aberration: a touch at rest, more while spinning or travelling
    const motion = Math.abs(psp.rotation.y - prevRy) + Math.abs(psp.rotation.x - prevRx) + Math.abs(cur.ny - prevNy) * 2;
    prevRy = psp.rotation.y; prevRx = psp.rotation.x; prevNy = cur.ny;
    const want = (reduced ? .0015 : .0035) + Math.min(.024, motion * .55);
    ca.uniforms.uAmt.value += (want - ca.uniforms.uAmt.value) * .2;
    ca.uniforms.uCenter.value.set(.5 + cur.nx * .5, .5 + cur.ny * .5);

    paint(now);
    if (cur.opacity > .01) composer.render();
    syncLayer();
  }
  requestAnimationFrame(frame);

  const api = {
    setTarget(t) { Object.assign(goal, t); },
    setTitles(list) { state.titles = list; },
    home() {
      if (state.mode === 'home') return;
      state.mode = 'home'; state.noiseUntil = performance.now() + (reduced ? 0 : 260);
      state.pausedHover = false;
      paintUMD('LUNAVIA', 'HOME MENU');
    },
    setProject(index, { title, status, shots }) {
      if (state.mode === 'project' && state.index === index) return;
      const t = performance.now();
      const dir = state.mode === 'project' && index < state.index ? -1 : 1;
      Object.assign(state, { mode: 'project', index, title, status, shots, shot: 0, elapsed: 0, prev: null, fade: 1, noiseUntil: t + (reduced ? 0 : NOISE_MS) });
      shots.slice(0, 2).forEach(media);
      paintUMD(title, status);
      if (!reduced && t - state.bootAt > BOOT_MS) drag.vy += .07 * dir; // a little flick as the disc swaps
      onShot(0);
    },
    nextShot(d) {
      if (state.mode === 'home') { onAction(d > 0 ? 'next' : 'prev'); return; }
      go(state.shot + d, d);
    },
    showShot(k) { if (k !== state.shot) { go(k, k > state.shot ? 1 : -1); state.flash = .6; } },
    togglePause() { state.pausedManual = !state.pausedManual; },
    current: () => ({ mode: state.mode, index: state.index, shot: state.shot }),
    preload(list) { list.forEach(media); },
  };
  paintUMD('LUNAVIA', 'HOME MENU');
  if (document.fonts) document.fonts.ready.then(() => paintUMD(state.mode === 'home' ? 'LUNAVIA' : state.title, state.mode === 'home' ? 'HOME MENU' : state.status));
  return api;
}

return createPSP;
};
