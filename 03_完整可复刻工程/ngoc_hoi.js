import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// Global time window: t in [232.8, 285.6) -> local u = t - 232.8 in [0, 52.8)
const T0 = 232.8, T1 = 285.6;
const W = 1920, H = 1080;
const L0 = 105.55, L1 = 106.15, B0 = 20.72, B1 = 21.18;
const CW = 1536, CH = 1178, HS = 0.16;
const CLON = 105.85, CLAT = 20.95;
const wx = lon => lon - CLON, wz = lat => CLAT - lat;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function keyed(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i], [t1, v1] = keys[i + 1];
    if (t <= t1) { const u = sst(t0, t1, t); return v0 + (v1 - v0) * u; }
  }
  return keys[keys.length - 1][1];
}
function hermiteKeys(keys, t) {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0].slice(1);
  if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
  let i = 0; while (keys[i + 1][0] < t) i++;
  const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(n - 1, i + 2)];
  const dt = k2[0] - k1[0], u = (t - k1[0]) / dt, u2 = u * u, u3 = u2 * u;
  const out = [];
  for (let j = 1; j < k1.length; j++) {
    const m1 = (k2[j] - k0[j]) / Math.max(1e-6, k2[0] - k0[0]) * dt * (i === 0 ? 0 : 1);
    const m2 = (k3[j] - k1[j]) / Math.max(1e-6, k3[0] - k1[0]) * dt * (i + 2 >= n ? 0 : 1);
    out.push((2 * u3 - 3 * u2 + 1) * k1[j] + (u3 - u2 * 2 + u) * m1 * 0.85 + (-2 * u3 + 3 * u2) * k2[j] + (u3 - u2) * m2 * 0.85);
  }
  return out;
}

const loadImg = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(i); i.src = src; });
const [imgD, imgH, pHue, pSun] = await Promise.all([
  loadImg('assets/detail_hanoi.jpg'),
  loadImg('assets/height_hanoi.png'),
  loadImg('img/nguyen_hue_pin.jpg'),
  loadImg('img/sun_shiyi_pin.jpg')
]);

const cv = document.createElement('canvas'); cv.width = CW; cv.height = CH;
const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(imgH, 0, 0);
const hdat = cx.getImageData(0, 0, CW, CH).data;
function heightAt(lon, lat) {
  const x = clamp(Math.round((lon - L0) / (L1 - L0) * (CW - 1)), 0, CW - 1);
  const y = clamp(Math.round((B1 - lat) / (B1 - B0) * (CH - 1)), 0, CH - 1);
  const k = (y * CW + x) * 4;
  return ((hdat[k] * 256 + hdat[k + 1]) / 65535) * HS;
}
const P = (lon, lat, lift = 0.005) => new THREE.Vector3(wx(lon), heightAt(lon, lat) + lift, wz(lat));

const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false); renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.96;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x04060a);
const camera = new THREE.PerspectiveCamera(30, W / H, 0.01, 50);

const tex = (img, srgb, nearest) => {
  const t = new THREE.Texture(img);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (nearest) { t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  else { t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter; }
  t.needsUpdate = true; return t;
};

const HA_HOI    = [105.865, 20.825];
const NGOC_HOI  = [105.852, 20.915];
const DAM_MUC   = [105.838, 20.955];
const DONG_DA   = [105.825, 21.006];
const THANGLONG = [105.840, 21.035];
const PONTOON   = [105.864, 21.037];
const GIA_LAM   = [105.888, 21.044];

const NOISE = `
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*vnoise(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return s;}
`;

const terrainMat = new THREE.ShaderMaterial({
  uniforms: {
    tColor: { value: tex(imgD, true, false) },
    tHeight: { value: tex(imgH, false, true) },
    uTime: { value: 0 },
    uTayY: { value: 20.78 },     // Tay Son crimson-gold front advancing north (latitude)
    uQingR: { value: 0.23 },     // Qing icy-blue garrison perimeter around Thang Long
    uNight: { value: 0.65 },
    uMist: { value: 0.0 },
    uDawn: { value: 0.0 }
  },
  vertexShader: `
    uniform sampler2D tHeight; varying vec2 vUv; varying vec3 vW;
    void main(){
      vUv = uv;
      ivec2 ip = ivec2(round(uv.x * ${CW - 1}.), round((1. - uv.y) * ${CH - 1}.));
      vec4 h = texelFetch(tHeight, ip, 0);
      float hh = (h.r * 255. * 256. + h.g * 255.) / 65535.;
      vec3 p = position; p.z = hh * ${HS.toFixed(3)};
      vec4 w = modelMatrix * vec4(p, 1.); vW = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: `
    uniform sampler2D tColor, tHeight;
    uniform float uTime, uTayY, uQingR, uNight, uMist, uDawn;
    varying vec2 vUv; varying vec3 vW;
    ${NOISE}
    void main(){
      vec3 base = texture2D(tColor, vUv).rgb * 0.84;
      vec2 p = vec2(${L0.toFixed(2)} + vUv.x * ${(L1 - L0).toFixed(2)}, ${B0.toFixed(2)} + vUv.y * ${(B1 - B0).toFixed(2)});
      float t = uTime;
      float n1 = fbm(p * 12.0 + vec2(t * 0.07, -t * 0.05));
      float n2 = fbm(p * 28.0 + 2.7);

      // Tay Son crimson-gold offensive wave surging north up the Red River plain
      float dy = (uTayY - p.y) + (n1 - 0.5) * 0.045 - abs(p.x - 105.845) * 0.25;
      float tay = smoothstep(-0.015, 0.015, dy);
      float et  = exp(-pow(dy / 0.012, 2.0));

      // Qing garrison icy-blue zone centered on Thang Long / Gia Lam
      float dq = length((p - vec2(105.855, 21.035)) * vec2(0.95, 1.05)) + (n1 - 0.5) * 0.04;
      float qing = smoothstep(-0.015, 0.015, uQingR - dq) * (1.0 - tay);
      float eq   = exp(-pow((uQingR - dq) / 0.012, 2.0)) * (1.0 - tay);

      float lum = dot(base, vec3(0.3, 0.59, 0.11));
      float tx = 0.85 + 0.30 * (n2 - 0.5);
      vec3 tayC  = mix(base * 0.58, lum * vec3(2.15, 0.48, 0.16) * tx + vec3(0.05, 0.015, 0.0), 0.82);
      vec3 qingC = mix(base * 0.58, lum * vec3(0.35, 0.88, 1.85) * tx + vec3(0.0, 0.02, 0.05), 0.78);

      vec3 c = base;
      c = mix(c, qingC, qing);
      c = mix(c, tayC, tay);
      c += vec3(2.2, 1.15, 0.28) * et * 0.38 + vec3(0.45, 1.1, 2.1) * eq * 0.30;

      // Night -> Misty Tet Dawn -> Morning Victory sun
      c *= mix(vec3(1.02, 0.95, 0.86), vec3(0.28, 0.38, 0.58), uNight);
      float fog = fbm(p * 18.0 + vec2(t * 0.12, t * 0.06));
      c = mix(c, vec3(0.42, 0.48, 0.54) * (0.42 + 0.30 * fog), uMist * 0.24);
      c += base * vec3(0.85, 0.45, 0.18) * uDawn * 0.26;

      float bx = min(vUv.x, 1.0 - vUv.x) * 32.0, by = min(vUv.y, 1.0 - vUv.y) * 26.0;
      c *= smoothstep(0.0, 1.6, min(bx, by));
      gl_FragColor = vec4(c, 1.0);
    }`
});

const terrain = new THREE.Mesh(new THREE.PlaneGeometry(L1 - L0, B1 - B0, 767, 588), terrainMat);
terrain.rotation.x = -Math.PI / 2;
scene.add(terrain);

// Thang Long Citadel glowing outline + Pontoon Bridge line
const citadelRing = [
  [105.826, 21.043], [105.854, 21.044], [105.856, 21.024], [105.827, 21.023], [105.826, 21.043]
];
scene.add(new THREE.Line(
  new THREE.BufferGeometry().setFromPoints(citadelRing.map(q => P(q[0], q[1], 0.003))),
  new THREE.LineBasicMaterial({ color: new THREE.Color(2.2, 1.65, 0.80), transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false })
));

const bridgeLine = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([P(105.854, 21.036, 0.004), P(105.873, 21.038, 0.004)]),
  new THREE.LineBasicMaterial({ color: new THREE.Color(2.4, 1.8, 0.7), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
);
scene.add(bridgeLine);

function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(255,255,255,0.82)');
  r.addColorStop(0.45, 'rgba(255,255,255,0.22)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const GT = glowTex();
function sprite(color, scale) {
  const m = new THREE.SpriteMaterial({ map: GT, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, depthTest: false });
  const s = new THREE.Sprite(m); s.scale.set(scale, scale, 1); scene.add(s); return s;
}

const spNgocHoi = sprite(new THREE.Color(1.25, 0.52, 0.14), 0.032);
spNgocHoi.position.copy(P(NGOC_HOI[0], NGOC_HOI[1], 0.006));
const spDongDa = sprite(new THREE.Color(1.35, 0.45, 0.12), 0.028);
spDongDa.position.copy(P(DONG_DA[0], DONG_DA[1], 0.006));

// 6 Wet-Straw Wooden Shield-Wall Blocks (浸湿稻草巨型木板盾阵!) advancing on Ngoc Hoi
const shields = [];
for (let i = 0; i < 6; i++) {
  const g = new THREE.BoxGeometry(0.0086, 0.0020, 0.0020);
  const m = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.22, 0.84, 0.28),
    transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const mesh = new THREE.Mesh(g, m);
  scene.add(mesh);
  shields.push(mesh);
}

// Artillery & battlefield fire particles
const NF = 200;
const fg = new THREE.BufferGeometry();
const fpos = new Float32Array(NF * 3), fpa = new Float32Array(NF);
fg.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
fg.setAttribute('pa', new THREE.BufferAttribute(fpa, 1));
const firePts = new THREE.Points(fg, new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute float pa; varying float va; void main(){ va=pa; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=(5.+34.*pa)*(0.55/-mv.z); gl_Position=projectionMatrix*mv; }`,
  fragmentShader: `varying float va; void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,0.,d); gl_FragColor=vec4(mix(vec3(2.6,0.4,0.08),vec3(3.2,2.0,0.6),va), a*va); }`
}));
firePts.frustumCulled = false;
scene.add(firePts);

// Tactical Arrows
const arrowProto = {
  vertexShader: `attribute float au; attribute float av; varying float vu; varying float vv; void main(){vu=au;vv=av;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform float prog,alpha,uTime; uniform vec3 col; varying float vu; varying float vv;
    void main(){ if(vu>prog) discard; float edge=1.-abs(vv); float core=smoothstep(0.,0.6,edge);
      float flow=0.55+0.45*smoothstep(.3,1.,fract(vu*14.-uTime*2.0));
      float head=smoothstep(prog-0.25,prog,vu); float tail=smoothstep(0.,0.08,vu);
      gl_FragColor=vec4(col*(0.9+2.2*head)*flow*(0.5+core), alpha*core*tail*(0.45+0.55*head)); }`
};
class BattleArrow {
  constructor(pts, hex, u0, u1, width = 0.008, hold = 8.0) {
    this.u0 = u0; this.u1 = u1; this.hold = hold; this.col = new THREE.Color(hex);
    this.curve = new THREE.CatmullRomCurve3(pts.map(p => P(p[0], p[1], 0.005)), false, 'centripetal');
    const N = 120, pos = [], au = [], av = [], idx = [];
    const sp = this.curve.getSpacedPoints(N);
    for (let i = 0; i <= N; i++) {
      const a = sp[i], tg = this.curve.getTangentAt(i / N);
      const nrm = new THREE.Vector3(-tg.z, 0, tg.x).normalize();
      const w = width * (0.38 + 0.62 * Math.min(1, i / N * 3));
      for (const s of [-1, 1]) {
        const q = a.clone().addScaledVector(nrm, s * w);
        pos.push(q.x, q.y, q.z); au.push(i / N); av.push(s);
      }
      if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('au', new THREE.Float32BufferAttribute(au, 1));
    g.setAttribute('av', new THREE.Float32BufferAttribute(av, 1));
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({ ...arrowProto, uniforms: { prog: { value: 0 }, alpha: { value: 0 }, uTime: { value: 0 }, col: { value: this.col } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, this.mat); scene.add(this.mesh);
    const hs = new THREE.Shape(); hs.moveTo(0, width * 2.2); hs.lineTo(-width * 1.4, -width * 0.45); hs.lineTo(0, 0); hs.lineTo(width * 1.4, -width * 0.45); hs.lineTo(0, width * 2.2);
    const hg = new THREE.ShapeGeometry(hs); hg.rotateX(-Math.PI / 2);
    this.head = new THREE.Mesh(hg, new THREE.MeshBasicMaterial({ color: this.col.clone().multiplyScalar(1.8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    scene.add(this.head);
  }
  update(u) {
    const p = clamp((u - this.u0) / (this.u1 - this.u0), 0, 1);
    const pe = 1 - Math.pow(1 - p, 2.1);
    const fade = sst(this.u0 - 0.2, this.u0 + 0.25, u) * (1 - sst(this.u1 + this.hold, this.u1 + this.hold + 1.4, u));
    this.mat.uniforms.prog.value = pe; this.mat.uniforms.alpha.value = fade; this.mat.uniforms.uTime.value = u;
    const vis = fade > 0.003;
    this.mesh.visible = this.head.visible = vis;
    if (!vis) return;
    const uu = clamp(pe, 0.002, 0.998);
    const hp = this.curve.getPointAt(uu), tg = this.curve.getTangentAt(uu);
    this.head.position.copy(hp); this.head.position.y += 0.002;
    this.head.rotation.set(0, Math.atan2(-tg.x, -tg.z) + Math.PI, 0);
    this.head.material.opacity = fade;
  }
}

const GOLD = 0xffbc38, RED = 0xf2381c, BLUE = 0x56a8ff;
const arrows = [
  // 1. Midnight encirclement of Ha Hoi (u = 0.5..6.5)
  new BattleArrow([[105.874, 20.75], [105.850, 20.79], [105.858, 20.828]], GOLD, 0.6, 5.2, 0.007, 5.5),
  new BattleArrow([[105.874, 20.75], [105.882, 20.79], [105.872, 20.828]], GOLD, 0.9, 5.5, 0.007, 5.5),

  // 2. Quang Trung main column advances to Ngoc Hoi (u = 10.5..19.5)
  new BattleArrow([[105.865, 20.825], [105.858, 20.870], [105.852, 20.898]], RED, 10.8, 18.5, 0.0095, 11.0),

  // 3. EXPLOSIVE BREAKTHROUGH: 100 War Elephants smash Ngoc Hoi -> Dam Muc -> Thang Long! (u = 30.1..39.5)
  new BattleArrow([[105.852, 20.908], [105.850, 20.935], [105.840, 20.965], [105.840, 21.024]], GOLD, 30.1, 39.2, 0.011, 11.0),
  new BattleArrow([[105.864, 20.910], [105.856, 20.945], [105.838, 20.956]], GOLD, 30.4, 36.8, 0.0075, 8.0), // Flanking Qing rout into Ink Marsh (Dam Muc)

  // 4. Admiral Dang Tien Dong's Western Surprise Attack on Dong Da -> Thang Long West Gate! (u = 31.2..40.2)
  new BattleArrow([[105.755, 20.915], [105.792, 20.965], [105.825, 21.006], [105.834, 21.028]], RED, 31.0, 39.8, 0.0095, 11.0),

  // 5. Sun Shiyi's panic flight across Red River Pontoon Bridge -> Gia Lam -> North! (u = 42.6..50.5)
  new BattleArrow([[105.844, 21.035], [105.865, 21.037], [105.892, 21.048], [105.97, 21.11]], BLUE, 42.6, 50.2, 0.0085, 3.0),
];

// Shockwave rings (Ha Hoi megaphone shock, Ngoc Hoi elephant breakthrough, Pontoon bridge snap)
function mkRing(r, g, b) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { a: { value: 0 }, col: { value: new THREE.Color(r, g, b) } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `varying vec2 vU; void main(){vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float a; uniform vec3 col; varying vec2 vU; void main(){float d=length(vU-.5)*2.; float ring=exp(-pow((d-0.9)/0.06,2.))+0.25*exp(-pow((d-0.72)/0.12,2.)); gl_FragColor=vec4(col*ring, ring*a);}`
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  m.rotation.x = -Math.PI / 2;
  scene.add(m);
  return m;
}
const ringGold1 = mkRing(3.0, 2.0, 0.6);
const ringGold2 = mkRing(3.2, 1.3, 0.35);
const ringRed   = mkRing(3.2, 0.7, 0.25);

const composer = new EffectComposer(renderer); composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
const bokeh = new BokehPass(scene, camera, { focus: 0.35, aperture: 0.002, maxblur: 0.0055 }); composer.addPass(bokeh);
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.28, 0.42, 0.92); composer.addPass(bloom);
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv;
    float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
    void main(){
      vec2 c = vUv - 0.5; float r = length(c * vec2(1.0, 0.62));
      vec2 off = c * 0.002 * r * 2.0;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      col *= mix(1.0, smoothstep(0.96, 0.18, r), 0.80);
      float g = h(vUv * vec2(1920., 1080.) + fract(uTime * 7.31) * 100.) - 0.5;
      col += g * 0.045 * (0.4 + 0.6 * (1.0 - dot(col, vec3(0.33))));
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`
});
composer.addPass(grade);
composer.addPass(new OutputPass());

// HUD DOM
const labRoot = document.getElementById('labels');
const pinRoot = document.getElementById('pins');
const bdgRoot = document.getElementById('badges');
const capRoot = document.getElementById('caps');

const PLACES = [
  ['升龙皇城', 105.840, 21.035],
  ['红河浮桥', 105.864, 21.037],
  ['嘉林清营', 105.892, 21.046],
  ['栋多岗',   105.825, 21.006],
  ['墨潭',     105.838, 20.955],
  ['玉洄大垒', 105.852, 20.915],
  ['河洄垒',   105.865, 20.825],
].map(([txt, lo, la]) => {
  const e = document.createElement('div'); e.className = 'lab'; e.textContent = txt;
  labRoot.appendChild(e);
  return { el: e, txt, p: P(lo, la, 0.006) };
});

function mkPin(name, imgSrc, enemy) {
  const d = document.createElement('div');
  d.className = 'pin' + (enemy ? ' enemy' : '');
  d.innerHTML = `<div class="pname">${name}</div><div class="ring"><img src="${imgSrc}"><div class="ploc"></div></div><div class="tip"></div>`;
  pinRoot.appendChild(d);
  return { el: d, loc: d.querySelector('.ploc') };
}
const pinHue = mkPin('光中帝 · 阮惠', 'img/nguyen_hue_pin.jpg', false);
const pinSun = mkPin('孙士毅', 'img/sun_shiyi_pin.jpg', true);

const BADGES = [
  [3.2,  10.4, 105.865, 20.825, '正月初三子夜 · 铁皮喇叭齐喊瓦解河洄', 'gold'],
  [12.0, 20.5, 105.852, 20.915, '正月初五破晓 · 清军万炮齐发撒满铁蒺藜', 'red'],
  [20.6, 29.8, 105.852, 20.898, '敢死队三人合抬湿稻草巨型木板盾墙推进', 'gold'],
  [30.3, 41.2, 105.852, 20.915, '木盾掀开百头战象破阵 · 许世亨战死栋多', 'gold'],
  [43.0, 51.8, 105.864, 21.037, '孙士毅裸马逃过红河 · 斩断浮桥万军落水', 'red'],
].map(([u0, u1, lo, la, txt, cls]) => {
  const e = document.createElement('div'); e.className = 'badge ' + cls; e.textContent = txt;
  bdgRoot.appendChild(e);
  return { u0, u1, v: P(lo, la, 0.010), txt, el: e };
});

const CAPS = [
  [0.4,  10.2, '1789 己 酉 春 节 · 正 月 初 三', '智 取 河 洄 垒', 'gold'],
  [11.4, 21.0, '正 月 初 五 破 晓 · 决 战 南 大 门', '血 战 玉 洄 · 湿 盾 顶 炮', 'red'],
  [30.2, 40.5, '百 象 踏 营 · 奇 袭 栋 多 岗', '玉 洄 栋 多 大 捷', 'gold'],
  [42.6, 51.2, '升 龙 陷 落 · 红 河 断 桥', '清 军 全 线 溃 败', 'red'],
].map(([u0, u1, yr, big, cls]) => {
  const e = document.createElement('div'); e.className = 'cap';
  e.innerHTML = `<div class="yr">${yr}</div><div class="big ${cls}">${big}</div>`;
  capRoot.appendChild(e);
  return { u0, u1, el: e };
});

// Camera keyframes [u, lon, lat, ln(dist), elevDeg, azimDeg]
const CK = [
  [0.0,  105.865, 20.820, Math.log(0.24), 42,  14],   // Ha Hoi midnight encirclement
  [9.5,  105.862, 20.845, Math.log(0.22), 40,  10],
  [14.0, 105.852, 20.905, Math.log(0.19), 38,  -8],   // Zoom into Ngoc Hoi Fort at dawn!
  [27.8, 105.852, 20.910, Math.log(0.145),33, -14],   // Tight battle-hush closeup on wet-straw shield wall!
  [31.5, 105.845, 20.935, Math.log(0.22), 40,  -6],   // Pull out as war elephants smash Ngoc Hoi & Dong Da!
  [40.5, 105.835, 20.995, Math.log(0.24), 42,   8],   // Sweep past Dong Da into Thang Long
  [45.0, 105.858, 21.036, Math.log(0.20), 40,  18],   // Red River Pontoon Bridge rout!
  [52.8, 105.865, 21.042, Math.log(0.26), 45,  24],
];

const flashEl = document.getElementById('flash');
const blackEl = document.getElementById('black');

window.renderFrame = function (t) {
  if (t < T0 || t >= T1) return false;
  const u = t - T0;

  terrainMat.uniforms.uTime.value = u;
  terrainMat.uniforms.uTayY.value = keyed([
    [0, 20.77], [6.5, 20.85], [18.0, 20.902], [30.1, 20.908], [39.5, 21.032], [48.0, 21.08]
  ], u);
  terrainMat.uniforms.uQingR.value = keyed([
    [0, 0.23], [6.5, 0.16], [30.1, 0.145], [40.0, 0.045], [47.0, 0.0]
  ], u);
  terrainMat.uniforms.uNight.value = keyed([[0, 0.72], [10.5, 0.62], [15.5, 0.22], [32.0, 0.05]], u);
  terrainMat.uniforms.uMist.value  = keyed([[0, 0.15], [11.5, 0.85], [29.5, 0.78], [38.0, 0.20]], u);
  terrainMat.uniforms.uDawn.value  = keyed([[0, 0.0],  [12.0, 0.35], [30.5, 0.88], [50.0, 0.65]], u);

  const [lon, lat, ld, el, az] = hermiteKeys(CK, u);
  const dist = Math.exp(ld);
  const tgt = new THREE.Vector3(wx(lon), heightAt(lon, lat) * 0.5, wz(lat));
  const e = el * Math.PI / 180, a = az * Math.PI / 180;
  camera.position.set(tgt.x + dist * Math.cos(e) * Math.sin(a), tgt.y + dist * Math.sin(e), tgt.z + dist * Math.cos(e) * Math.cos(a));

  let shk = 0;
  for (const [u0, amp] of [[11.6, 0.35], [30.12, 0.85], [46.4, 0.52]]) {
    if (u > u0) shk += amp * Math.exp(-(u - u0) * 4.5);
  }
  camera.position.x += Math.sin(u * 67) * shk * dist * 0.016;
  camera.position.y += Math.cos(u * 53) * shk * dist * 0.016;
  camera.lookAt(tgt); camera.updateMatrixWorld();
  camera.near = dist * 0.04; camera.far = dist * 14 + 10; camera.updateProjectionMatrix();

  bokeh.uniforms.focus.value = dist;
  arrows.forEach(ar => ar.update(u));

  // Wet-straw wooden shield-wall blocks advancing u = 17.5..31.5
  const shVis = sst(17.5, 19.2, u) * (1 - sst(30.6, 32.0, u));
  const shLat = keyed([[17.5, 20.892], [29.9, 20.910], [31.5, 20.914]], u);
  const splitOut = sst(30.05, 30.8, u) * 0.016;
  shields.forEach((m, idx) => {
    m.visible = shVis > 0.01;
    m.material.opacity = shVis * 0.92;
    const offset = (idx - 2.5) * 0.0115 + (idx < 3 ? -splitOut : splitOut);
    const pos = P(105.852 + offset, shLat + (idx % 2) * 0.0018, 0.0045);
    m.position.copy(pos);
  });

  // Pontoon bridge snaps at u = 46.4!
  bridgeLine.visible = u < 46.5;

  // Beacons & cannon fire particles
  const flick = 0.74 + 0.26 * Math.sin(u * 19);
  spNgocHoi.scale.setScalar(0.045 * flick);
  spNgocHoi.material.opacity = sst(10.5, 12.0, u) * (1 - sst(40.0, 43.0, u));
  spDongDa.scale.setScalar(0.040 * flick);
  spDongDa.material.opacity = sst(31.5, 33.0, u) * (1 - sst(43.0, 46.0, u));

  const fireVis = sst(11.4, 12.8, u) * (1 - sst(42.0, 46.0, u));
  for (let i = 0; i < NF; i++) {
    const r1 = Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1);
    const r2 = Math.sin(i * 78.233) * 1234.5 % 1;
    const r3 = Math.sin(i * 3.17) * 999.1 % 1;
    const age = (r1 + u * 0.92) % 1;
    const src = (u > 32.5 && i % 2 === 0) ? DONG_DA : NGOC_HOI;
    const baseP = P(src[0], src[1], 0.004);
    fpos[i * 3] = baseP.x + r2 * 0.020 + Math.sin(u * 3 + i) * 0.004 * age;
    fpos[i * 3 + 1] = baseP.y + age * 0.042;
    fpos[i * 3 + 2] = baseP.z + r3 * 0.020;
    fpa[i] = (1 - age) * fireVis;
  }
  fg.attributes.position.needsUpdate = true; fg.attributes.pa.needsUpdate = true;
  firePts.visible = fireVis > 0.01;

  // Shockwaves: Ha Hoi喇叭劝降 (u=3.6, 5.0), Ngoc Hoi百象破阵 (u=30.12, 30.35), 红河断桥 (u=46.4)
  const setRing = (uStart, dur, maxS, center, mesh) => {
    const p = clamp((u - uStart) / dur, 0, 1);
    mesh.visible = u > uStart && p < 1;
    mesh.position.copy(P(center[0], center[1], 0.007));
    const s = 0.015 + maxS * (1 - Math.pow(1 - p, 3));
    mesh.scale.set(s, s, 1);
    mesh.material.uniforms.a.value = 1 - p;
  };
  if (u < 15) {
    setRing(3.6, 1.8, 0.14, HA_HOI, ringGold1);
    setRing(5.0, 1.8, 0.16, HA_HOI, ringGold2);
    ringRed.visible = false;
  } else if (u < 42) {
    setRing(30.12, 1.7, 0.22, NGOC_HOI, ringGold1);
    setRing(33.2,  1.7, 0.18, DONG_DA,  ringGold2);
    ringRed.visible = false;
  } else {
    ringGold1.visible = ringGold2.visible = false;
    setRing(46.4, 1.9, 0.18, PONTOON, ringRed);
  }

  // Screen-space projection & strict Anti-Overlap HUD
  const proj = v => { const q = v.clone().project(camera); return [(q.x * 0.5 + 0.5) * W, (-q.y * 0.5 + 0.5) * H, q.z]; };
  const occupied = [[0, 930, 1920, 1080]];
  const addBox = (x0, y0, x1, y1) => occupied.push([x0, y0, x1, y1]);
  const overlaps = (x0, y0, x1, y1) => occupied.some(b => !(x1 < b[0] || x0 > b[2] || y1 < b[1] || y0 > b[3]));

  for (const c of CAPS) {
    const op = sst(c.u0, c.u0 + 0.5, u) * (1 - sst(c.u1 - 0.6, c.u1, u));
    c.el.style.opacity = op;
    c.el.style.transform = `translateY(${(1 - sst(c.u0, c.u0 + 0.6, u)) * 14}px)`;
    if (op > 0.05) addBox(380, 40, 1540, 235);
  }

  // Hero pins
  {
    const hLon = keyed([[0, 105.868], [8, 105.862], [19, 105.852], [30.1, 105.852], [40, 105.840]], u);
    const hLat = keyed([[0, 20.790],  [8, 20.825],  [19, 20.892],  [30.1, 20.905],  [40, 21.025]], u);
    pinHue.loc.textContent = u < 10 ? '围河洄' : (u < 30.1 ? '督战玉洄' : '破阵入城');
    const [hx0, hy0] = proj(P(hLon, hLat, 0.010));

    const sLon = keyed([[0, 105.840], [42.4, 105.844], [46.5, 105.875], [52.0, 105.96]], u);
    const sLat = keyed([[0, 21.035],  [42.4, 21.035],  [46.5, 21.042],  [52.0, 21.10]], u);
    pinSun.loc.textContent = u < 42.5 ? '升龙饮酒' : '弃甲北逃';
    const [sx0, sy0] = proj(P(sLon, sLat, 0.010));

    let hx = clamp(hx0 - 44, 110, 1810), hy = clamp(hy0 - 4, 285, 895);
    let sx = clamp(sx0 + 48, 110, 1810), sy = clamp(sy0 - 4, 285, 895);
    const hueOp = 1 - sst(51.4, 52.4, u);
    const sunOp = sst(38.5, 40.5, u) * (1 - sst(51.4, 52.4, u));

    if (sunOp > 0.05 && Math.abs(sx - hx) < 120 && Math.abs(sy - hy) < 125) {
      const mid = (hx + sx) * 0.5;
      hx = mid - 65; sx = mid + 65;
    }
    pinHue.el.style.left = hx + 'px'; pinHue.el.style.top = hy + 'px'; pinHue.el.style.opacity = String(hueOp);
    if (hueOp > 0.05) addBox(hx - 54, hy - 126, hx + 54, hy + 10);

    pinSun.el.style.left = sx + 'px'; pinSun.el.style.top = sy + 'px'; pinSun.el.style.opacity = String(sunOp);
    if (sunOp > 0.05) addBox(sx - 54, sy - 126, sx + 54, sy + 10);
  }

  // Callout badges
  for (const b of BADGES) {
    const op = sst(b.u0, b.u0 + 0.45, u) * (1 - sst(b.u1 - 0.45, b.u1, u));
    if (op <= 0.01) { b.el.style.opacity = '0'; continue; }
    let [bx, by] = proj(b.v);
    const hw = Math.max(195, b.txt.length * 14);
    bx = clamp(bx, hw + 30, 1920 - hw - 30);
    by = clamp(by - 150, 260, 875);
    for (const dy of [0, -70, 180, -130, 235]) {
      const cy = clamp(by + dy, 255, 880);
      if (!overlaps(bx - hw, cy - 26, bx + hw, cy + 26)) { by = cy; break; }
    }
    b.el.style.left = bx + 'px'; b.el.style.top = by + 'px'; b.el.style.opacity = String(op);
    addBox(bx - hw, by - 26, bx + hw, by + 26);
  }

  // Place labels
  for (const pl of PLACES) {
    const [lx, ly, lz] = proj(pl.p);
    if (lz >= 1 || lx < 80 || lx > 1840 || ly < 245 || ly > 905) { pl.el.style.opacity = '0'; continue; }
    const hw = pl.txt.length * 13 + 16;
    if (overlaps(lx - hw, ly - 38, lx + hw, ly + 4)) { pl.el.style.opacity = '0'; continue; }
    pl.el.style.left = lx + 'px'; pl.el.style.top = ly + 'px'; pl.el.style.opacity = '0.94';
    addBox(lx - hw, ly - 38, lx + hw, ly + 4);
  }

  grade.uniforms.uTime.value = u;
  composer.render();

  let fl = 0;
  if (u > 30.1 && u < 30.7) fl = Math.exp(-(u - 30.1) * 7.5) * 0.65;
  if (u > 46.4 && u < 46.9) fl = Math.exp(-(u - 46.4) * 8.0) * 0.45;
  flashEl.style.opacity = String(fl);
  blackEl.style.opacity = String((1 - sst(0.0, 0.65, u)) * 0.85 + sst(52.1, 52.8, u) * 0.85);
  return true;
};

window.READY = true;
