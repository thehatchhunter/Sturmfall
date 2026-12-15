'use strict';
// Eigener kleiner WebGL-Renderer (keine Bibliotheken noetig)
const R3D = (() => {
  const LV = S.LV;
  const HOR = [.67, .83, .95], TOP = [.28, .52, .85];
  let gl, cv, prog, gprog, sprog, aP, aN, aC, uM, uNM, uVP, uTint, uAlpha, uEmis, uPat, uCam, ccss = [1, 1];
  const vp = new Float32Array(16), cam = [0, 0, 0], fwd = [1, 0], WHITE = [1, 1, 1];
  let curMesh = null, ground = null, skyQ = null, horizon = 0;
  const M = {};
  const rgbCache = {};
  const rgb = h => rgbCache[h] || (rgbCache[h] = [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255]);
  const hs = n => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

  // ------------------------------------------------------------ Mesh-Bau
  class MB {
    constructor() { this.v = []; }
    tri(a, b, c, col, ctr) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      const mx = (a[0] + b[0] + c[0]) / 3 - ctr[0], my = (a[1] + b[1] + c[1]) / 3 - ctr[1], mz = (a[2] + b[2] + c[2]) / 3 - ctr[2];
      if (nx * mx + ny * my + nz * mz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      for (const p of [a, b, c]) this.v.push(p[0], p[1], p[2], nx, ny, nz, col[0], col[1], col[2], col[3]);
    }
    quad(a, b, c, d, col, ctr) { this.tri(a, b, c, col, ctr); this.tri(a, c, d, col, ctr); }
    box(x0, y0, z0, x1, y1, z1, col) {
      const p = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], ctr = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
      for (const f of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [3, 2, 6, 7], [0, 3, 7, 4], [1, 2, 6, 5]]) this.quad(p[f[0]], p[f[1]], p[f[2]], p[f[3]], col, ctr);
      return this;
    }
    cyl(cx, cy, cz, r, h, seg, col, r2 = r, caps = true) {
      const ctr = [cx, cy + h / 2, cz];
      for (let i = 0; i < seg; i++) {
        const a0 = i / seg * 6.2832, a1 = (i + 1) / seg * 6.2832;
        const b0 = [cx + Math.cos(a0) * r, cy, cz + Math.sin(a0) * r], b1 = [cx + Math.cos(a1) * r, cy, cz + Math.sin(a1) * r];
        const t0 = [cx + Math.cos(a0) * r2, cy + h, cz + Math.sin(a0) * r2], t1 = [cx + Math.cos(a1) * r2, cy + h, cz + Math.sin(a1) * r2];
        if (r2 > 0) this.quad(b0, b1, t1, t0, col, ctr); else this.tri(b0, b1, t0, col, ctr);
        if (caps) { if (r2 > 0) this.tri([cx, cy + h, cz], t0, t1, col, ctr); this.tri([cx, cy, cz], b0, b1, col, ctr); }
      }
      return this;
    }
    sphere(cx, cy, cz, rx, ry, rz, seg, rings, col, jit = 0, seed = 0) {
      const g = [], ctr = [cx, cy, cz];
      for (let i = 0; i <= rings; i++) {
        const row = [], ph = i / rings * Math.PI;
        for (let j = 0; j <= seg; j++) {
          const th = j / seg * 6.2832, k = 1 + (jit ? (hs(i * 31 + (j % seg) * 7 + seed) - .5) * jit : 0);
          row.push([cx + rx * k * Math.sin(ph) * Math.cos(th), cy + ry * k * Math.cos(ph), cz + rz * k * Math.sin(ph) * Math.sin(th)]);
        }
        g.push(row);
      }
      for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) this.quad(g[i][j], g[i][j + 1], g[i + 1][j + 1], g[i + 1][j], col, ctr);
      return this;
    }
    wedge(col) { // Rampe: steigt entlang +x von 0 auf 1
      const A = [-.5, 0, -.5], B = [.5, 0, -.5], C = [.5, 1, -.5], A2 = [-.5, 0, .5], B2 = [.5, 0, .5], C2 = [.5, 1, .5], ctr = [0, .33, 0];
      this.quad(A, C, C2, A2, col, ctr); this.quad(B, C, C2, B2, col, ctr); this.quad(A, B, B2, A2, col, ctr);
      this.tri(A, B, C, col, ctr); this.tri(A2, B2, C2, col, ctr);
      return this;
    }
    build() {
      const m = { n: this.v.length / 10, buf: gl.createBuffer() };
      gl.bindBuffer(gl.ARRAY_BUFFER, m.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.v), gl.STATIC_DRAW);
      return m;
    }
  }
  const C = (h, a = 0) => { const c = rgb(h); return [c[0], c[1], c[2], a]; };

  function buildMeshes() {
    M.box = new MB().box(-.5, 0, -.5, .5, 1, .5, [1, 1, 1, 1]).build();
    M.cyl = new MB().cyl(0, 0, 0, 1, 1, 18, [1, 1, 1, 1]).build();
    M.sphere = new MB().sphere(0, 0, 0, 1, 1, 1, 12, 8, [1, 1, 1, 1]).build();
    M.wedge = new MB().wedge([1, 1, 1, 1]).build();
    M.storm = new MB().cyl(0, 0, 0, 1, 1, 56, [1, 1, 1, 1], 1, false).build();
    const t = new MB();
    t.cyl(0, 0, 0, .2, 1.3, 8, C('#6b4a2b'));
    t.cyl(0, .9, 0, 1.25, 1.2, 9, C('#2f7a2e', 1), 0.1); t.cyl(0, 1.8, 0, 1.0, 1.2, 9, C('#3a8a35', 1), 0.05); t.cyl(0, 2.6, 0, .72, 1.2, 9, C('#4a9a40', 1), 0);
    M.tree = t.build();
    M.rock = new MB().sphere(0, .2, 0, 1, .75, 1, 7, 5, C('#9aa1ab', 1), .35, 3).build();
    const car = new MB();
    car.box(-34, 8, -22, 34, 24, 22, C('#ffffff', 1)).box(-16, 24, -18, 18, 38, 18, C('#9fd0f0')).box(-34, 4, -22, 34, 9, 22, C('#222'));
    for (const x of [-22, 22]) for (const z of [-23, 23]) car.cyl(x, 0, z + (z > 0 ? 2 : -2), 8, 4, 10, C('#151515'));
    car.cyl(0, 0, 0, 0, 0, 3, C('#000')); M.car = car.build();
    const ch = new MB();
    ch.box(-22, 0, -15, 22, 17, 15, C('#8b5a2b')).box(-23, 17, -16, 23, 28, 16, C('#b57a35')).box(-4, 12, 14, 4, 22, 17, C('#ffd23a')).box(-23, 8, -16, 23, 11, 16, C('#3a2410'));
    M.chest = ch.build();
    const ship = new MB();
    ship.sphere(0, 0, 0, 105, 32, 38, 14, 8, C('#2f5fb0'), 0).sphere(10, 8, 0, 95, 12, 40, 12, 6, C('#e8eefc')).box(-110, 10, -4, -70, 55, 4, C('#c4361f'))
      .box(-120, 35, -48, -80, 40, 48, C('#c4361f')).sphere(86, 6, 0, 28, 20, 24, 10, 6, C('#9fd8ff')).box(-40, 30, -70, 20, 34, 70, C('#d9dde6'));
    for (let i = -3; i <= 3; i++) ship.sphere(i * 24, 6, 36, 6, 6, 3, 6, 4, C('#9fd8ff')).sphere(i * 24, 6, -36, 6, 6, 3, 6, 4, C('#9fd8ff'));
    M.ship = ship.build();
    const p = new MB();
    p.cyl(0, 0, -7, 5.5, 30, 8, C('#2b2f3a')).cyl(0, 0, 7, 5.5, 30, 8, C('#2b2f3a'))
      .box(-9, 26, -13, 9, 58, 13, C('#ffffff', 1)).box(-15, 30, -9, -9, 56, 9, C('#2b2f3a'))
      .box(0, 42, 11, 17, 51, 17, C('#ffffff', 1)).box(0, 42, -17, 17, 51, -11, C('#ffffff', 1))
      .sphere(1, 69, 0, 11, 11, 11, 10, 7, C('#f1cfa8')).sphere(0, 73, 0, 12.5, 8, 12.5, 10, 6, C('#ffffff', 1));
    M.player = p.build();
    M.canopy = new MB().sphere(0, 0, 0, 1, .55, 1, 14, 6, C('#ffffff', 1)).build();
    const gun = (len, th, extra) => { const g = new MB(); g.box(0, -th / 2, -th / 2, len, th / 2, th / 2, [.85, .85, .85, 1]).box(2, -th / 2 - 8, -th / 2, 7, -th / 2, th / 2, [.6, .6, .6, 1]); if (extra) extra(g, len, th); return g.build(); };
    M.pistol = gun(16, 5); M.smg = gun(24, 6, (g, l) => g.box(10, -14, -2, 14, -3, 2, [.6, .6, .6, 1]));
    M.rifle = gun(34, 6, (g, l) => g.box(12, -14, -2, 17, -3, 2, [.6, .6, .6, 1]).box(-8, -4, -3, 0, 4, 3, [.7, .7, .7, 1]));
    M.shotgun = gun(32, 7, (g, l) => g.box(-8, -4, -3.5, 2, 3, 3.5, [.7, .7, .7, 1]));
    M.sniper = gun(46, 5, (g, l) => g.box(10, 3, -2, 24, 8, 2, [.55, .55, .55, 1]).box(-8, -4, -3, 0, 4, 3, [.7, .7, .7, 1]));
    M.rocket = new MB().box(-4, -6, -6, 36, 6, 6, [.85, .85, .85, 1]).box(30, -8, -8, 38, 8, 8, [.6, .6, .6, 1]).build();
    M.pick = new MB().box(0, -1.5, -1.5, 30, 1.5, 1.5, C('#6b4a2a')).box(26, -13, -2, 31, 13, 2, C('#c8ced6')).build();
    M.heal = new MB().box(0, -5, -5, 12, 5, 5, C('#f3f3f3')).box(5, -5, -1, 7, 5, 1, C('#e04646')).build();
  }

  // ------------------------------------------------------------ Shader
  const VS = `attribute vec3 aP;attribute vec3 aN;attribute vec4 aC;uniform mat4 uVP,uM;uniform mat3 uNM;varying vec3 vW,vN;varying vec4 vC;
void main(){vec4 w=uM*vec4(aP,1.);vW=w.xyz;vN=normalize(uNM*aN);vC=aC;gl_Position=uVP*w;}`;
  const HEAD = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;
  const FS = HEAD + `varying vec3 vW,vN;varying vec4 vC;uniform vec3 uTint,uCam,uFog;uniform float uAlpha,uEmis;uniform int uPat;
void main(){
  vec3 base=vC.rgb*mix(vec3(1.),uTint,vC.a);vec3 N=normalize(vN);
  if(uPat>0){float u=vW.x+vW.z;float v=abs(N.y)>.5?vW.z:vW.y;float m=0.;
    if(uPat==1){m=step(fract(v/14.),.08);}
    else if(uPat==2){float row=floor(v/18.);float u2=u+mod(row,2.)*20.;m=max(step(fract(v/18.),.1),step(fract(u2/40.),.07));}
    else{m=max(step(fract(u/45.),.045),step(fract(v/50.),.05));}
    base*=1.-.3*m;}
  float l=max(dot(N,normalize(vec3(.45,.8,.35))),0.);
  vec3 col=base*(.42+.2*(N.y*.5+.5)+.62*l);
  col=mix(col,base*1.25,uEmis);
  float f=clamp((length(vW-uCam)-1000.)/1900.,0.,1.);
  gl_FragColor=vec4(mix(col,uFog,f),uAlpha);}`;
  const GFS = HEAD + `varying vec3 vW,vN;varying vec4 vC;uniform vec3 uCam,uFog,uL0,uL1;uniform float uT,uMap;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float nz(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y);}
void main(){
  vec2 p=vW.xz;float n=nz(p/300.)*.55+nz(p/80.)*.3+nz(p/24.)*.15;
  vec3 col=mix(vec3(.27,.49,.19),vec3(.38,.62,.26),n);col*=.94+.06*h(floor(p/250.));
  float d=min(length(p-uL0.xy)-uL0.z,length(p-uL1.xy)-uL1.z);
  float md=min(min(p.x,p.y),min(uMap-p.x,uMap-p.y));
  if(md>0.){ if(md<45.)col=vec3(.84,.78,.52); if(d<28.)col=vec3(.84,.78,.52); if(d<0.)col=mix(vec3(.15,.4,.7),vec3(.3,.6,.88),.5+.5*sin(p.x*.02+uT*1.3)*sin(p.y*.025+uT));}
  else col=mix(vec3(.07,.22,.42),vec3(.12,.34,.56),.5+.5*sin(p.x*.01+uT)*sin(p.y*.012+uT*.8));
  float f=clamp((length(vW-uCam)-1000.)/1900.,0.,1.);
  gl_FragColor=vec4(mix(col,uFog,f),1.);}`;
  const SVS = `attribute vec2 aQ;varying vec2 v;void main(){v=aQ;gl_Position=vec4(aQ,.9999,1.);}`;
  const SFS = HEAD + `varying vec2 v;uniform float uH;uniform vec3 uHor,uTop;void main(){float t=clamp((v.y-uH)/(1.-uH+.001),0.,1.);gl_FragColor=vec4(mix(uHor,uTop,pow(t,.55)),1.);}`;

  function compile(vs, fs) {
    const mk = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, vs.includes('aQ') ? 'aQ' : 'aP'); if (!vs.includes('aQ')) { gl.bindAttribLocation(p, 1, 'aN'); gl.bindAttribLocation(p, 2, 'aC'); }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }
  const U = (p, n) => gl.getUniformLocation(p, n);

  function init(canvas) {
    cv = canvas;
    try {
      gl = cv.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'high-performance' }) || cv.getContext('experimental-webgl');
      if (!gl) return false;
      prog = compile(VS, FS); gprog = compile(VS, GFS); sprog = compile(SVS, SFS);
      buildMeshes();
      ground = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ground);
      const a = -14000, b = 22000; gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([a, 0, a, b, 0, a, b, 0, b, a, 0, a, b, 0, b, a, 0, b]), gl.STATIC_DRAW);
      skyQ = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, skyQ); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
      gl.enable(gl.DEPTH_TEST);
      return true;
    } catch (e) { console.error('WebGL-Fehler:', e); return false; }
  }

  function resize(cssW, cssH, scale) {
    ccss = [cssW, cssH];
    const w = Math.max(2, Math.round(cssW * scale)), h = Math.max(2, Math.round(cssH * scale));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  }

  // ------------------------------------------------------------ Matrizen
  function persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]; }
  function look(e, c) {
    let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2], l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = zz, xy = 0, xz = -zx; l = Math.hypot(xx, xz); xx /= l; xz /= l;  // up = (0,1,0): x = up x z
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return [xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0, -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1];
  }
  function mul(a, b) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; }

  // ------------------------------------------------------------ Zeichnen
  const MM = new Float32Array(16), NM = new Float32Array(9);
  function bind(m) {
    if (curMesh === m) return; curMesh = m;
    gl.bindBuffer(gl.ARRAY_BUFFER, m.buf);
    gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 40, 0); gl.vertexAttribPointer(aN, 3, gl.FLOAT, false, 40, 12); gl.vertexAttribPointer(aC, 4, gl.FLOAT, false, 40, 24);
  }
  // Weltkoordinaten: (wx, wy) = Spielfeld, h = Hoehe
  function put(m, wx, wy, h, yaw, sx, sy, sz, tint, alpha, emis, pat) {
    bind(m);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    MM[0] = c * sx; MM[1] = 0; MM[2] = -s * sx; MM[3] = 0; MM[4] = 0; MM[5] = sy; MM[6] = 0; MM[7] = 0; MM[8] = s * sz; MM[9] = 0; MM[10] = c * sz; MM[11] = 0; MM[12] = wx; MM[13] = h; MM[14] = wy; MM[15] = 1;
    gl.uniformMatrix4fv(uM, false, MM);
    NM[0] = c / sx; NM[1] = 0; NM[2] = -s / sx; NM[3] = 0; NM[4] = 1 / sy; NM[5] = 0; NM[6] = s / sz; NM[7] = 0; NM[8] = c / sz;
    gl.uniformMatrix3fv(uNM, false, NM);
    gl.uniform3fv(uTint, tint || WHITE); gl.uniform1f(uAlpha, alpha === undefined ? 1 : alpha); gl.uniform1f(uEmis, emis || 0); gl.uniform1i(uPat, pat || 0);
    gl.drawArrays(gl.TRIANGLES, 0, m.n);
  }

  const PAT = { wood: 1, stone: 2, metal: 3 };
  const ROOF = ['#a85a3c', '#586a86', '#7a4a40', '#4f7a6a', '#8c7a4a'], FLOOR = ['#a98458', '#9a9ca6', '#b0795f', '#88a392', '#b9a56d'];
  const TREEC = [[.9, 1, .9], [.8, .95, 1], [1.1, 1.05, .85]];
  const AMMOC = { light: '#e9d36b', medium: '#d98c3a', shells: '#d9534f', heavy: '#8a8fa0', rockets: '#f07a2a' };
  const topOf = o => o.t === 'tree' ? 150 : o.t === 'rock' ? o.r * 1.2 : o.t === 'car' ? 45 : o.t === 'crate' ? 62 : ((o.lv || 0) + 1) * LV;

  function piece(o, tint, alpha, emis, pat) {
    const lv = o.lv || 0;
    if (o.k === 'floor') put(M.box, o.x, o.y, lv * LV - 8, 0, o.w, 8, o.h, tint, alpha, emis, pat);
    else if (o.k === 'ramp') put(M.wedge, o.x, o.y, lv * LV, -o.dir * Math.PI / 2, o.w, LV, o.h, tint, alpha, emis, pat);
    else put(M.box, o.x, o.y, lv * LV, 0, o.w, LV, o.h, tint, alpha, emis, pat);
  }

  function render(G, V) {
    const W = ccss[0], H = ccss[1], t = V.t;
    gl.viewport(0, 0, cv.width, cv.height);
    // ---- Kamera
    const f = [Math.cos(V.yaw), Math.sin(V.yaw)];
    const ty = V.z + V.h, tx = V.x, tz = V.y;
    let D = V.dist;
    if (V.collide) {
      const near = G.grid.near(tx, tz, D + 60);
      for (let s = .15; s <= 1.001; s += .1) {
        const sd = s * D, sx = tx - f[0] * Math.cos(V.pitch) * sd, sz = tz - f[1] * Math.cos(V.pitch) * sd, sy = ty + Math.sin(V.pitch) * sd;
        let hit = false;
        for (const o of near) { if (o.k === 'floor' || o.k === 'ramp') continue; if (sy < topOf(o) && sy > (o.lv || 0) * LV - 5 && S.pushOut(sx, sz, 14, o)) { hit = true; break; } }
        if (hit) { D = Math.max(60, sd - 22); break; }
      }
    }
    const back = Math.cos(V.pitch) * D;
    const eye = [tx - f[0] * back, ty + Math.sin(V.pitch) * D + (V.pitch < 0 ? 0 : 0), tz - f[1] * back];
    if (eye[1] < 8) eye[1] = 8;
    const ctr = V.aimRay ? [eye[0] + f[0] * 400, eye[1] - (eye[1] - (V.z + 45)) * (400 / 700), eye[2] + f[1] * 400] : [tx, ty, tz];
    const asp = W / H, fov = (W / H < 1 ? 78 : 64) * Math.PI / 180;
    const m = mul(persp(fov, asp, 8, 6000), look(eye, ctr)); vp.set(m);
    cam[0] = eye[0]; cam[1] = eye[1]; cam[2] = eye[2];
    const fl = Math.hypot(ctr[0] - eye[0], ctr[2] - eye[2]) || 1; fwd[0] = (ctr[0] - eye[0]) / fl; fwd[1] = (ctr[2] - eye[2]) / fl;
    const tanH = Math.tan(fov / 2) * asp;
    const alpha = Math.atan2(eye[1] - ctr[1], fl);
    horizon = Math.max(-1.2, Math.min(1.2, Math.tan(alpha) / Math.tan(fov / 2)));
    V.camX = eye[0]; V.camZ = eye[2];

    // ---- Himmel
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.useProgram(sprog); gl.enableVertexAttribArray(0); gl.disableVertexAttribArray(1); gl.disableVertexAttribArray(2);
    gl.bindBuffer(gl.ARRAY_BUFFER, skyQ); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1f(U(sprog, 'uH'), horizon); gl.uniform3fv(U(sprog, 'uHor'), HOR); gl.uniform3fv(U(sprog, 'uTop'), TOP);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT);

    // ---- Boden
    gl.useProgram(gprog); curMesh = null;
    gl.bindBuffer(gl.ARRAY_BUFFER, ground); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.disableVertexAttribArray(1); gl.disableVertexAttribArray(2);
    gl.uniformMatrix4fv(U(gprog, 'uVP'), false, vp); gl.uniformMatrix4fv(U(gprog, 'uM'), false, new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
    gl.uniform3fv(U(gprog, 'uCam'), cam); gl.uniform3fv(U(gprog, 'uFog'), HOR); gl.uniform1f(U(gprog, 'uT'), t); gl.uniform1f(U(gprog, 'uMap'), S.MAP);
    const L = G.lakes; gl.uniform3f(U(gprog, 'uL0'), L[0].x, L[0].y, L[0].r); gl.uniform3f(U(gprog, 'uL1'), L[1].x, L[1].y, L[1].r);
    gl.uniformMatrix3fv(U(gprog, 'uNM'), false, new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]));
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // ---- Objekte
    gl.useProgram(prog); curMesh = null;
    aP = 0; aN = 1; aC = 2; gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1); gl.enableVertexAttribArray(2);
    uM = U(prog, 'uM'); uNM = U(prog, 'uNM'); uTint = U(prog, 'uTint'); uAlpha = U(prog, 'uAlpha'); uEmis = U(prog, 'uEmis'); uPat = U(prog, 'uPat');
    gl.uniformMatrix4fv(U(prog, 'uVP'), false, vp); gl.uniform3fv(U(prog, 'uCam'), cam); gl.uniform3fv(U(prog, 'uFog'), HOR);
    const vis = (x, y, r) => {
      const dx = x - cam[0], dy = y - cam[2], a = dx * fwd[0] + dy * fwd[1], b = Math.abs(-dx * fwd[1] + dy * fwd[0]);
      return a > -r - 60 && b < (Math.max(a, 0) + 80) * tanH * 1.08 + r + 80;
    };
    const shadows = [], beams = [];
    const R = V.far || 2300;
    const near = G.grid.near(V.camX + fwd[0] * 900, V.camZ + fwd[1] * 900, R * .72);

    // Haeuser: Boden und Dach
    for (const h of G.houses) {
      if (!vis(h.x, h.y, Math.max(h.w, h.h) * .7) || Math.hypot(h.x - cam[0], h.y - cam[2]) > R) continue;
      put(M.box, h.x, h.y, 0, 0, h.w, 3, h.h, rgb(FLOOR[h.c]), 1, 0, 1);
      const inside = Math.abs(V.x - h.x) < h.w / 2 + 6 && Math.abs(V.y - h.y) < h.h / 2 + 6 && V.z < LV * .6;
      if (!inside) put(M.box, h.x, h.y, LV, 0, h.w + 26, 12, h.h + 26, rgb(ROOF[h.c]), 1, 0, 0);
    }
    for (const o of near) {
      if (!vis(o.x, o.y, o.r || Math.max(o.w, o.h) * .7)) continue;
      const dist2 = (o.x - cam[0]) ** 2 + (o.y - cam[2]) ** 2; if (dist2 > R * R) continue;
      if (o.t === 'tree') {
        const k = TREEC[o.id % 3]; put(M.tree, o.x, o.y, 0, o.id, o.r, o.r * (.9 + (o.id % 5) * .06), o.r, k, 1, 0, 0);
        if (dist2 < 1600 * 1600) shadows.push(o.x + 5, o.y + 6, o.r * 1.15);
      } else if (o.t === 'rock') { put(M.rock, o.x, o.y, 0, o.id, o.r, o.r * 1.1, o.r, o.flash > 0 ? [1.4, 1.4, 1.4] : [.85, .87, .9], 1, 0, 0); shadows.push(o.x + 4, o.y + 5, o.r * 1.1); }
      else if (o.t === 'car') { put(M.car, o.x, o.y, 0, (o.id % 4) * 1.57, 1, 1, 1, rgb(['#c0392b', '#2e86c1', '#d4ac0d', '#27ae60'][o.id % 4]), 1, 0, 0); shadows.push(o.x, o.y, 42); }
      else if (o.t === 'crate') put(M.box, o.x, o.y, 0, o.id, 62, 62, 62, o.flash > 0 ? [1.6, 1.3, .9] : rgb('#b07a3d'), 1, 0, 1);
      else {
        const hp = o.hp / (o.max || o.hp), fl = o.flash > 0 ? 1.5 : (.55 + .45 * hp);
        const base = o.t === 'build' ? rgb(S.MATS[o.mat].color) : rgb('#b9b2a2');
        piece(o, [base[0] * fl, base[1] * fl, base[2] * fl], 1, 0, o.t === 'build' ? PAT[o.mat] : 2);
      }
    }

    // Spieler
    const drawPlayer = (x, y, z, aim, sk, nm, w, sh, glideAlt, moving, id, swing) => {
      const c = rgb(V.skins[sk % 8]), bob = moving ? Math.sin(t * 13 + id) * 2 : 0, yaw = -aim;
      put(M.player, x, y, z + glideAlt + bob, yaw, 1, 1, 1, c, 1, 0, 0);
      const wk = w || 'pick', wm = M[wk === 'heal' ? 'heal' : wk];
      if (wm) {
        const ox = 12, oz = 14, cs = Math.cos(yaw), sn = Math.sin(yaw);
        const sw = swing > 0 ? (1 - swing / .2) * 1.7 - .85 : 0;
        put(wm, x + ox * cs + oz * sn, y - ox * sn + oz * cs, z + glideAlt + 46 + bob, yaw - sw, 1, 1, 1, wk === 'pick' || wk === 'heal' ? null : [.18, .19, .22], 1, 0, 0);
      }
      if (glideAlt > 0) {
        put(M.canopy, x, y, z + glideAlt + 118, yaw, 52, 52, 52, c, 1, 0, 0);
        for (const [dx, dz] of [[-30, -30], [30, 30], [-30, 30], [30, -30]]) put(M.box, x + dx * .5, y + dz * .5, z + glideAlt + 70, 0, 1.4, 60, 1.4, [.9, .9, .9], 1, 0, 0);
      }
      if (!glideAlt) shadows.push(x, y, 20);
      if (sh) beams.push({ sphere: true, x, y, h: z + glideAlt + 38, r: 36, col: [.4, .85, 1], a: .22 });
    };
    for (const pl of V.players) drawPlayer(pl.x, pl.y, pl.z, pl.aim, pl.skin, pl.name, pl.w, pl.sh, pl.alt, pl.moving, pl.id, pl.swing);

    // Items und Kisten
    for (const it of G.items.values()) {
      if (!vis(it.x, it.y, 40) || (it.x - cam[0]) ** 2 + (it.y - cam[2]) ** 2 > 1700 * 1700) continue;
      const bob = 22 + Math.sin(t * 3 + it.id) * 3, sp = t * 1.6 + it.id;
      if (it.type === 'weapon') {
        const rc = rgb(S.RARITY[it.rarity].color);
        put(M[it.kind], it.x, it.y, bob, sp, 1.4, 1.4, 1.4, rc, 1, .45, 0); beams.push({ x: it.x, y: it.y, h: 0, ht: 150 + it.rarity * 30, r: 7, col: rc, a: .3 });
      } else if (it.type === 'ammo') put(M.box, it.x, it.y, bob - 6, sp, 16, 11, 12, rgb(AMMOC[it.kind]), 1, .15, 0);
      else if (it.type === 'heal') {
        if (it.kind === 'bandage') put(M.box, it.x, it.y, bob - 6, sp, 18, 8, 13, [.95, .95, .92], 1, .2, 0);
        else if (it.kind === 'medkit') put(M.box, it.x, it.y, bob - 8, sp, 24, 15, 18, rgb('#ff5a5a'), 1, .25, 0);
        else put(M.cyl, it.x, it.y, bob - 8, sp, it.kind === 'big' ? 10 : 7, it.kind === 'big' ? 20 : 14, it.kind === 'big' ? 10 : 7, rgb(S.HEALS[it.kind].color), 1, .35, 0);
        if (it.kind === 'big' || it.kind === 'mini') beams.push({ x: it.x, y: it.y, h: 0, ht: 90, r: 5, col: rgb(S.HEALS[it.kind].color), a: .25 });
      } else { for (const [dx, dz] of [[-6, 3], [6, 3], [0, -6]]) put(M.box, it.x + dx, it.y + dz, bob - 6, sp, 11, 9, 11, rgb(S.MATS[it.kind].color), 1, .1, 0); }
    }
    for (const c of G.chests.values()) {
      if (!vis(c.x, c.y, 60) || (c.x - cam[0]) ** 2 + (c.y - cam[2]) ** 2 > 2100 * 2100) continue;
      const k = c.supply ? 1.7 : 1.15;
      put(M.chest, c.x, c.y, 0, c.supply ? 0 : c.id, k, k, k, c.supply ? [1.35, 1.1, .4] : null, 1, c.supply ? .25 : 0, 0);
      beams.push({ x: c.x, y: c.y, h: 0, ht: c.supply ? 1400 : 260, r: c.supply ? 16 : 9, col: c.supply ? [1, .85, .2] : [1, .7, .3], a: c.supply ? .4 : .32 });
      shadows.push(c.x, c.y, 34 * k);
    }

    // Geschosse
    for (const b of V.bullets) {
      const a = Math.atan2(b.vy, b.vx), len = Math.hypot(b.vx, b.vy);
      if (b.w === 'rocket') { put(M.sphere, b.x, b.y, b.z + 42, 0, 8, 8, 8, [1, .6, .15], 1, 1, 0); put(M.box, b.x - Math.cos(a) * 20, b.y - Math.sin(a) * 20, b.z + 38, -a, 44, 7, 7, [1, .8, .3], 1, 1, 0); }
      else { const L = b.w === 'sniper' ? 120 : 62; put(M.box, b.x - b.vx / len * L / 2, b.y - b.vy / len * L / 2, b.z + 42, -a, L, 3.2, 3.2, b.w === 'sniper' ? [1, 1, .7] : [1, .85, .35], 1, 1, 0); }
    }
    // Effekte (Funken)
    for (const fx of G.fx) {
      const k = fx.t / fx.life;
      if (fx.k === 'burst') for (const [a, s] of fx.parts) put(M.box, fx.x + Math.cos(a) * s * fx.t, fx.y + Math.sin(a) * s * fx.t, 40 + s * .5 * fx.t - 520 * fx.t * fx.t, 0, 5 * (1 - k * .6), 5 * (1 - k * .6), 5 * (1 - k * .6), rgb(fx.color.length === 7 ? fx.color : '#ffffff'), 1, 1, 0);
      else if (fx.k === 'flash') put(M.sphere, fx.x, fx.y, 46, 0, 15 * (1 - k), 15 * (1 - k), 15 * (1 - k), [1, .95, .6], 1, 1, 0);
    }
    // Schiff
    if (G.ship && V.shipT < G.flight + 4) {
      const s = G.ship, kk = Math.min(1, V.shipT / G.flight);
      put(M.ship, s.x0 + (s.x1 - s.x0) * kk, s.y0 + (s.y1 - s.y0) * kk, S.GLIDE_H, -s.a, 1.2, 1.2, 1.2, null, 1, 0, 0);
    }

    // ---- Transparentes
    gl.enable(gl.BLEND); gl.depthMask(false);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    for (let i = 0; i < shadows.length; i += 3) put(M.cyl, shadows[i], shadows[i + 1], .8, 0, shadows[i + 2], .1, shadows[i + 2], [0, 0, 0], .3, 0, 0);
    for (const fx of G.fx) if (fx.k === 'boom') { const k = fx.t / fx.life; put(M.sphere, fx.x, fx.y, 40, 0, 130 * Math.sqrt(k), 130 * Math.sqrt(k), 130 * Math.sqrt(k), [1, .6, .2], (1 - k) * .7, 1, 0); put(M.sphere, fx.x, fx.y, 40, 0, 80 * Math.sqrt(k), 80 * Math.sqrt(k), 80 * Math.sqrt(k), [1, .9, .5], (1 - k) * .8, 1, 0); }
    for (const b of beams) if (b.sphere) put(M.sphere, b.x, b.y, b.h, 0, b.r, b.r * 1.5, b.r, b.col, b.a, .7, 0);
    // Vorschau eines Bauteils
    if (V.ghost) piece(V.ghost, V.ghost.ok === false ? [1, .3, .3] : [.4, .9, 1], .45, .8, 0);
    // Sturmwand
    const st = G.storm;
    if (st) {
      put(M.storm, st[0], st[1], -100, 0, st[2], 4200, st[2], [.55, .22, .95], .22 + .06 * Math.sin(t * 2), .7, 0);
      if (st[5] !== st[2] || st[7] === 0) put(M.storm, st[3], st[4], -100, 0, st[5], 2600, st[5], [1, 1, 1], .07, .8, 0);
    }
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ZERO, gl.ONE);
    for (const b of beams) if (!b.sphere) put(M.cyl, b.x, b.y, b.h, 0, b.r, b.ht, b.r, b.col, b.a, 1, 0);
    gl.disable(gl.BLEND); gl.depthMask(true);
  }

  function project(wx, wy, h) {
    const x = wx, y = h, z = wy, m = vp;
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12], cy = m[1] * x + m[5] * y + m[9] * z + m[13], cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 12) return null;
    return [(cx / cw * .5 + .5) * ccss[0], (1 - (cy / cw * .5 + .5)) * ccss[1], cw];
  }

  return { init, resize, render, project };
})();
