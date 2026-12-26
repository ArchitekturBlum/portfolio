/* Kleiner WebGL2-Betrachter ohne Bibliotheken. Modelle liegen in model/*.js */
const loaded = {};
const loadModel = name => loaded[name] ??= new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = `model/${name}.js`;
  s.onload = async () => {
    const m = window.MODELS[name];
    const raw = Uint8Array.from(atob(m.data), c => c.charCodeAt(0));
    m.data = null;
    m.bin = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    ok(m);
  };
  s.onerror = () => no(new Error('Modell nicht gefunden: ' + name));
  document.head.append(s);
});

// xxx…yyy…zzz… → xyzxyz…
const weave = (buf, off, n) => {
  const a = new Uint16Array(buf, off, n * 3), o = new Uint16Array(n * 3);
  for (let i = 0; i < n; i++) { o[3 * i] = a[i]; o[3 * i + 1] = a[n + i]; o[3 * i + 2] = a[2 * n + i]; }
  return o;
};
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const look = (e, t) => { const z = norm(sub(e, t)), x = norm(cross([0, 0, 1], z)), y = cross(z, x); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]); };

const VS = `#version 300 es
in vec3 p;in vec3 rgb;uniform mat4 M,S;uniform vec3 lo;uniform float span,lift,px;out vec3 w;out vec4 sh;out vec3 vc;
void main(){w=lo+p*span;w.z+=lift;gl_Position=M*vec4(w,1.);sh=S*vec4(w,1.);vc=rgb;gl_PointSize=clamp(px/gl_Position.w,1.,7.);}`;
const FS = `#version 300 es
precision highp float;in vec3 w;in vec4 sh;in vec3 vc;uniform vec3 col,L,eye,cap;uniform vec4 clip;uniform float a,fade;uniform int mode;uniform highp sampler2DShadow map;out vec4 o;
float lit(){vec3 q=sh.xyz*.5+.5;if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))return 1.;float s=0.;for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)s+=texture(map,vec3(q.xy+vec2(x,y)*1.3/2048.,q.z-.0012));return s/9.;}
void main(){
 if(dot(clip.xyz,w)>clip.w)discard;
 if(mode==0){o=vec4(1.);return;}
 if(mode==2){o=vec4(col,a);return;}
 if(mode==3){o=vec4(vc,1.);return;}
 if(mode==4){float r=length(w.xy-eye.xy)/fade;o=vec4(0.,0.,0.,(1.-lit())*.3*smoothstep(1.,.6,r));return;}
 vec3 n=normalize(cross(dFdx(w),dFdy(w)));vec3 v=normalize(eye-w);if(dot(n,v)<0.)n=-n;
 float d=max(dot(n,L),0.)*lit();
 if(a<1.){o=vec4(col*(.82+.3*d),a);return;}
 vec3 c=col*(vec3(.50,.53,.58)+vec3(.13)*n.z+vec3(.56,.53,.47)*d);
 o=vec4(c,a);
}`;

class Viewer {
  constructor(canvas, o) {
    Object.assign(this, { az: 35, el: 14, dist: 90, target: [0, 0, 0], fov: 30, shadow: 60, bg: '#000000', line: '#000000', lineA: .5, hide: [], explode: 0, clip: [0, 0, 0, 1e9], shift: [0, 0], spin: true, split: null, ground: null }, o);
    this.c = canvas; this.hidden = new Set(this.hide); this.seen = false; this.start = { az: this.az, el: this.el, dist: this.dist };
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches; if (this.calm) this.spin = false;
    this.io = new IntersectionObserver(([e]) => { this.on = e.isIntersecting; if (this.on) { this.boot(); this.ask(); } }, { rootMargin: '300px' });
    this.io.observe(canvas);
    this.ro = new ResizeObserver(() => this.ask()); this.ro.observe(canvas);
    this.bind();
  }
  async boot() {
    if (this.booted) return; this.booted = true;
    const say = t => { const m = this.c.parentElement.querySelector('.status'); if (m) m.textContent = t; };
    const gl = this.gl = this.c.getContext('webgl2', { antialias: true, alpha: false, stencil: true, powerPreference: 'high-performance' });
    if (!gl) return say('Dieser Browser kann kein WebGL 2. Die Zeichnungen darunter zeigen das Projekt.');
    try {
      const m = this.m = await loadModel(this.model);
      const P = this.P = gl.createProgram();
      for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(h)); gl.attachShader(P, h); }
      gl.bindAttribLocation(P, 0, 'p'); gl.bindAttribLocation(P, 1, 'rgb'); gl.linkProgram(P); gl.useProgram(P);
      this.u = {}; for (const n of ['M', 'S', 'lo', 'span', 'lift', 'px', 'col', 'L', 'eye', 'cap', 'clip', 'a', 'fade', 'mode', 'map']) this.u[n] = gl.getUniformLocation(P, n);
      const vao = data => { const v = gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); return v; };
      this.mesh = vao(weave(m.bin, 0, m.verts)); gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, true, 6, 0);
      this.edge = vao(weave(m.bin, m.verts * 6, m.edges)); gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, true, 6, 0);
      this.floor = vao(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0])); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
      this.plane = null; this.face = vao(new Float32Array(12)); this.plane = gl.getParameter(gl.ARRAY_BUFFER_BINDING); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
      this.o = m.lo.map((v, i) => v - this.origin[i]);
      this.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 2048, 2048);
      for (const [k, v] of [[gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      this.fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.tex, 0); gl.drawBuffers([gl.NONE]); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (this.scan) {
        const s = await loadModel(this.scan);
        this.cloud = { n: s.n, span: s.span, o: s.lo.map((v, i) => v - this.origin[i]), v: vao(weave(s.bin, 0, s.n)) };
        gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, true, 6, 0);
        const a = new Uint8Array(s.bin, s.n * 6), c = new Uint8Array(s.n * 3); for (let i = 0; i < s.n; i++) for (let k = 0; k < 3; k++) c[3 * i + k] = a[k * s.n + i];
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, c, gl.STATIC_DRAW); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.UNSIGNED_BYTE, true, 3, 0);
      }
      this.ready = true; this.c.dataset.ready = 1; say(''); this.onready?.(); this.ask();
    } catch (e) { say('Das 3D-Modell konnte nicht geladen werden.'); console.error(e); }
  }
  ask() { if (!this.raf) this.raf = requestAnimationFrame(t => { this.raf = 0; this.tick(t); }); }
  tick(t) {
    if (!this.on || !this.ready) return;
    const dt = Math.min(50, t - (this.t || t)); this.t = t;
    if (this.spin && !this.held) this.az += dt * .006;
    if (this.anim) this.anim(t);
    this.draw(); if (this.spin || this.anim) this.ask();
  }
  // weich zu einem Wert fahren
  glide(from, to, ms, set, done) {
    if (this.calm) { set(to); done?.(); return this.ask(); }
    let t0; this.anim = t => { t0 ??= t; const k = Math.min(1, (t - t0) / ms), e = k < .5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; set(from + (to - from) * e); if (k === 1) { this.anim = null; done?.(); } }; this.ask();
  }
  groups(M, S, mode) {
    const { gl, u, m } = this, shadow = mode === 0;
    gl.uniformMatrix4fv(u.M, false, M); gl.uniformMatrix4fv(u.S, false, S); gl.uniform3fv(u.lo, this.o); gl.uniform1f(u.span, m.span);
    const each = (glass, f) => m.groups.forEach(g => { if (this.hidden.has(g.id) || (g.a < 1) !== glass && g.a !== undefined || g.a === undefined && glass) return; gl.uniform1f(u.lift, (g.x || 0) * this.explode); gl.uniform4fv(u.clip, this.whole?.includes(g.id) ? [0, 0, 0, 1e9] : this.clip); f(g); });
    gl.bindVertexArray(this.mesh); gl.uniform1i(u.mode, shadow ? 0 : 1); gl.uniform1f(u.a, 1);
    const fill = g => { gl.uniform3fv(u.col, hex(this.mono || g.c)); gl.drawArrays(gl.TRIANGLES, g.f, g.n); };
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1); each(false, fill); gl.disable(gl.POLYGON_OFFSET_FILL);
    if (shadow) return;
    if (this.caps && this.clip[3] < 1e8) this.cap(M);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (this.ground !== null) { const r = this.shadow; gl.bindVertexArray(this.floor); gl.uniform1i(u.mode, 4); gl.uniform1f(u.fade, r); gl.uniform3f(u.eye, 0, 0, 0); gl.uniform3f(u.lo, -r, -r, this.ground); gl.uniform1f(u.span, 2 * r); gl.uniform1f(u.lift, 0); gl.depthMask(false); gl.drawArrays(gl.TRIANGLES, 0, 6); gl.depthMask(true); gl.uniform3fv(u.lo, this.o); gl.uniform1f(u.span, m.span); gl.uniform3fv(u.eye, this.eye); }
    gl.bindVertexArray(this.edge); gl.uniform1i(u.mode, 2); gl.uniform3fv(u.col, hex(this.line));
    const line = k => g => { gl.uniform1f(u.a, this.lineA * k); gl.drawArrays(gl.LINES, g.ef, g.en); };
    each(false, line(1));
    gl.bindVertexArray(this.mesh); gl.uniform1i(u.mode, 1); gl.depthMask(false); each(true, g => { gl.uniform1f(u.a, g.a); fill(g); }); gl.depthMask(true);
    gl.bindVertexArray(this.edge); gl.uniform1i(u.mode, 2); gl.uniform3fv(u.col, hex(this.line)); each(true, line(.6));
    gl.disable(gl.BLEND);
  }
  // Schnittflaechen fuellen: ungerade Zahl von Durchgaengen im Stencil heisst, der Punkt liegt im Bauteil
  cap(M) {
    const { gl, u, m } = this, n = this.clip.slice(0, 3), d = this.clip[3], a = norm(Math.abs(n[2]) > .9 ? [1, 0, 0] : cross(n, [0, 0, 1])), b = cross(n, a), T = this.target;
    const k = d - dot(n, T), q = [[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([s, t]) => T.map((v, i) => v + n[i] * k + (a[i] * s + b[i] * t) * 45));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.plane); gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(q));
    gl.enable(gl.STENCIL_TEST); gl.uniform1f(u.lift, 0);
    for (const g of m.groups) {
      if (!this.caps.includes(g.id) || this.hidden.has(g.id)) continue;
      gl.clear(gl.STENCIL_BUFFER_BIT); gl.colorMask(false, false, false, false); gl.depthMask(false); gl.disable(gl.DEPTH_TEST);
      gl.stencilFunc(gl.ALWAYS, 0, 1); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
      gl.bindVertexArray(this.mesh); gl.uniform1i(u.mode, 0); gl.uniform4fv(u.clip, this.clip); gl.uniform3fv(u.lo, this.o); gl.uniform1f(u.span, m.span); gl.drawArrays(gl.TRIANGLES, g.f, g.n);
      gl.colorMask(true, true, true, true); gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.stencilFunc(gl.EQUAL, 1, 1); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      gl.bindVertexArray(this.face); gl.uniform1i(u.mode, 2); gl.uniform1f(u.a, 1); gl.uniform3fv(u.col, hex(Math.abs(n[2]) > .9 && /^da|^de/.test(g.id) ? g.c : '#23262a')); gl.uniform4f(u.clip, 0, 0, 0, 1e9); gl.uniform3f(u.lo, 0, 0, 0); gl.uniform1f(u.span, 1); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.STENCIL_TEST); gl.uniform3fv(u.lo, this.o); gl.uniform1f(u.span, m.span);
  }
  draw() {
    const { gl, u, c } = this, d = Math.min(devicePixelRatio || 1, 2), W = Math.round(c.clientWidth * d), H = Math.round(c.clientHeight * d); if (!W || !H) return;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const rad = Math.PI / 180, a = this.az * rad, e = this.el * rad, T = this.target, asp = W / H;
    const far = this.dist * Math.max(1, 1.15 / asp), eye = this.eye = [T[0] + far * Math.cos(e) * Math.cos(a), T[1] + far * Math.cos(e) * Math.sin(a), T[2] + far * Math.sin(e)];
    const f = 1 / Math.tan(this.fov * rad / 2), n = far / 40, r = far * 5, wide = asp > 1.15;
    const proj = new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, wide ? -this.shift[0] : 0, wide ? -this.shift[1] : this.low || 0, (r + n) / (n - r), -1, 0, 0, 2 * r * n / (n - r), 0]);
    const M = mul(proj, look(eye, T)), L = norm(this.sun || [.55, -.5, .8]), s = this.shadow;
    const S = mul(new Float32Array([1 / s, 0, 0, 0, 0, 1 / s, 0, 0, 0, 0, -1 / (2 * s), 0, 0, 0, 0, 1]), look(L.map((v, i) => v * s), [0, 0, 0]));
    gl.useProgram(this.P); gl.enable(gl.DEPTH_TEST); gl.disable(gl.SCISSOR_TEST);
    gl.uniform3fv(u.L, L); gl.uniform3fv(u.eye, eye); gl.uniform4fv(u.clip, this.clip); gl.uniform1i(u.map, 0);
    gl.bindTexture(gl.TEXTURE_2D, null); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb); gl.viewport(0, 0, 2048, 2048); gl.clear(gl.DEPTH_BUFFER_BIT); this.groups(S, S, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.viewport(0, 0, W, H); gl.clearColor(...hex(this.bg), 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const x = this.split === null ? 0 : Math.round(this.split * W);
    if (this.split !== null) gl.enable(gl.SCISSOR_TEST);
    if (x < W) { if (this.split !== null) gl.scissor(x, 0, W - x, H); this.groups(M, S, 1); }
    if (x > 0 && this.cloud) { gl.scissor(0, 0, x, H); gl.bindVertexArray(this.cloud.v); gl.uniformMatrix4fv(u.M, false, M); gl.uniform1i(u.mode, 3); gl.uniform4f(u.clip, 0, 0, 0, 1e9); gl.uniform1f(u.lift, 0); gl.uniform3fv(u.lo, this.cloud.o); gl.uniform1f(u.span, this.cloud.span); gl.uniform1f(u.px, .15 * f * H / 2); gl.drawArrays(gl.POINTS, 0, this.cloud.n); }
  }
  zoom(k) { this.dist = Math.min(this.start.dist * 2, Math.max(this.start.dist * .3, this.dist * k)); this.spin = false; this.ask(); }
  home() { Object.assign(this, this.start); this.ask(); }
  bind() {
    const c = this.c, pts = new Map(); let gap = 0; if (this.fixed) return;
    c.addEventListener('pointerdown', e => { pts.set(e.pointerId, [e.clientX, e.clientY]); c.setPointerCapture(e.pointerId); this.held = true; this.spin = false; });
    c.addEventListener('pointermove', e => {
      const p = pts.get(e.pointerId); if (!p) return; const q = [e.clientX, e.clientY];
      if (pts.size === 1) { this.az -= (q[0] - p[0]) * .3; this.el = Math.min(88, Math.max(1, this.el + (q[1] - p[1]) * .25)); }
      pts.set(e.pointerId, q);
      if (pts.size === 2) { const [a, b] = [...pts.values()], g = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) this.zoom(gap / g); gap = g; }
      this.ask();
    });
    for (const t of ['pointerup', 'pointercancel']) c.addEventListener(t, e => { pts.delete(e.pointerId); gap = 0; this.held = pts.size > 0; });
    c.addEventListener('keydown', e => { const k = { ArrowLeft: [-6, 0], ArrowRight: [6, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key]; if (k) { e.preventDefault(); this.spin = false; this.az += k[0]; this.el = Math.min(88, Math.max(1, this.el + k[1])); this.ask(); } else if (e.key === '+') this.zoom(.88); else if (e.key === '-') this.zoom(1.14); });
  }
}
