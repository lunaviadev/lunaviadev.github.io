// Glossy black tar: a domain-warped height field lit by a light that follows the pointer.
const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uLight;
uniform float uScroll;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), u.x),
             mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), u.x), u.y);
}
float fbm(vec2 p){
  float v = 0., a = .5;
  mat2 r = mat2(.8, .6, -.6, .8);
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = r * p * 2.03; a *= .5; }
  return v;
}
float height(vec2 p){
  float t = uTime;
  vec2 q = vec2(fbm(p + vec2(0., t * .045)), fbm(p + vec2(5.2, 1.3) - vec2(0., t * .035)));
  vec2 w = vec2(fbm(p + 2.6 * q + vec2(1.7, 9.2) + t * .02), fbm(p + 2.6 * q + vec2(8.3, 2.8)));
  return fbm(p + 2.2 * w);
}
void main(){
  vec2 uv = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  vec2 p = uv * 1.35 + vec2(0., uScroll);
  float e = 2. / uRes.y;
  float h = height(p);
  float hx = height(p + vec2(e, 0.));
  float hy = height(p + vec2(0., e));
  vec3 n = normalize(vec3((h - hx) / e * .07, (h - hy) / e * .07, 1.));

  vec3 L = normalize(vec3(uLight - uv, .28));
  vec3 H = normalize(L + vec3(0., 0., 1.));
  float nh = max(dot(n, H), 0.);
  float fall = smoothstep(1.1, 0., length(uLight - uv));
  float spec = (pow(nh, 320.) * 1.1 + pow(nh, 40.) * .05) * fall;
  float rim = pow(1. - n.z, 2.) * .55;
  float body = .011 + h * .018;

  float c = body + spec + rim * .35;
  c *= smoothstep(1.55, .15, length(uv * vec2(.85, 1.)));
  gl_FragColor = vec4(vec3(c), 1.);
}`;

window.startTar = function startTar(canvas, { reduced = false } = {}) {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return null;

  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const u = {
    res: gl.getUniformLocation(prog, 'uRes'),
    time: gl.getUniformLocation(prog, 'uTime'),
    light: gl.getUniformLocation(prog, 'uLight'),
    scroll: gl.getUniformLocation(prog, 'uScroll'),
  };

  // Rendered at reduced resolution; the surface is soft enough that nobody can tell.
  const SCALE = 0.42;
  const resize = () => {
    canvas.width = Math.max(2, Math.round(innerWidth * SCALE));
    canvas.height = Math.max(2, Math.round(innerHeight * SCALE));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u.res, canvas.width, canvas.height);
    if (reduced) draw(performance.now());
  };

  const light = { x: .35, y: .3, tx: .35, ty: .3 };
  addEventListener('pointermove', (e) => {
    const s = 1 / innerHeight;
    light.tx = (e.clientX - innerWidth / 2) * s;
    light.ty = -(e.clientY - innerHeight / 2) * s;
  }, { passive: true });

  function draw(now) {
    light.x += (light.tx - light.x) * .05;
    light.y += (light.ty - light.y) * .05;
    gl.uniform1f(u.time, reduced ? 12 : now / 1000);
    gl.uniform2f(u.light, light.x, light.y);
    gl.uniform1f(u.scroll, scrollY / innerHeight * .18);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  addEventListener('resize', resize);
  resize();

  if (reduced) {
    addEventListener('scroll', () => draw(0), { passive: true });
    return { stop() {} };
  }
  let raf = 0, last = 0;
  const loop = (now) => {
    raf = requestAnimationFrame(loop);
    if (now - last < 32) return; // ~30fps is plenty for a slow liquid
    last = now;
    draw(now);
  };
  raf = requestAnimationFrame(loop);
  return { stop() { cancelAnimationFrame(raf); } };
}
