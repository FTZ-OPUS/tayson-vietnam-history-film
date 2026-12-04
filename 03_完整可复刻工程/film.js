import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const W = 1920, H = 1080;
const LON0 = 100.0, LON1 = 118.5, LAT0 = 8.0, LAT1 = 25.5;
const HW = 1850, HH = 1750, HS = 1.05;
const CLON = 108.5, CLAT = 17.0;
const wx = lon => lon - CLON, wz = lat => CLAT - lat;

// Active 3D Map Windows across the 514.1s timeline:
const MAP_WINDOWS = [
  [37.4,  65.5],   // M1: 1771 Tay Son Uprising & Overseas Chinese vanguards
  [84.5,  143.2],  // M2: Cam Sa -> Tap Dinh/Ly Tai fates -> Nguyen Hue sweeps Gia Dinh & Thang Long
  [170.4, 222.2],  // M3: Le Chieu Thong -> Sun Shiyi Qing invasion -> Quang Trung coronation & march
  [285.6, 329.8],  // M4: King of Annam peak -> 1792 death -> Nguyen Anh rises -> Pirate card
  [350.4, 381.6],  // M5: South China Sea Pirate raids -> 1801 Fall of Phu Xuan -> Jiangping plea
  [392.8, 415.8],  // M6: Feb 1802 Battle of Nhat Le & Tran Ninh
  [444.5, 469.2],  // M7: Chen Tianbao surrenders -> Sep 1802 Gia Long assaults Jiangping stronghold
];

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function keyedPt(keys, t) {
  if (t <= keys[0][0]) return [keys[0][1], keys[0][2], keys[0][3] || ''];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (t <= b[0]) {
      const u = sst(a[0], b[0], t);
      return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, u < 0.55 ? (a[3] || '') : (b[3] || a[3] || '')];
    }
  }
  const last = keys[keys.length - 1];
  return [last[1], last[2], last[3] || ''];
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
    out.push((2 * u3 - 3 * u2 + 1) * k1[j] + (u3 - 2 * u2 + u) * m1 * 0.82 + (-2 * u3 + 3 * u2) * k2[j] + (u3 - u2) * m2 * 0.82);
  }
  return out;
}

const loadImg = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(i); i.src = src; });
const pinNames = ['nguyen_hue', 'tap_dinh', 'ly_tai', 'chen_tianbao', 'zheng_qi', 'bui_thi_xuan', 'bui_thi_nhan', 'nguyen_anh', 'sun_shiyi'];
const [imgC, imgH, imgL, r0, r1, r2, r3] = await Promise.all([
  loadImg('assets/color.jpg'),
  loadImg('assets/height.png'),
  loadImg('assets/land.png'),
  loadImg('assets/reg0.png'),
  loadImg('assets/reg1.png'),
  loadImg('assets/reg2.png'),
  loadImg('assets/reg3.png'),
  ...pinNames.map(n => loadImg(`img/${n}_pin.jpg`))
]);
const REG = await (await fetch('assets/regions.json')).json();

const cv = document.createElement('canvas'); cv.width = HW; cv.height = HH;
const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(imgH, 0, 0);
const hdat = cx.getImageData(0, 0, HW, HH).data;
function heightAt(lon, lat) {
  const x = clamp(Math.round((lon - LON0) / (LON1 - LON0) * (HW - 1)), 0, HW - 1);
  const y = clamp(Math.round((LAT1 - lat) / (LAT1 - LAT0) * (HH - 1)), 0, HH - 1);
  let m = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const k = (clamp(y + dy, 0, HH - 1) * HW + clamp(x + dx, 0, HW - 1)) * 4;
      m = Math.max(m, (hdat[k] * 256 + hdat[k + 1]) / 65535);
    }
  }
  return m * HS;
}
const P = (lon, lat, lift = 0.04) => new THREE.Vector3(wx(lon), heightAt(lon, lat) + lift, wz(lat));

const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false); renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.96;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x04060a);
const camera = new THREE.PerspectiveCamera(30, W / H, 0.05, 420);

const tex = (img, srgb, nearest) => {
  const t = new THREE.Texture(img);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (nearest) { t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  else { t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter; }
  t.needsUpdate = true; return t;
};

const CITY = {
  tayson:     [108.86, 13.95],
  quynhon:    [109.22, 13.78],
  camsa:      [108.18, 15.98],
  phuxuan:    [107.59, 16.46],
  nhatle:     [106.62, 17.48],
  nghean:     [105.68, 18.67],
  thanglong:  [105.85, 21.03],
  giadinh:    [106.70, 10.78],
  rachgam:    [106.28, 10.35],
  zhennanguan:[106.71, 21.98],
  jiangping:  [108.16, 21.55],
  lianzhou:   [109.20, 21.66],
  xinan:      [113.95, 22.55],
  guangzhou:  [113.26, 23.13],
  chaozhou:   [116.62, 23.66],
  bangkok:    [101.50, 13.50],
};

// Faction Tints (STRICT HIGH-CONTRAST SEPARATION: 新阮西山=纯正朱砂红 vs 旧阮嘉隆=帝国明黄!)
const C = {
  tayson:   [2.38, 0.14, 0.09], // 新阮·西山朝 (1771-1788) 炽烈战旗朱砂红
  quang:    [2.52, 0.18, 0.11], // 新阮·光中朝 (1788-1802) 帝国赤焰绯红（绝不偏黄！）
  trinh:    [0.48, 0.72, 1.45], // 北方郑主 / 后黎朝 铁灰靛蓝
  nguyen:   [2.16, 1.78, 0.14], // 旧阮·阮福映 皇家明黄
  qing:     [0.24, 0.86, 2.05], // 大清远征军 冰钴蓝
  siam:     [1.45, 0.36, 1.98], // 暹罗干涉军 幽紫
  pirate:   [1.78, 0.28, 2.22], // 华南海盗同盟 魅影紫红
  gialong:  [2.28, 1.88, 0.18], // 1802 旧阮嘉隆一统 鎏金明黄
  neutral:  [-1, -1, -1]
};

// Territory Ink/Tide Events: [regionId, colorName, originLonLat, t0, t1]
const EV = [
  // Initial 1771 split: Trinh in North (R3, R4, R5) & Nguyen Lords in South (R1, R2)
  [3,  'trinh',   CITY.thanglong,   -20,   -19],
  [4,  'trinh',   CITY.thanglong,   -20,   -19],
  [5,  'trinh',   CITY.thanglong,   -20,   -19],
  [1,  'nguyen',  CITY.phuxuan,     -20,   -19],
  [2,  'nguyen',  CITY.giadinh,     -20,   -19],

  // Act A: 1771 Tay Son Red Banner Uprising in Quy Nhon (R0)
  [0,  'tayson',  CITY.tayson,      47.0,  55.0],
  // 1775 Trinh Lord Hoang Ngu Phuc marches south to Phu Xuan & Cam Sa (R1)
  [1,  'trinh',   CITY.thanglong,   84.8,  91.5],
  // 1777-1785 Young Nguyen Hue conquers Gia Dinh (R2) & crushes Siamese army (R9)
  [9,  'siam',    CITY.bangkok,    114.6, 118.2],
  [9,  'neutral', CITY.rachgam,    119.5, 123.5],
  [2,  'tayson',  CITY.quynhon,    115.2, 123.5],

  // Act B: 1786 Nguyen Hue sweeps north -> conquers Phu Xuan (R1) -> Thanh-Nghe (R3) -> Thang Long (R4, R5)!
  [1,  'tayson',  CITY.quynhon,    125.4, 130.5],
  [3,  'tayson',  CITY.phuxuan,    129.0, 133.2],
  [4,  'tayson',  CITY.thanglong,  131.5, 136.5],
  [5,  'tayson',  CITY.thanglong,  133.5, 138.5],

  // Act C: 1788 Winter Qing Viceroy Sun Shiyi marches from Guangxi (R6) into Northern Vietnam (R5, R4)
  [6,  'qing',    CITY.guangzhou,  176.0, 181.5],
  [5,  'qing',    CITY.zhennanguan,181.5, 186.8],
  [4,  'qing',    CITY.thanglong,  185.5, 191.5],
  // Dec 1788 Nguyen Hue crowned Emperor Quang Trung at Phu Xuan -> golden imperial surge!
  [1,  'quang',   CITY.phuxuan,    201.8, 208.5],
  [3,  'quang',   CITY.nghean,     208.5, 218.5],
  // Post-Tet Offensive 1789: Quang Trung's Unified Peak (R10)!
  [4,  'neutral', CITY.thanglong,  285.0, 285.8],
  [5,  'neutral', CITY.thanglong,  285.0, 285.8],
  [10, 'quang',   CITY.thanglong,  285.8, 294.5],

  // Act D: Nguyen Anh rebuilds in Gia Dinh (R2) + South China Sea Pirate Coalition (R7 Jiangping, R8 SCS)!
  [2,  'nguyen',  CITY.giadinh,    312.0, 320.5],
  [7,  'pirate',  CITY.jiangping,  323.5, 329.6],
  [8,  'pirate',  CITY.jiangping,  350.5, 358.0],

  // Act E: 1801 Nguyen Anh captures Quy Nhon (R0) & Phu Xuan (R1)!
  [0,  'nguyen',  CITY.giadinh,    361.5, 366.5],
  [1,  'nguyen',  CITY.phuxuan,    365.0, 371.5],
  // Feb 1802 Battle of Nhat Le & Tran Ninh -> Nguyen Anh pushes into North!
  [3,  'nguyen',  CITY.nhatle,     406.5, 415.2],

  // Act F: Summer-Autumn 1802 Gia Long unifies Vietnam (R11) & destroys Jiangping Pirate Base (R7, R8)!
  [8,  'neutral', CITY.guangzhou,  444.8, 452.0],
  [11, 'gialong', CITY.thanglong,  444.8, 454.5],
  [7,  'neutral', CITY.jiangping,  461.5, 468.8],
];

const MAXE = EV.length;
EV.forEach(e => {
  let m = 0;
  for (const p of REG[e[0]]) m = Math.max(m, Math.hypot(p[0] - e[2][0], p[1] - e[2][1]));
  e.maxD = m + 2.4;
});

const NOISE = `
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*vnoise(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return s;}
`;

const terrainMat = new THREE.ShaderMaterial({
  uniforms: {
    tColor: { value: tex(imgC, true, false) },
    tHeight: { value: tex(imgH, false, true) },
    tLand: { value: tex(imgL, false, false) },
    tR0: { value: tex(r0, false, false) },
    tR1: { value: tex(r1, false, false) },
    tR2: { value: tex(r2, false, false) },
    tR3: { value: tex(r3, false, false) },
    uTime: { value: 0 },
    eA: { value: Array.from({ length: MAXE }, () => new THREE.Vector4()) },
    eB: { value: Array.from({ length: MAXE }, () => new THREE.Vector4()) },
    uWarm: { value: 0 },
    uDesat: { value: 0 }
  },
  vertexShader: `
    uniform sampler2D tHeight; varying vec2 vUv; varying vec3 vW;
    void main(){
      vUv = uv;
      ivec2 ip = ivec2(round(uv.x * ${HW - 1}.), round((1. - uv.y) * ${HH - 1}.));
      vec4 h = texelFetch(tHeight, ip, 0);
      float hh = (h.r * 255. * 256. + h.g * 255.) / 65535.;
      vec3 p = position; p.z = hh * ${HS.toFixed(3)};
      vec4 w = modelMatrix * vec4(p, 1.); vW = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: `
    uniform sampler2D tColor, tLand, tR0, tR1, tR2, tR3;
    uniform float uTime, uWarm, uDesat;
    uniform vec4 eA[${MAXE}]; uniform vec4 eB[${MAXE}];
    varying vec2 vUv; varying vec3 vW;
    ${NOISE}
    void main(){
      vec3 base = texture2D(tColor, vUv).rgb * 0.80;
      float land = smoothstep(0.35, 0.65, texture2D(tLand, vUv).r);
      vec2 p = vec2(${LON0.toFixed(1)} + vUv.x * ${(LON1 - LON0).toFixed(1)}, ${LAT0.toFixed(1)} + vUv.y * ${(LAT1 - LAT0).toFixed(1)});
      float t = uTime;
      vec2 wp = p * 0.65 + vec2(fbm(p * 0.8 + t * 0.045), fbm(p * 0.8 - t * 0.038 + 5.0)) * 1.15;
      float n1 = fbm(wp), n2 = fbm(p * 2.5 + vec2(t * 0.07, 0.0)), n3 = fbm(p * 6.5 + 3.0), n4 = fbm(p * 26.0 + 7.0);

      vec3 a = texture2D(tR0, vUv).rgb, b = texture2D(tR1, vUv).rgb, c3 = texture2D(tR2, vUv).rgb, d = texture2D(tR3, vUv).rgb;
      float reg[12];
      reg[0]=a.r; reg[1]=a.g; reg[2]=a.b;
      reg[3]=b.r; reg[4]=b.g; reg[5]=b.b;
      reg[6]=c3.r; reg[7]=c3.g; reg[8]=c3.b;
      reg[9]=d.r; reg[10]=d.g; reg[11]=d.b;

      vec3 terr = vec3(1.0); float own = 0.0; vec3 glow = vec3(0.0);
      float seaPirate = 0.0; vec3 seaGlow = vec3(0.0);

      for(int i = 0; i < ${MAXE}; i++){
        vec4 A = eA[i], B = eB[i];
        if(A.w <= 0.0) continue;
        int rid = int(B.w);
        float r = reg[rid];
        if(r < 0.01) continue;
        float dist = length(p - A.xy) + (n1 - 0.5) * 1.4 + (n2 - 0.5) * 0.45;
        float R = A.w * A.z;
        float cov = (A.w >= 1.0 ? 1.0 : smoothstep(-0.18, 0.18, R - dist)) * smoothstep(0.22, 0.60, r);
        bool neu = B.x < 0.0;

        if(rid == 7 || rid == 8){
          float scov = (A.w >= 1.0 ? 1.0 : smoothstep(-0.35, 0.35, R - dist)) * smoothstep(0.08, 0.78, r + (n1 - 0.5) * 0.28);
          seaPirate = mix(seaPirate, neu ? 0.0 : 1.0, scov);
          if(A.w < 1.0){
            seaGlow += vec3(1.8, 0.35, 2.2) * 0.9 * exp(-pow((R - dist) / 0.24, 2.0)) * smoothstep(0.10, 0.70, r);
          }
          if(rid == 8) continue;
        }
        terr = mix(terr, neu ? terr : B.rgb, cov);
        own  = mix(own,  neu ? 0.0  : 1.0,   cov);
        if(A.w < 1.0){
          vec3 gc = neu ? vec3(0.95, 0.88, 0.78) : B.rgb;
          glow += normalize(gc + 0.001) * 1.75 * exp(-pow((R - dist) / 0.18, 2.0)) * smoothstep(0.24, 0.62, r) * (0.5 + 0.6 * n2);
        }
      }

      float lum = dot(base, vec3(0.3, 0.59, 0.11));
      vec3 neutralC = mix(vec3(lum), base, 0.62) * 0.58;
      float tx = 0.83 + 0.34 * (n3 - 0.5) + 0.24 * (n2 - 0.5) + 0.28 * (n4 - 0.5);
      vec3 ownC = mix(base * 0.54, lum * terr * tx + 0.03 * terr * 0.5, 0.84);
      vec3 c = mix(base, mix(neutralC, ownC, own), land);
      c += glow * land;

      if(land < 0.999){
        vec3 V = normalize(cameraPosition - vW);
        vec2 q = p * 1.45; float e = 0.08; vec2 tt = vec2(t * 0.24, t * 0.10);
        float h0 = fbm(q + tt), hx = fbm(q + vec2(e, 0.0) + tt), hy = fbm(q + vec2(0.0, e) + tt);
        vec3 N = normalize(vec3(-(hx - h0) / e * 0.18, 1.0, -(hy - h0) / e * 0.18));
        vec3 S = normalize(vec3(-0.48, 0.56, -0.74));
        float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
        float spec = pow(max(dot(reflect(-S, N), V), 0.0), 58.0);
        vec3 sea = base * 0.92 + vec3(0.09, 0.22, 0.36) * fres * 0.56 + vec3(1.2, 1.05, 0.85) * spec * 0.34 + vec3(0.02, 0.05, 0.09) * (h0 - 0.5);
        // Maritime Pirate Dominion tint over Gulf of Tonkin & Guangdong waters (Vibrant Violet-Magenta!)
        sea = mix(sea, sea * vec3(1.52, 0.58, 1.72) + vec3(0.16, 0.03, 0.20) * (0.6 + 0.4 * n2), seaPirate * 0.68);
        sea += seaGlow * 0.55;
        c = mix(sea, c, land);
      }

      c *= mix(vec3(1.0), vec3(1.18, 0.88, 0.62), uWarm);
      float l2 = dot(c, vec3(0.3, 0.59, 0.11));
      c = mix(c, vec3(l2) * vec3(0.86, 0.91, 1.05), uDesat);
      float bx = min(vUv.x, 1.0 - vUv.x) * 28.0, by = min(vUv.y, 1.0 - vUv.y) * 28.0;
      c *= smoothstep(0.0, 1.8, min(bx, by));
      gl_FragColor = vec4(c, 1.0);
    }`
});

const terrain = new THREE.Mesh(new THREE.PlaneGeometry(LON1 - LON0, LAT1 - LAT0, Math.floor(HW / 2) - 1, Math.floor(HH / 2) - 1), terrainMat);
terrain.rotation.x = -Math.PI / 2;
terrain.position.x = (LON0 + LON1) / 2 - CLON;
terrain.position.z = CLAT - (LAT0 + LAT1) / 2;
scene.add(terrain);

function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.16, 'rgba(255,255,255,0.82)');
  r.addColorStop(0.42, 'rgba(255,255,255,0.22)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const GT = glowTex();
function sprite(color, scale) {
  const m = new THREE.SpriteMaterial({ map: GT, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, depthTest: false });
  const s = new THREE.Sprite(m); s.scale.set(scale, scale, 1); scene.add(s); return s;
}

// Campaign March & Fleet Arrows
const arrowMatProto = {
  vertexShader: `attribute float au; attribute float av; varying float vu; varying float vv; void main(){vu=au;vv=av;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform float prog,alpha,uTime; uniform vec3 col; varying float vu; varying float vv;
    void main(){ if(vu>prog) discard; float edge=1.-abs(vv); float core=smoothstep(0.,0.6,edge);
      float flow=0.55+0.45*smoothstep(.3,1.,fract(vu*18.-uTime*1.6));
      float head=smoothstep(prog-0.25,prog,vu); float tail=smoothstep(0.,0.08,vu);
      gl_FragColor=vec4(col*(0.9+2.2*head)*flow*(0.5+core), alpha*core*tail*(0.45+0.55*head)); }`
};
class Arrow {
  constructor(pts, color, t0, t1, width = 0.14, hold = 3.0) {
    this.t0 = t0; this.t1 = t1; this.hold = hold; this.color = new THREE.Color(color);
    this.curve = new THREE.CatmullRomCurve3(pts.map(p => P(p[0], p[1], 0.055)), false, 'centripetal');
    const N = 180, pos = [], au = [], av = [], idx = [];
    const sp = this.curve.getSpacedPoints(N);
    for (let i = 0; i <= N; i++) {
      const a = sp[i], tg = this.curve.getTangentAt(i / N);
      const nrm = new THREE.Vector3(-tg.z, 0, tg.x).normalize();
      const taper = width * (0.35 + 0.65 * Math.min(1, i / N * 3));
      for (const s of [-1, 1]) {
        const q = a.clone().addScaledVector(nrm, s * taper);
        q.y = Math.max(q.y, heightAt(q.x + CLON, CLAT - q.z) + 0.045);
        pos.push(q.x, q.y, q.z); au.push(i / N); av.push(s);
      }
      if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('au', new THREE.Float32BufferAttribute(au, 1));
    g.setAttribute('av', new THREE.Float32BufferAttribute(av, 1));
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({ ...arrowMatProto, uniforms: { prog: { value: 0 }, alpha: { value: 0 }, uTime: { value: 0 }, col: { value: this.color } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, this.mat); scene.add(this.mesh);
    const hs = new THREE.Shape(); hs.moveTo(0, width * 2.1); hs.lineTo(-width * 1.35, -width * 0.45); hs.lineTo(0, 0); hs.lineTo(width * 1.35, -width * 0.45); hs.lineTo(0, width * 2.1);
    const hg = new THREE.ShapeGeometry(hs); hg.rotateX(-Math.PI / 2);
    this.head = new THREE.Mesh(hg, new THREE.MeshBasicMaterial({ color: this.color.clone().multiplyScalar(1.75), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    scene.add(this.head);
    this.headGlow = sprite(this.color.clone().multiplyScalar(1.35), width * 5.0);
    this.NP = 120;
    const pg = new THREE.BufferGeometry(); this.pp = new Float32Array(this.NP * 3); this.pa = new Float32Array(this.NP);
    pg.setAttribute('position', new THREE.BufferAttribute(this.pp, 3)); pg.setAttribute('pa', new THREE.BufferAttribute(this.pa, 1));
    this.pmat = new THREE.ShaderMaterial({
      uniforms: { col: { value: this.color }, sz: { value: width * 52 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float pa; varying float va; uniform float sz; void main(){ va=pa; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=sz*(0.4+pa)*(15./-mv.z); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform vec3 col; varying float va; void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(col*(1.5+2.*va), smoothstep(.5,0.,d)*va); }`
    });
    this.pts = new THREE.Points(pg, this.pmat); this.pts.frustumCulled = false; scene.add(this.pts);
    this.width = width;
  }
  update(t) {
    const prog = clamp((t - this.t0) / (this.t1 - this.t0), 0, 1);
    const pe = 1 - Math.pow(1 - prog, 2.2);
    const fade = sst(this.t0 - 0.25, this.t0 + 0.25, t) * (1 - sst(this.t1 + this.hold, this.t1 + this.hold + 1.5, t));
    this.mat.uniforms.prog.value = pe; this.mat.uniforms.alpha.value = fade; this.mat.uniforms.uTime.value = t;
    const vis = fade > 0.002;
    this.mesh.visible = this.head.visible = this.pts.visible = this.headGlow.visible = vis;
    if (!vis) return;
    const u = clamp(pe, 0.002, 0.998);
    const hp = this.curve.getPointAt(u), tg = this.curve.getTangentAt(u);
    this.head.position.copy(hp); this.head.position.y += 0.015;
    this.head.rotation.set(0, Math.atan2(-tg.x, -tg.z) + Math.PI, 0);
    this.head.material.opacity = fade;
    this.headGlow.position.copy(hp); this.headGlow.material.opacity = fade * (0.78 + 0.22 * Math.sin(t * 18));
    for (let i = 0; i < this.NP; i++) {
      const r1 = Math.sin(i * 12.9898) * 43758.5453 % 1, r2 = Math.sin(i * 78.233) * 12345.678 % 1, r3 = Math.sin(i * 39.42) * 9876.54 % 1;
      const age = ((i / this.NP) + t * 0.85 + Math.abs(r1)) % 1;
      const uu = clamp(u - age * 0.22, 0, 1);
      const q = this.curve.getPointAt(uu);
      const spread = this.width * (0.4 + age * 2.6);
      this.pp[i * 3] = q.x + r2 * spread; this.pp[i * 3 + 1] = q.y + 0.02 + age * 0.20 * Math.abs(r3); this.pp[i * 3 + 2] = q.z + r3 * spread;
      this.pa[i] = (1 - age) * fade * (prog < 1 ? 1 : 1 - sst(this.t1, this.t1 + this.hold, t));
    }
    this.pts.geometry.attributes.position.needsUpdate = true; this.pts.geometry.attributes.pa.needsUpdate = true;
  }
}

const GOLD = 0xffbc38, RED = 0xf22818, BLUE = 0x5ca8ff, AMBER = 0xff7e26, PURPLE = 0xd44aff, YELLOW = 0xffe026;
const arrows = [
  // M1 (37.4..65.5): Tay Son Uprising + Overseas Chinese Vanguards arriving from Chaozhou/Guangdong
  new Arrow([[108.86,13.95],[109.22,13.78]], RED, 47.2, 53.5, 0.12, 10.0),
  new Arrow([[116.62,23.66],[114.2,20.5],[111.0,16.8],[109.22,13.78]], AMBER, 56.6, 63.8, 0.13, 3.0),
  new Arrow([[113.26,23.13],[111.8,19.8],[109.8,16.0],[109.22,13.78]], AMBER, 57.4, 64.2, 0.11, 3.0),

  // M2 (84.5..143.2): Cam Sa battle -> Tap Dinh flees to Guangzhou -> Ly Tai defects to Gia Dinh -> Nguyen Hue sweeps South & North!
  new Arrow([[105.85,21.03],[106.5,18.2],[107.59,16.46],[108.18,15.98]], BLUE, 84.8, 91.5, 0.14, 5.0),
  new Arrow([[108.18,15.98],[110.8,18.2],[113.6,21.5],[113.26,23.13]], AMBER, 95.8, 103.5, 0.12, 3.0),
  new Arrow([[109.22,13.78],[109.5,11.6],[106.70,10.78]], YELLOW, 105.0, 111.8, 0.12, 3.0),
  new Arrow([[101.8,13.2],[104.5,11.4],[106.28,10.35]], PURPLE, 114.8, 119.2, 0.13, 2.5),
  new Arrow([[109.22,13.78],[108.2,11.5],[106.70,10.78],[106.28,10.35]], RED, 115.2, 122.2, 0.15, 4.0),
  new Arrow([[109.22,13.78],[108.3,15.5],[107.59,16.46],[106.6,17.8],[105.68,18.67],[105.85,21.03]], RED, 125.5, 135.2, 0.17, 7.5),

  // M3 (170.4..222.2): Le Chieu Thong flees -> Sun Shiyi Qing invasion -> Quang Trung marches north in hammock relays!
  new Arrow([[105.85,21.03],[106.3,21.5],[106.71,21.98]], BLUE, 172.5, 179.0, 0.10, 4.0),
  new Arrow([[108.5,22.8],[106.71,21.98],[106.2,21.4],[105.85,21.03]], BLUE, 181.3, 189.8, 0.16, 12.0),
  new Arrow([[110.2,21.6],[108.1,21.1],[106.8,20.8]], BLUE, 182.8, 190.2, 0.11, 10.0),
  new Arrow([[107.59,16.46],[106.62,17.48],[105.68,18.67],[105.78,20.15]], RED, 204.5, 220.8, 0.18, 3.0),

  // M4 (285.6..329.8): Embassy north -> Nguyen Anh builds fleet -> Chen Tianbao recruits pirates into Jiangping
  new Arrow([[105.85,21.03],[106.71,21.98],[108.8,23.5]], RED, 286.5, 293.5, 0.11, 4.0),
  new Arrow([[113.95,22.55],[111.2,21.2],[108.16,21.55]], PURPLE, 322.5, 329.0, 0.14, 2.0),

  // M5 (350.4..381.6): Pirate seasonal raids on Guangdong + 1801 Nguyen Anh captures Phu Xuan + Chen Tianbao goes to Jiangping
  new Arrow([[108.16,21.55],[109.8,21.4],[112.2,21.8],[113.95,22.55],[116.62,23.66]], PURPLE, 350.6, 357.5, 0.14, 4.0),
  new Arrow([[113.95,22.55],[110.8,20.9],[108.16,21.55]], PURPLE, 355.0, 360.5, 0.11, 2.5),
  new Arrow([[106.70,10.78],[109.5,12.5],[109.22,13.78],[108.2,15.8],[107.59,16.46]], YELLOW, 361.8, 370.2, 0.16, 8.0),
  new Arrow([[107.59,16.46],[106.5,18.2],[105.85,21.03]], RED, 368.5, 372.5, 0.10, 5.0),
  new Arrow([[105.85,21.03],[107.0,20.9],[108.16,21.55]], PURPLE, 373.0, 380.2, 0.12, 2.0),

  // M6 (392.8..415.8): Feb 1802 Zheng Qi's 200 Pirate Warships sail south to Nhat Le + Bui Thi Xuan at Tran Ninh!
  new Arrow([[108.16,21.55],[107.6,19.8],[106.85,17.85],[106.62,17.48]], PURPLE, 393.0, 399.8, 0.15, 6.0),
  new Arrow([[107.59,16.46],[107.0,17.1],[106.62,17.48]], YELLOW, 394.5, 400.5, 0.15, 12.0),
  new Arrow([[106.62,17.48],[107.3,19.2],[108.16,21.55]], RED, 402.5, 409.5, 0.11, 5.0),

  // M7 (444.5..469.2): Chen Tianbao surrenders to Qing at Guangzhou + Gia Long assaults Jiangping Base!
  new Arrow([[106.8,20.9],[109.8,21.3],[113.26,23.13]], BLUE, 445.5, 453.5, 0.11, 5.0),
  new Arrow([[105.85,21.03],[107.1,21.2],[108.16,21.55]], YELLOW, 459.2, 466.2, 0.16, 4.0),
  new Arrow([[107.2,19.8],[108.2,20.8],[108.16,21.55]], YELLOW, 459.8, 466.5, 0.14, 4.0),
];

// Shockwave rings
const ringMat = new THREE.ShaderMaterial({
  uniforms: { a: { value: 0 }, col: { value: new THREE.Color(3.0, 1.9, 0.65) } },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: `varying vec2 vU; void main(){vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform float a; uniform vec3 col; varying vec2 vU; void main(){float r=length(vU-.5)*2.; float ring=exp(-pow((r-0.9)/0.055,2.))+0.25*exp(-pow((r-0.74)/0.12,2.)); gl_FragColor=vec4(col*ring, ring*a);}`
});
const shock1 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ringMat); shock1.rotation.x = -Math.PI / 2; scene.add(shock1);

const SHOCK_EVENTS = [
  [47.4,  CITY.tayson,    3.6, new THREE.Color(3.2, 1.1, 0.3)], // 1771 Tay Son uprising!
  [90.8,  CITY.camsa,     3.4, new THREE.Color(1.4, 2.0, 3.2)], // 1775 Cam Sa defeat
  [120.2, CITY.rachgam,   4.2, new THREE.Color(3.2, 2.0, 0.5)], // Rach Gam - Xoai Mut annihilation of Siamese!
  [134.5, CITY.thanglong, 4.5, new THREE.Color(3.2, 2.1, 0.6)], // 1786 Thang Long unified!
  [202.2, CITY.phuxuan,   4.2, new THREE.Color(3.4, 2.2, 0.6)], // Nguyen Hue crowned Emperor Quang Trung!
  [369.5, CITY.phuxuan,   4.0, new THREE.Color(3.0, 1.8, 0.4)], // 1801 Fall of Phu Xuan!
  [400.2, CITY.nhatle,    3.8, new THREE.Color(3.2, 1.2, 0.3)], // Feb 1802 Nhat Le & Tran Ninh clash!
  [465.8, CITY.jiangping, 4.6, new THREE.Color(3.5, 1.1, 0.25)],// Sep 1802 Destruction of Jiangping Base!
];

// Ambient golden dust motes
const ND = 380;
const dg = new THREE.BufferGeometry(); const dpos = new Float32Array(ND * 3);
let dSeed = 9001;
for (let i = 0; i < ND; i++) {
  const rnd = () => { dSeed = (dSeed * 16807) % 2147483647; return dSeed / 2147483647; };
  dpos[i * 3] = (rnd() - 0.5) * 24; dpos[i * 3 + 1] = rnd() * 5 + 0.3; dpos[i * 3 + 2] = (rnd() - 0.5) * 22;
}
dg.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
const dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: new THREE.Color(1.0, 0.86, 0.62), size: 0.038, transparent: true, opacity: 0.30, blending: THREE.AdditiveBlending, depthWrite: false }));
scene.add(dust);

// Postprocessing stack
const composer = new EffectComposer(renderer); composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
const bokeh = new BokehPass(scene, camera, { focus: 12, aperture: 0.0020, maxblur: 0.0058 }); composer.addPass(bokeh);
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.50, 0.5, 0.90); composer.addPass(bloom);
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVig: { value: 1 } },
  vertexShader: `varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uVig; varying vec2 vUv;
    float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
    void main(){
      vec2 c = vUv - 0.5; float r = length(c * vec2(1.0, 0.62));
      vec2 off = c * 0.0020 * r * 2.0;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      col *= mix(1.0, smoothstep(0.96, 0.18, r), 0.80 * uVig);
      col = mix(col, col * vec3(1.05, 1.0, 0.93), 0.42);
      float g = h(vUv * vec2(1920., 1080.) + fract(uTime * 7.31) * 100.) - 0.5;
      col += g * 0.045 * (0.4 + 0.6 * (1.0 - dot(col, vec3(0.33))));
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`
});
composer.addPass(grade);
composer.addPass(new OutputPass());

// ---------- DOM Overlays ----------
const labDiv = document.getElementById('labels');
const pinsDiv = document.getElementById('pins');
const badgesDiv = document.getElementById('badges');
const capsDiv = document.getElementById('caps');
const legDiv = document.getElementById('legend');

function updateLegend(t) {
  let items;
  if (t < 145) {
    items = [['#eb2a1c', '新阮 · 西山起义军'], ['#4b78c8', '北方郑主'], ['#f2cc29', '旧阮 · 南方政权']];
  } else if (t < 305) {
    items = [['#eb2a1c', '新阮 · 光中帝西山朝'], ['#2e8fff', '大清远征军'], ['#f2cc29', '旧阮（嘉定）']];
  } else {
    items = [['#eb2a1c', '新阮 · 西山朝（守势）'], ['#f2cc29', '旧阮 · 阮福映 / 嘉隆'], ['#c942f5', '华南海盗 · 江坪']];
  }
  legDiv.innerHTML = items.map(([c, n]) => `<div class="lg-item"><span class="lg-dot" style="background:${c}"></span>${n}</div>`).join('');
}

const CITIES = [
  { n: '西山 / 归仁', lon: 109.10, lat: 13.82, wins: [[37.4, 65.5], [84.5, 134], [360, 372]] },
  { n: '顺化 · 富春', lon: 107.59, lat: 16.46, wins: [[37.4, 52], [84.5, 96], [124, 143.2], [200, 222.2], [296, 315], [360, 373], [392.8, 415.8]] },
  { n: '升龙（河内）', lon: 105.85, lat: 21.03, wins: [[37.4, 48], [126, 143.2], [170.4, 222.2], [285.6, 316], [368, 381.6], [444.5, 469.2]] },
  { n: '嘉定（西贡）', lon: 106.70, lat: 10.78, wins: [[37.4, 48], [104, 125.5], [310, 324], [360, 368]] },
  { n: '岘港 · 锦沙', lon: 108.18, lat: 15.98, wins: [[84.5, 102]] },
  { n: '沥涔 · 湄公河', lon: 106.28, lat: 10.35, wins: [[114, 125]] },
  { n: '义安（乂安）', lon: 105.68, lat: 18.67, wins: [[208, 222.2]] },
  { n: '镇南关',     lon: 106.71, lat: 21.98, wins: [[171, 200], [285.6, 297]] },
  { n: '江坪海盗基地', lon: 108.16, lat: 21.55, wins: [[320, 329.8], [350.4, 381.6], [392.8, 405], [444.5, 469.2]] },
  { n: '廉州（合浦）', lon: 109.20, lat: 21.66, wins: [[320, 329.8], [350.4, 362], [444.5, 462]] },
  { n: '新安 / 珠江口', lon: 113.95, lat: 22.55, wins: [[321, 329.8], [350.4, 362]] },
  { n: '广州',       lon: 113.26, lat: 23.13, wins: [[56, 65.5], [96, 105], [350.4, 362], [444.5, 459]] },
  { n: '潮州',       lon: 116.62, lat: 23.66, wins: [[56, 65.5], [350.4, 361]] },
  { n: '广平 · 日丽海口 / 镇宁垒', lon: 106.62, lat: 17.48, wins: [[392.8, 415.8]] },
];
for (const c of CITIES) {
  c.p = P(c.lon, c.lat, 0.05);
  c.el = document.createElement('div'); c.el.className = 'lab'; c.el.textContent = c.n;
  labDiv.appendChild(c.el);
  c.dot = sprite(new THREE.Color(1.7, 1.5, 1.2), 0.24); c.dot.position.copy(c.p);
}

const REG_TITLES = [
  { n: '北方郑主政权', cls: 'iron',   lon: 105.4, lat: 20.1, wins: [[37.8, 47.5], [84.8, 95.0]] },
  { n: '南方旧阮政权', cls: '',       lon: 107.2, lat: 11.8, wins: [[37.8, 47.5], [105.0, 115.0], [312.0, 322.0]] },
  { n: '西山起义军',   cls: 'red',    lon: 108.6, lat: 13.8, wins: [[48.0, 65.2]] },
  { n: '大清远征军',   cls: 'iron',   lon: 106.2, lat: 22.3, wins: [[181.5, 201.5]] },
  { n: '西山光中盛世', cls: '',       lon: 106.2, lat: 18.2, wins: [[286.2, 297.5]] },
  { n: '华南海盗同盟', cls: 'pirate', lon: 111.5, lat: 20.6, wins: [[322.5, 329.8], [350.4, 361.5]] },
  { n: '阮朝嘉隆北伐', cls: '',       lon: 107.6, lat: 15.6, wins: [[362.0, 372.0], [446.0, 468.5]] },
];
for (const r of REG_TITLES) {
  r.p = P(r.lon, r.lat, 0.12);
  r.el = document.createElement('div'); r.el.className = `lab region ${r.cls}`; r.el.textContent = r.n;
  labDiv.appendChild(r.el);
}

// Dynamic Hero Portrait Pins (all 9 characters!)
const HEROES = [
  // M1: 1771 Tay Son Uprising & Chinese Vanguards
  { name: '青年阮惠', img: 'nguyen_hue', cls: '', t0: 47.2, t1: 65.5, path: [[47.2, 108.86, 13.95, '十八岁举旗'], [54.0, 109.22, 13.78, '攻克归仁']] },
  { name: '集 亭',   img: 'tap_dinh',   cls: 'pirate', t0: 56.8, t1: 65.5, path: [[56.8, 115.8, 22.8, '潮州忠义军'], [63.8, 109.4, 14.3, '归附西山']] },
  { name: '李 才',   img: 'ly_tai',     cls: 'pirate', t0: 57.5, t1: 65.5, path: [[57.5, 113.2, 21.8, '广东和义军'], [64.2, 109.0, 13.4, '水陆劲旅']] },

  // M2: Cam Sa -> Tap Dinh executed in Guangzhou -> Ly Tai defects to Nguyen Anh -> Nguyen Hue unifies Vietnam!
  { name: '集 亭',   img: 'tap_dinh',   cls: 'pirate', t0: 84.8, t1: 104.8, path: [[84.8, 108.18, 15.98, '锦沙死战'], [95.5, 109.8, 17.5, '阮岳追杀'], [102.5, 113.26, 23.13, '广州被斩']] },
  { name: '李 才',   img: 'ly_tai',     cls: 'enemy',  t0: 104.8, t1: 114.2, path: [[104.8, 109.22, 13.78, '愤而反叛'], [110.5, 106.70, 10.78, '倒戈被杀']] },
  { name: '阮福映',   img: 'nguyen_anh', cls: 'enemy',  t0: 106.0, t1: 123.5, path: [[106.0, 106.9, 10.9, '旧阮皇孙'], [118.0, 105.2, 10.2, '败逃暹罗']] },
  { name: '阮 惠',   img: 'nguyen_hue', cls: '',       t0: 114.6, t1: 143.2, path: [[114.6, 109.22, 13.78, '五下嘉定'], [120.5, 106.28, 10.35, '全歼暹军'], [126.5, 107.59, 16.46, '攻破富春'], [134.5, 105.85, 21.03, '一统升龙']] },
  { name: '裴氏春',   img: 'bui_thi_xuan', cls: '',     t0: 135.8, t1: 143.2, path: [[135.8, 107.59, 16.46, '战象统帅'], [142.0, 106.2, 20.2, '五凤随征']] },

  // M3: Sun Shiyi Qing Invasion -> Quang Trung Coronation & Hammock March
  { name: '孙士毅',   img: 'sun_shiyi',  cls: 'enemy',  t0: 181.2, t1: 222.2, path: [[181.2, 106.71, 21.98, '出镇南关'], [189.5, 105.85, 21.03, '占领升龙'], [196.0, 105.85, 21.03, '封刀过年']] },
  { name: '光中帝阮惠', img: 'nguyen_hue', cls: '',      t0: 201.8, t1: 222.2, path: [[201.8, 107.59, 16.46, '登基称帝'], [213.5, 105.68, 18.67, '吊床奔袭'], [221.0, 105.75, 19.85, '义安誓师']] },

  // M4: Peak & Death of Quang Trung -> Nguyen Anh rises -> Pirate Lords enter
  { name: '光中帝阮惠', img: 'nguyen_hue', cls: '',      t0: 285.8, t1: 309.2, path: [[285.8, 105.85, 21.03, '受封国王'], [298.5, 107.59, 16.46, '盛年暴毙']] },
  { name: '裴氏雁',   img: 'bui_thi_nhan', cls: '',     t0: 309.5, t1: 320.5, path: [[309.5, 107.59, 16.46, '辅佐幼主']] },
  { name: '阮福映',   img: 'nguyen_anh', cls: 'enemy',  t0: 311.5, t1: 322.5, path: [[311.5, 106.70, 10.78, '购洋舰炮']] },
  { name: '陈添保',   img: 'chen_tianbao', cls: 'pirate', t0: 321.5, t1: 329.8, path: [[321.5, 109.20, 21.66, '廉州漂流'], [326.5, 107.2, 20.8, '招安海盗']] },
  { name: '郑 七',   img: 'zheng_qi',   cls: 'pirate', t0: 323.5, t1: 329.8, path: [[323.5, 113.95, 22.55, '新安巨寇'], [328.8, 108.16, 21.55, '筑巢江坪']] },

  // M5: Pirate Dominion -> 1801 Fall of Phu Xuan -> Chen Tianbao pleads with Zheng Qi at Jiangping
  { name: '郑 七',   img: 'zheng_qi',   cls: 'pirate', t0: 350.4, t1: 381.6, path: [[350.4, 108.16, 21.55, '二百战船'], [355.0, 113.5, 22.1, '夏掠广东'], [360.2, 108.16, 21.55, '冬回江坪'], [373.5, 108.16, 21.55, '退守观望']] },
  { name: '阮福映',   img: 'nguyen_anh', cls: 'enemy',  t0: 361.8, t1: 372.5, path: [[361.8, 108.8, 13.5, '北伐水师'], [369.5, 107.59, 16.46, '攻陷富春']] },
  { name: '陈添保',   img: 'chen_tianbao', cls: 'pirate', t0: 372.2, t1: 381.6, path: [[372.2, 106.2, 20.9, '北河求援'], [379.5, 108.16, 21.55, '苦劝郑七']] },

  // M6: Feb 1802 Battle of Nhat Le & Tran Ninh
  { name: '大司马郑七', img: 'zheng_qi',   cls: 'pirate', t0: 392.8, t1: 415.8, path: [[392.8, 107.5, 19.5, '率船南下'], [399.5, 106.75, 17.65, '血战日丽'], [408.5, 107.8, 20.4, '重创北撤']] },
  { name: '裴氏春',   img: 'bui_thi_xuan', cls: '',     t0: 394.0, t1: 415.8, path: [[394.0, 106.52, 17.45, '镇宁擂鼓'], [412.5, 106.52, 17.45, '力竭被俘']] },
  { name: '阮福映军', img: 'nguyen_anh', cls: 'enemy',  t0: 394.0, t1: 415.8, path: [[394.0, 107.4, 16.6, '西洋重炮'], [404.0, 106.62, 17.48, '大破海师']] },

  // M7: Chen Tianbao surrenders -> Sep 1802 Destruction of Jiangping Base
  { name: '陈添保',   img: 'chen_tianbao', cls: 'pirate', t0: 444.8, t1: 458.5, path: [[444.8, 107.2, 20.9, '携眷弃官'], [453.5, 113.26, 23.13, '降清归顺']] },
  { name: '大司马郑七', img: 'zheng_qi',   cls: 'pirate', t0: 445.0, t1: 469.2, path: [[445.0, 108.16, 21.55, '死守江坪'], [466.5, 108.16, 21.55, '江坪覆灭']] },
  { name: '嘉隆帝阮福映', img: 'nguyen_anh', cls: 'enemy', t0: 458.5, t1: 469.2, path: [[458.5, 106.0, 21.0, '越境追剿'], [466.2, 108.05, 21.45, '攻破江坪']] },
];
for (const h of HEROES) {
  const d = document.createElement('div');
  d.className = 'pin' + (h.cls ? ' ' + h.cls : '');
  d.innerHTML = `<div class="pname">${h.name}</div><div class="ring"><img src="img/${h.img}_pin.jpg"><div class="ploc"></div></div><div class="tip"></div>`;
  pinsDiv.appendChild(d);
  h.el = d;
  h.locEl = d.querySelector('.ploc');
}

const BADGES = [
  { txt: '大越南北割据两百年 · 北郑南阮苛政如虎', cls: 'red',  lon: 107.2, lat: 15.8, t0: 38.2,  t1: 46.5 },
  { txt: '西山三兄弟举红旗起义 · 十八岁阮惠崭露头角', cls: 'gold', lon: 108.8, lat: 13.0, t0: 47.4,  t1: 55.8 },
  { txt: '潮州集亭忠义军 ＆ 广东李才和义军跨海助战', cls: 'gold', lon: 112.5, lat: 18.2, t0: 56.8,  t1: 65.0 },
  { txt: '1775 锦沙惨败 · 集亭逃回广东被李侍尧处斩', cls: 'red',  lon: 111.2, lat: 19.8, t0: 85.2,  t1: 104.2 },
  { txt: '李才倒戈旧阮死于内讧 · 阮惠湄公河全歼五万暹军', cls: 'gold', lon: 106.5, lat: 9.8, t0: 105.5, t1: 123.8 },
  { txt: '1786 闪电北伐连克富春升龙 · 终结两百年分裂', cls: 'gold', lon: 106.8, lat: 18.8, t0: 125.6, t1: 142.5 },
  { txt: '两广总督孙士毅占升龙 · 骄狂轻敌封刀过春节', cls: 'red',  lon: 106.2, lat: 21.8, t0: 181.8, t1: 200.8 },
  { txt: '阮惠称帝建元光中 · 三人一组吊床轮睡星夜奔袭', cls: 'gold', lon: 106.6, lat: 17.8, t0: 202.0, t1: 221.5 },
  { txt: '乾隆册封安南国王 · 三十九岁光中帝突发急病暴毙', cls: 'red',  lon: 107.2, lat: 17.2, t0: 286.5, t1: 309.0 },
  { txt: '发西山官印供火炮 · 夏乘南风掠广东冬回江坪分金', cls: 'gold', lon: 111.2, lat: 21.2, t0: 350.6, t1: 361.2 },
  { txt: '1801 阮福映攻陷皇都富春 · 陈添保奔赴江坪求援', cls: 'red',  lon: 107.8, lat: 18.8, t0: 362.0, t1: 381.2 },
  { txt: '二百海盗船折戟日丽海口 · 女都督裴氏春血战镇宁', cls: 'red',  lon: 106.8, lat: 16.6, t0: 393.2, t1: 415.2 },
  { txt: '陈添保弃官降清 · 嘉隆大军越境攻破江坪斩杀郑七', cls: 'red',  lon: 108.5, lat: 20.6, t0: 445.5, t1: 468.8 },
];
for (const b of BADGES) {
  b.p = P(b.lon, b.lat, 0.10);
  b.el = document.createElement('div'); b.el.className = `badge ${b.cls}`; b.el.textContent = b.txt;
  badgesDiv.appendChild(b.el);
}

const CAPS = [
  { t0: 38.0,  t1: 46.8,  yr: '1771 年 · 大 越 南 北 割 据', big: '西山红旗 · 草莽崛起', cls: 'gold' },
  { t0: 85.0,  t1: 95.8,  yr: '1775 年 · 岘 港 锦 沙 之 战', big: '华人双雄 · 兔死狗烹', cls: 'red' },
  { t0: 125.6, t1: 135.8, yr: '1786 年 · 挥 师 北 伐', big: '连克富春升龙 · 一统南北', cls: 'gold' },
  { t0: 181.5, t1: 191.8, yr: '1788 年 冬 · 清 军 入 越', big: '孙士毅出镇南关占升龙', cls: 'red' },
  { t0: 202.0, t1: 212.0, yr: '1788 腊 月 · 登 坛 称 帝', big: '光中大帝 · 百象北上', cls: 'gold' },
  { t0: 286.2, t1: 296.5, yr: '1789 年 · 外 交 破 局', big: '受封安南国王 · 极盛巅峰', cls: 'gold' },
  { t0: 298.0, t1: 308.8, yr: '1792 年 秋 · 天 妒 英 才', big: '光中暴毙 · 国运骤折', cls: 'red' },
  { t0: 350.6, t1: 360.8, yr: '1790s · 海 上 特 种 兵 团', big: '江坪巢穴 · 纵横南海', cls: 'gold' },
  { t0: 393.0, t1: 404.5, yr: '1802 年 二 月 · 最 后 决 战', big: '日丽折戟 · 镇宁死战', cls: 'red' },
  { t0: 459.0, t1: 468.8, yr: '1802 年 九 月 · 斩 草 除 根', big: '奇袭江坪 · 大司马覆灭', cls: 'red' },
];
for (const c of CAPS) {
  const d = document.createElement('div'); d.className = 'cap';
  d.innerHTML = `<div class="yr">${c.yr}</div><br><div class="big ${c.cls}">${c.big}</div>`;
  capsDiv.appendChild(d); c.el = d;
}

// Camera Keyframes [t, lon, lat, logDist, elevDeg, azDeg]
const CK = [
  // M1 (37.4 .. 65.5): Full Vietnam overview -> Quy Nhon Tay Son -> South China Sea coast (Chaozhou/Guangzhou -> Quy Nhon)
  [37.4,  107.2, 16.2, Math.log(19.5), 55,  -4],
  [47.5,  108.8, 14.2, Math.log(10.5), 48,   6],
  [56.5,  112.0, 18.5, Math.log(16.5), 52,  -6],
  [65.5,  110.5, 16.5, Math.log(14.5), 50,  -3],

  // M2 (84.5 .. 143.2): Cam Sa -> Guangzhou -> Mekong Gia Dinh -> Lightning North Sweep to Phu Xuan & Thang Long!
  [84.5,  107.8, 16.8, Math.log(11.5), 50,   4],
  [96.5,  111.2, 19.8, Math.log(14.5), 51,  -5],
  [106.0, 107.8, 12.2, Math.log(12.5), 49,   3],
  [118.5, 106.6, 11.2, Math.log(10.5), 48,  -4],
  [126.5, 107.6, 16.2, Math.log(12.0), 50,   5],
  [135.5, 106.2, 20.2, Math.log(11.2), 51,   2],
  [143.2, 106.6, 19.0, Math.log(13.0), 52,   0],

  // M3 (170.4 .. 222.2): Thang Long / Zhennanguan -> Qing South March -> Phu Xuan Coronation -> Nghe An March!
  [170.4, 106.4, 21.4, Math.log(9.5),  50,  -4],
  [183.5, 106.5, 21.5, Math.log(10.2), 49,   5],
  [196.0, 106.0, 21.0, Math.log(8.6),  50,   2],
  [202.5, 107.5, 16.8, Math.log(9.8),  48,  -5],
  [214.0, 106.2, 18.6, Math.log(9.5),  49,   4],
  [222.2, 105.8, 19.8, Math.log(8.2),  48,   2],

  // M4 (285.6 .. 329.8): Thang Long/Guangxi -> Grand Tay Son Peak -> Phu Xuan mourning -> Gia Dinh -> Tonkin/Jiangping!
  [285.6, 106.5, 20.8, Math.log(12.5), 52,   0],
  [295.0, 107.0, 17.0, Math.log(17.5), 55,  -3],
  [304.0, 107.5, 16.5, Math.log(10.5), 50,   3],
  [314.0, 107.2, 12.5, Math.log(12.5), 50,  -4],
  [322.5, 110.5, 21.5, Math.log(13.5), 51,  -5],
  [329.8, 109.2, 21.4, Math.log(10.5), 49,  -3],

  // M5 (350.4 .. 381.6): Jiangping & Guangdong Pirate Sea-Lanes -> 1801 Fall of Phu Xuan -> Jiangping Plea!
  [350.4, 111.5, 21.8, Math.log(13.8), 51,  -5],
  [359.5, 109.5, 21.2, Math.log(12.0), 50,  -2],
  [364.5, 108.2, 14.8, Math.log(12.5), 50,   4],
  [371.0, 107.4, 16.8, Math.log(10.5), 50,   2],
  [381.6, 107.8, 21.2, Math.log(8.8),  48,  -4],

  // M6 (392.8 .. 415.8): Gulf of Tonkin -> Tight Naval & Land Focus on Quang Binh Nhat Le & Tran Ninh!
  [392.8, 107.3, 19.2, Math.log(9.8),  49,  -3],
  [400.5, 106.7, 17.5, Math.log(6.8),  47,   6],
  [410.0, 106.7, 17.6, Math.log(7.4),  48,  -4],
  [415.8, 106.9, 18.2, Math.log(8.5),  49,  -2],

  // M7 (444.5 .. 469.2): Guangzhou surrender -> Tight Dramatic Finale Zoom onto Jiangping Base (108.16, 21.55)!
  [444.5, 109.8, 21.8, Math.log(12.5), 51,  -4],
  [454.5, 108.6, 21.5, Math.log(9.2),  50,   2],
  [462.5, 108.16,21.52,Math.log(6.4),  47,  -5],
  [469.2, 108.16,21.55,Math.log(5.6),  46,   4],
];

function camShake(t) {
  let s = 0;
  for (const [t0, a] of [[47.4, 0.40], [120.2, 0.45], [134.5, 0.45], [202.2, 0.50], [369.5, 0.48], [400.2, 0.52], [465.8, 0.68]]) {
    if (t > t0) s += a * Math.exp(-(t - t0) * 4.5);
  }
  return s;
}

window.renderFrame = function (t) {
  const inWin = MAP_WINDOWS.find(w => t >= w[0] && t < w[1]);
  if (!inWin) return false;

  for (let i = 0; i < MAXE; i++) {
    const e = EV[i];
    const p = clamp((t - e[3]) / (e[4] - e[3]), 0, 1);
    const ease = 1 - Math.pow(1 - p, 1.65);
    terrainMat.uniforms.eA.value[i].set(e[2][0], e[2][1], e.maxD, ease);
    const col = C[e[1]];
    terrainMat.uniforms.eB.value[i].set(col[0], col[1], col[2], e[0]);
  }
  terrainMat.uniforms.uTime.value = t;
  terrainMat.uniforms.uWarm.value = sst(286, 296, t) * (1 - sst(298, 302, t)) * 0.24;
  terrainMat.uniforms.uDesat.value = sst(298, 306, t) * (1 - sst(312, 318, t)) * 0.42;

  const [lon, lat, ld, el, az] = hermiteKeys(CK, t);
  const dist = Math.exp(ld);
  const tgt = new THREE.Vector3(wx(lon), heightAt(lon, lat) * 0.6, wz(lat));
  const e = el * Math.PI / 180, a = az * Math.PI / 180;
  camera.position.set(tgt.x + dist * Math.cos(e) * Math.sin(a), tgt.y + dist * Math.sin(e), tgt.z + dist * Math.cos(e) * Math.cos(a));
  const sk = camShake(t) * dist * 0.011;
  camera.position.x += Math.sin(t * 67) * sk;
  camera.position.y += Math.cos(t * 53 + 1) * sk;
  camera.lookAt(tgt); camera.updateMatrixWorld();
  camera.near = dist * 0.05; camera.far = dist * 8 + 70; camera.updateProjectionMatrix();

  bokeh.uniforms.focus.value = dist;
  bokeh.uniforms.aperture.value = 0.0020;
  arrows.forEach(ar => ar.update(t));

  shock1.visible = false;
  for (const [ts, city, maxS, col] of SHOCK_EVENTS) {
    const u = (t - ts) / 1.9;
    if (u > 0 && u < 1) {
      shock1.visible = true;
      shock1.position.copy(P(city[0], city[1], 0.08));
      const s = 0.2 + maxS * (1 - Math.pow(1 - u, 3));
      shock1.scale.set(s, s, 1);
      shock1.material.uniforms.col.value.copy(col);
      shock1.material.uniforms.a.value = 1 - u;
    }
  }

  // Screen-space projection & Anti-Overlap Solver
  const proj = v => { const q = v.clone().project(camera); return [(q.x * 0.5 + 0.5) * W, (-q.y * 0.5 + 0.5) * H, q.z]; };
  const occupied = [[0, 930, 1920, 1080]];
  const addBox = (x0, y0, x1, y1) => occupied.push([x0, y0, x1, y1]);
  const overlaps = (x0, y0, x1, y1) => occupied.some(b => !(x1 < b[0] || x0 > b[2] || y1 < b[1] || y0 > b[3]));

  // 1. Chapter headers
  for (const c of CAPS) {
    const op = sst(c.t0, c.t0 + 0.55, t) * (1 - sst(c.t1 - 0.6, c.t1, t));
    c.el.style.opacity = op;
    if (op > 0.05) {
      c.el.style.transform = `translateY(${(1 - sst(c.t0, c.t0 + 0.65, t)) * 15}px)`;
      addBox(360, 40, 1560, 235);
    }
  }

  // 2. Hero Portrait Pins
  const activePins = [];
  for (const h of HEROES) {
    const op = sst(h.t0, h.t0 + 0.5, t) * (1 - sst(h.t1 - 0.5, h.t1, t));
    if (op <= 0.01) { h.el.style.opacity = '0'; continue; }
    const [hlon, hlat, locTxt] = keyedPt(h.path, t);
    const [px, py, pz] = proj(P(hlon, hlat, 0.08));
    if (pz >= 1) { h.el.style.opacity = '0'; continue; }
    h.locEl.textContent = locTxt;
    activePins.push({ h, x: clamp(px, 90, 1830), y: clamp(py, 265, 912), op });
  }
  for (let iter = 0; iter < 4; iter++) {
    for (let i = 0; i < activePins.length; i++) {
      for (let j = i + 1; j < activePins.length; j++) {
        const A = activePins[i], B = activePins[j];
        const dx = B.x - A.x, dy = B.y - A.y;
        if (Math.abs(dx) < 104 && Math.abs(dy) < 122) {
          const push = (104 - Math.abs(dx)) * 0.52;
          const sgn = dx >= 0 ? 1 : -1;
          A.x = clamp(A.x - sgn * push, 90, 1830);
          B.x = clamp(B.x + sgn * push, 90, 1830);
        }
      }
    }
  }
  for (const ap of activePins) {
    ap.h.el.style.left = ap.x + 'px';
    ap.h.el.style.top = ap.y + 'px';
    ap.h.el.style.opacity = String(ap.op);
    addBox(ap.x - 56, ap.y - 128, ap.x + 56, ap.y + 8);
  }

  // 3. Tactical Callout Badges
  for (const b of BADGES) {
    const op = sst(b.t0, b.t0 + 0.45, t) * (1 - sst(b.t1 - 0.5, b.t1, t));
    if (op <= 0.01) { b.el.style.opacity = '0'; continue; }
    let [bx, by, bz] = proj(b.p);
    if (bz >= 1) { b.el.style.opacity = '0'; continue; }
    const hw = Math.max(185, b.txt.length * 14);
    bx = clamp(bx, hw + 30, 1920 - hw - 30);
    by = clamp(by, 265, 885);
    for (const dy of [0, -74, 74, -138, 138, -200, 200]) {
      const cy = clamp(by + dy, 260, 888);
      if (!overlaps(bx - hw, cy - 26, bx + hw, cy + 26)) { by = cy; break; }
    }
    b.el.style.left = bx + 'px';
    b.el.style.top = by + 'px';
    b.el.style.opacity = String(op);
    addBox(bx - hw, by - 26, bx + hw, by + 26);
  }

  // 4. Faction Region Titles
  for (const r of REG_TITLES) {
    let op = 0;
    for (const [w0, w1] of r.wins) op = Math.max(op, sst(w0, w0 + 0.8, t) * (1 - sst(w1 - 0.8, w1, t)));
    if (op <= 0.01) { r.el.style.opacity = '0'; continue; }
    const [rx, ry, rz] = proj(r.p);
    if (rz >= 1 || ry < 220 || ry > 900) { r.el.style.opacity = '0'; continue; }
    if (overlaps(rx - 175, ry - 40, rx + 175, ry + 40)) op = 0;
    r.el.style.left = rx + 'px'; r.el.style.top = ry + 'px';
    r.el.style.opacity = String(op * 0.88);
    if (op > 0.3) addBox(rx - 145, ry - 24, rx + 145, ry + 24);
  }

  // 5. City Labels & Glowing Dots
  for (const c of CITIES) {
    let op = 0;
    for (const [w0, w1] of c.wins) op = Math.max(op, sst(w0, w0 + 0.6, t) * (1 - sst(w1 - 0.6, w1, t)));
    const [cx_, cy_, cz_] = proj(c.p);
    const onScreen = cz_ < 1 && cx_ > 40 && cx_ < 1880 && cy_ > 50 && cy_ < 935;
    c.dot.material.opacity = onScreen ? op * 0.88 : 0;
    c.dot.scale.setScalar(0.019 * dist);
    if (!onScreen || op <= 0.01) { c.el.style.opacity = '0'; continue; }
    const hw = c.n.length * 13 + 16;
    const labelOp = overlaps(cx_ - hw, cy_ - 38, cx_ + hw, cy_ - 4) ? 0 : op;
    c.el.style.left = cx_ + 'px';
    c.el.style.top = cy_ + 'px';
    c.el.style.opacity = String(labelOp);
    if (labelOp > 0.2) addBox(cx_ - hw, cy_ - 36, cx_ + hw, cy_ - 4);
  }

  // Smooth segment boundary fades & dynamic faction legend
  updateLegend(t);
  const segFadeIn = sst(inWin[0], inWin[0] + 0.55, t);
  const segFadeOut = sst(inWin[1] - 0.50, inWin[1], t);
  document.getElementById('black').style.opacity = clamp((1 - segFadeIn) * 0.85 + segFadeOut * 0.85, 0, 1);

  let fl = 0;
  for (const [ts, amp] of [[47.4, 0.35], [120.2, 0.38], [134.5, 0.38], [202.2, 0.45], [369.5, 0.42], [400.2, 0.45], [465.8, 0.58]]) {
    if (t > ts) fl += amp * Math.exp(-(t - ts) * 5.5);
  }
  document.getElementById('flash').style.opacity = clamp(fl, 0, 1);

  grade.uniforms.uTime.value = t;
  dust.position.x = Math.sin(t * 0.09) * 0.5;
  composer.render();
  return true;
};

window.READY = true;
