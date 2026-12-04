const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const stage = document.getElementById('stage');
const el = (tag, cls, parent, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  (parent || stage).appendChild(e);
  return e;
};

function mkChar(parent, src, x, h = 970, flip = false) {
  const c = el('div', 'char', parent);
  c.style.left = x + 'px';
  c.style.height = h + 'px';
  c.innerHTML = `<img src="img/${src}_cut2.png"><img class="wind" src="img/${src}_cut2.png">`;
  if (flip) c.style.transform = 'scaleX(-1)';
  c.flip = flip;
  return c;
}

function bolt(seed, x0 = 960) {
  let s = seed;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const pts = [];
  for (let i = 0; i <= 14; i++) {
    pts.push([x0 + (r() - 0.5) * 145 + (i % 2 ? 52 : -52) * r(), (i / 14) * 1080]);
  }
  pts[0][1] = -20;
  pts[14][1] = 1100;
  return pts;
}

function VS(cfg) {
  const sc = el('div', 'scene');
  sc.cfg = cfg;
  const pts = bolt(cfg.seed);
  const L = el('div', 'half', sc), R = el('div', 'half', sc);
  L.style.clipPath = `polygon(0 0,${pts.map(p => p[0] + 'px ' + p[1] + 'px').join(',')},0 1080px)`;
  R.style.clipPath = `polygon(1920px 0,${pts.map(p => p[0] + 'px ' + p[1] + 'px').join(',')},1920px 1080px)`;

  for (const [H, side] of [[L, 'l'], [R, 'r']]) {
    const bg = el('div', 'bg', H);
    bg.style.backgroundImage = `url(img/${cfg.bg})`;
    bg.style.filter = side === 'l' ? 'brightness(0.70) saturate(1.12)' : 'brightness(0.58) saturate(1.18)';
    const t = el('div', 'tint', H);
    t.style.background = side === 'l'
      ? `linear-gradient(90deg, ${cfg.lc}77, transparent 68%)`
      : `linear-gradient(270deg, ${cfg.rc}88, transparent 68%)`;
    t.style.mixBlendMode = 'overlay';
    const t2 = el('div', 'tint', H);
    t2.style.background = 'linear-gradient(to top, rgba(0,0,0,0.88), transparent 44%)';
    H.bg = bg;
    H.chars = [];
  }

  L.chars.push(mkChar(L, cfg.l, cfg.lx ?? 115, 980, false));
  R.chars.push(mkChar(R, cfg.r, cfg.rx ?? 1070, 980, false));

  const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  sv.setAttribute('width', 1920);
  sv.setAttribute('height', 1080);
  sv.style.position = 'absolute';
  sv.style.left = 0;
  sv.style.top = 0;
  sc.appendChild(sv);
  const d = 'M' + pts.map(p => p.join(',')).join(' L');
  sv.innerHTML = `<path d="${d}" stroke="#fff" stroke-width="6" fill="none" style="filter:drop-shadow(0 0 10px #fff) drop-shadow(0 0 28px ${cfg.boltc}) drop-shadow(0 0 56px ${cfg.boltc})"/>`;

  const vs = el('div', 'vs', sc, cfg.symbol || 'VS');
  if (cfg.symbolSize) vs.style.fontSize = cfg.symbolSize + 'px';
  const pl = el('div', 'plate', sc, `<div class="bar" style="background:${cfg.lc};color:${cfg.lc}"></div><div class="nm">${cfg.ln}</div><div class="sb">${cfg.ls}</div>`);
  pl.style.left = '72px';
  const pr = el('div', 'plate right', sc, `<div class="bar" style="background:${cfg.rc};color:${cfg.rc};margin-left:auto"></div><div class="nm">${cfg.rn}</div><div class="sb">${cfg.rs}</div>`);
  pr.style.right = '72px';
  pr.style.textAlign = 'right';
  const tag = el('div', 'tag', sc, `<span>${cfg.tag}</span>`);

  sc.update = (t) => {
    const u = t - cfg.t0, D = cfg.t1 - cfg.t0;
    const slide = 1 - Math.pow(1 - clamp(u / 0.72, 0, 1), 3);
    const freeze = cfg.freeze - cfg.t0;
    const uu = Math.min(u, freeze) + Math.max(0, u - freeze) * 0.16;
    const out = sst(D - 0.45, D, u);

    L.style.transform = `translateX(${-(1 - slide) * 980 - out * 1100}px)`;
    R.style.transform = `translateX(${(1 - slide) * 980 + out * 1100}px)`;
    const drift = uu * 10;
    L.bg.style.transform = `translateX(${drift * 0.35}px) scale(1.05)`;
    R.bg.style.transform = `translateX(${-drift * 0.35}px) scale(1.05)`;

    L.chars.forEach(c => {
      c.style.transform = `translateX(${drift}px) scale(${1 + uu * 0.005})`;
      c.style.filter = `blur(${(1 - slide) * 10}px) brightness(1.04)`;
    });
    R.chars.forEach(c => {
      c.style.transform = `translateX(${-drift}px) scale(${1 + uu * 0.005})`;
      c.style.filter = `blur(${(1 - slide) * 10}px)`;
    });

    const hit = clamp((u - 0.72) / 0.25, 0, 1);
    const vsS = u < 0.72 ? 0 : 1 + 2.0 * Math.pow(1 - hit, 3);
    vs.style.opacity = u < 0.72 ? 0 : (1 - out);
    vs.style.transform = `scale(${vsS}) rotate(-5deg)`;
    sv.style.opacity = (u < 0.68 ? 0 : (0.78 + 0.22 * Math.sin(u * 43) * Math.sin(u * 15))) * (1 - out);

    pl.style.opacity = sst(0.92, 1.45, u) * (1 - out);
    pr.style.opacity = sst(1.02, 1.55, u) * (1 - out);
    pl.style.transform = `translateX(${(1 - sst(0.92, 1.45, u)) * -70}px)`;
    pr.style.transform = `translateX(${(1 - sst(1.02, 1.55, u)) * 70}px)`;
    tag.style.opacity = sst(0.25, 0.85, u) * (1 - out);

    const fz = u > freeze ? Math.exp(-(u - freeze) * 5) : 0;
    sc.style.filter = u > freeze ? `saturate(${1 - 0.32 * sst(freeze, freeze + 0.35, u)}) contrast(1.10)` : 'none';
    return {
      shake: (u > 0.72 ? Math.exp(-(u - 0.72) * 4.5) * 20 : 0) + fz * 12,
      flash: (u < 0.18 ? (1 - u / 0.18) * 0.55 : 0) + (u > 0.72 ? Math.exp(-(u - 0.72) * 8) * 0.68 : 0) + fz * 0.45,
      emb: 1.0,
      dust: 0.9,
      black: sst(D - 0.38, D, u) * 0.88
    };
  };
  return sc;
}

const SC = [];

// 1. P1a (0.0 - 20.0s): Prologue Hook · 1802.9 Jiangping Pirate Harbor Ablaze & Last Grand Marshal Zheng Qi
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 0.0, t1: 20.0 };
  const bg = el('div', 'bg', sc);
  bg.style.backgroundImage = 'url(img/bg_jiangping_burn.jpg)';
  bg.style.filter = 'brightness(0.78) contrast(1.10)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'linear-gradient(90deg, rgba(12,5,3,0.82) 0%, rgba(0,0,0,0.18) 54%, rgba(16,6,3,0.78) 100%), linear-gradient(to top, rgba(0,0,0,0.88), transparent 36%)';
  const ch = mkChar(sc, 'zheng_qi', 1090, 960, false);
  const tag = el('div', 'tag', sc, '<span>1802 年 九 月 · 中 越 边 境 江 坪 港</span>');
  const title = el('div', 'big', sc, '末 代 大 司 马');
  title.style.top = '188px'; title.style.left = '106px'; title.style.width = '980px'; title.style.textAlign = 'left';
  title.style.fontSize = '92px'; title.style.letterSpacing = '14px'; title.style.color = '#ffd696';
  const sub = el('div', 'big subline', sc, '两百艘海盗战船化作焦木 · 华南海盗霸主郑七喋血刑台');
  sub.style.top = '318px'; sub.style.left = '112px'; sub.style.width = '980px'; sub.style.textAlign = 'left';
  sub.style.fontSize = '29px'; sub.style.letterSpacing = '6px';

  sc.update = (t) => {
    const u = t - 0.0;
    bg.style.transform = `scale(${1.02 + u * 0.005}) translateX(${-u * 2.0}px)`;
    ch.style.transform = `translateX(${-u * 2.6}px) scale(${1.0 + u * 0.0035})`;
    ch.style.filter = 'brightness(0.92) contrast(1.12)';
    const fadeOut = 1 - sst(18.8, 19.8, u);
    tag.style.opacity = sst(0.7, 1.7, u) * fadeOut;
    title.style.opacity = sst(1.3, 2.4, u) * fadeOut;
    title.style.transform = `translateY(${(1 - sst(1.3, 2.4, u)) * 18}px)`;
    sub.style.opacity = sst(2.5, 3.8, u) * fadeOut;
    return {
      shake: u > 11.2 && u < 12.0 ? Math.exp(-(u - 11.2) * 5) * 14 : 0,
      flash: u > 11.2 && u < 11.6 ? Math.exp(-(u - 11.2) * 10) * 0.45 : 0,
      emb: 1.15,
      dust: 0.85,
      black: (1 - sst(0.0, 1.3, u)) + sst(19.3, 20.0, u) * 0.85
    };
  };
  SC.push(sc);
}

// 2. P1b (20.0 - 37.4s): Prologue Epic Title · 西山朝 (1771—1802) Heroes Triptych
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 20.0, t1: 37.4 };
  const bg = el('div', 'bg', sc);
  bg.style.backgroundImage = 'url(img/bg_tayson_uprising.jpg)';
  bg.style.filter = 'brightness(0.68) contrast(1.12) saturate(1.15)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'radial-gradient(ellipse at 50% 42%, rgba(255,130,50,0.16), rgba(0,0,0,0.88) 82%), linear-gradient(to top, rgba(0,0,0,0.90), transparent 40%)';

  const cLeft = mkChar(sc, 'bui_thi_xuan', 85, 890, false);
  const cRight = mkChar(sc, 'zheng_qi', 1180, 890, false);
  const cMid = mkChar(sc, 'nguyen_hue', 610, 985, false);

  const tag = el('div', 'tag', sc, '<span>越 南 西 山 王 朝 · 1771 — 1802</span>');
  const title = el('div', 'big', sc, '红 旗 · 五 凤 · 怒 海');
  title.style.top = '156px'; title.style.fontSize = '88px'; title.style.letterSpacing = '18px'; title.style.color = '#ffe2a6';
  const sub = el('div', 'big subline', sc, '草莽逆天大破清军 · 山贼与华南海盗共赴国难的三十年传奇');
  sub.style.top = '276px'; sub.style.fontSize = '28px'; sub.style.letterSpacing = '7px';

  sc.update = (t) => {
    const u = t - 20.0, D = 17.4;
    bg.style.transform = `scale(${1.03 + u * 0.0045})`;
    cLeft.style.transform = `translateX(${-18 + u * 1.4}px) scale(0.96)`;
    cRight.style.transform = `translateX(${18 - u * 1.4}px) scale(0.96)`;
    cMid.style.transform = `scale(${1.0 + u * 0.0045})`;
    cLeft.style.filter = 'brightness(0.84) contrast(1.08)';
    cRight.style.filter = 'brightness(0.84) contrast(1.08)';
    cMid.style.filter = 'brightness(1.02) contrast(1.10) drop-shadow(0 0 28px rgba(0,0,0,0.9))';
    const fOut = 1 - sst(D - 1.1, D - 0.2, u);
    tag.style.opacity = sst(0.5, 1.5, u) * fOut;
    title.style.opacity = sst(1.0, 2.2, u) * fOut;
    sub.style.opacity = sst(2.0, 3.3, u) * fOut;
    return {
      shake: 0,
      flash: u < 0.25 ? (1 - u / 0.25) * 0.35 : 0,
      emb: 0.95,
      dust: 0.9,
      black: (1 - sst(0.0, 0.7, u)) * 0.85 + sst(D - 0.65, D, u)
    };
  };
  SC.push(sc);
}

// 3. P2 (65.5 - 84.5s): Act A · Teochew & Cantonese Twin Vanguards — Tap Dinh VS/Alliance Ly Tai
SC.push(VS({
  t0: 65.5, t1: 84.5, freeze: 80.5, seed: 29,
  symbol: '双雄', symbolSize: 165,
  bg: 'bg_tayson_uprising.jpg',
  l: 'tap_dinh', r: 'ly_tai', lx: 110, rx: 1090,
  lc: '#f24429', rc: '#48a4ff', boltc: '#ffbe55',
  ln: '集 亭 · 忠 义 军', ls: '广东潮州猛人 · 赤膊红巾藤牌大刀',
  rn: '李 才 · 和 义 军', rs: '广东武装海商 · 船坚炮利奇袭归仁',
  tag: '1773 年 · 西 山 起 义 华 人 王 牌 先 锋'
}));

// 4. P3a (143.2 - 161.4s): Act B · Five Phoenixes of Tay Son (5-Heroine AI Group Portrait!)
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 143.2, t1: 161.4 };
  const bg = el('div', 'bg', sc);
  bg.style.left = '0'; bg.style.top = '0'; bg.style.width = '100%'; bg.style.height = '100%';
  bg.style.backgroundImage = 'url(img/bg_five_phoenix_group.jpg)';
  bg.style.backgroundPosition = 'center 25%';
  bg.style.filter = 'brightness(0.92) contrast(1.08) saturate(1.10)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'linear-gradient(to bottom, rgba(6,4,4,0.72) 0%, transparent 24%, transparent 62%, rgba(4,4,6,0.90) 100%)';

  const tag = el('div', 'tag', sc, '<span>巾 帼 传 奇 · 西 山 五 凤 雌 · 五 人 群 像</span>');
  tag.style.top = '30px';
  const title = el('div', 'big', sc, '西 山 五 凤 雌');
  title.style.top = '92px'; title.style.left = '72px'; title.style.width = '540px'; title.style.textAlign = 'left';
  title.style.fontSize = '58px'; title.style.letterSpacing = '10px'; title.style.color = '#ffd98c';
  const sub = el('div', 'big subline', sc, '五位平定武学世家奇女子 · 统率战象踏碎敌阵');
  sub.style.top = '166px'; sub.style.left = '74px'; sub.style.width = '640px'; sub.style.textAlign = 'left';
  sub.style.fontSize = '21px'; sub.style.letterSpacing = '3px';

  const prow = el('div', 'phoenix-strip', sc);
  const names = [
    ['陈 氏 兰', '沙场女将 · 阮文雪之妻'],
    ['黄 氏 菊', '开国女将 · 平定武学世家'],
    ['裴 氏 春', '五凤之首 · 战象女都督'],
    ['裴 氏 雁', '光中帝继室皇后 · 文武双全'],
    ['阮 氏 蓉', '巾帼猛将 · 随征南北'],
  ];
  const cards = names.map(([nm, role]) => el('div', 'pcard', prow, `${nm}<span>${role}</span>`));

  sc.update = (t) => {
    const u = t - 143.2, D = 18.2;
    bg.style.transform = `scale(${1.01 + u * 0.0042})`;
    const fOut = 1 - sst(D - 0.9, D - 0.1, u);
    tag.style.opacity = sst(0.35, 1.1, u) * fOut;
    title.style.opacity = sst(0.6, 1.5, u) * fOut;
    sub.style.opacity = sst(1.2, 2.2, u) * fOut;
    cards.forEach((cd, i) => {
      const a = sst(1.8 + i * 0.48, 2.5 + i * 0.48, u) * fOut;
      cd.style.opacity = a;
      cd.style.transform = `translateY(${(1 - a) * 26}px)`;
    });
    return {
      shake: u > 9.9 && u < 10.6 ? Math.exp(-(u - 9.9) * 5) * 10 : 0,
      flash: u < 0.25 ? (1 - u / 0.25) * 0.42 : 0,
      emb: 0.80,
      dust: 0.70,
      black: sst(D - 0.45, D, u) * 0.75
    };
  };
  SC.push(sc);
}

// 5. P3b (161.4 - 170.4s): Act B · Emperor Nguyen Hue & Empress Bui Thi Nhan
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 161.4, t1: 170.4 };
  const bg = el('div', 'bg', sc);
  bg.style.backgroundImage = 'url(img/bg_five_phoenix.jpg)';
  bg.style.filter = 'brightness(0.62) contrast(1.12)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'radial-gradient(ellipse at 50% 48%, rgba(255,180,75,0.18), rgba(0,0,0,0.88) 78%)';
  const cHue = mkChar(sc, 'nguyen_hue', 190, 975, false);
  const cNhan = mkChar(sc, 'bui_thi_nhan', 1070, 955, false);
  const tag = el('div', 'tag', sc, '<span>富 春 皇 城 · 帝 后 同 袍</span>');
  const title = el('div', 'big', sc, '深宫与沙场 · 半壁江山');
  title.style.top = '185px'; title.style.fontSize = '68px'; title.style.letterSpacing = '12px'; title.style.color = '#ffe5aa';

  const pl = el('div', 'plate', sc, `<div class="bar" style="background:#f5b841;color:#f5b841"></div><div class="nm">阮 惠</div><div class="sb">北平王 · 百战不败西山统帅</div>`);
  pl.style.left = '80px';
  const pr = el('div', 'plate right', sc, `<div class="bar" style="background:#eb4c3b;color:#eb4c3b;margin-left:auto"></div><div class="nm">裴 氏 雁</div><div class="sb">西山五凤雌 · 继室皇后执掌内廷</div>`);
  pr.style.right = '80px'; pr.style.textAlign = 'right';

  sc.update = (t) => {
    const u = t - 161.4, D = 9.0;
    bg.style.transform = `scale(${1.04 + u * 0.005})`;
    cHue.style.transform = `translateX(${u * 2.5}px)`;
    cNhan.style.transform = `translateX(${-u * 2.5}px)`;
    const f = sst(0.4, 1.2, u) * (1 - sst(D - 0.9, D - 0.15, u));
    tag.style.opacity = f; title.style.opacity = f; pl.style.opacity = f; pr.style.opacity = f;
    return {
      shake: 0, flash: 0, emb: 0.7, dust: 0.7,
      black: (1 - sst(0.0, 0.55, u)) * 0.75 + sst(D - 0.6, D, u)
    };
  };
  SC.push(sc);
}

// 6. P4 (222.2 - 232.8s): Act C · 1789 Tet Offensive Showdown — Emperor Quang Trung VS Qing Viceroy Sun Shiyi
SC.push(VS({
  t0: 222.2, t1: 232.8, freeze: 229.8, seed: 53,
  bg: 'bg_tet_ngoc_hoi.jpg',
  l: 'nguyen_hue', r: 'sun_shiyi', lx: 120, rx: 1080,
  lc: '#ffaf2e', rc: '#529dff', boltc: '#ffd468',
  ln: '光 中 帝 · 阮 惠', ls: '义安提前过年 · 初七升龙开庆功宴',
  rn: '两 广 总 督 · 孙 士 毅', rs: '占领升龙骄狂轻敌 · 封刀饮酒度除夕',
  tag: '1789 己 酉 春 节 · 奇 袭 与 轻 敌 的 生 死 赌 局'
}));

// 7. P5 (329.8 - 350.4s): Act D · South China Sea Pirate Lords — Chen Tianbao & Zheng Qi
SC.push(VS({
  t0: 329.8, t1: 350.4, freeze: 346.8, seed: 81,
  symbol: '海盟', symbolSize: 165,
  bg: 'bg_pirate_fleet.jpg',
  l: 'chen_tianbao', r: 'zheng_qi', lx: 115, rx: 1085,
  lc: '#38c6b8', rc: '#f0422a', boltc: '#ffae42',
  ln: '陈 添 保', ls: '廉州老渔民 · 统善艚道各支大都督',
  rn: '郑 七（郑耀煌）', rs: '广东新安巨寇 · 江坪巢穴二百重炮船',
  tag: '1790s · 西 山 朝 招 安 华 南 海 盗 集 团'
}));

// 8. P6 (381.6 - 392.8s): Act E · 1802 Zheng Qi's Last Chivalry — Invested as Grand Marshal (大司马)
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 381.6, t1: 392.8 };
  const bg = el('div', 'bg', sc);
  bg.style.backgroundImage = 'url(img/bg_pirate_fleet.jpg)';
  bg.style.filter = 'brightness(0.68) contrast(1.14)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'linear-gradient(90deg, rgba(8,10,14,0.86) 0%, rgba(16,8,6,0.32) 55%, rgba(20,6,4,0.82) 100%), linear-gradient(to top, rgba(0,0,0,0.88), transparent 38%)';

  const cChen = mkChar(sc, 'chen_tianbao', 100, 900, false);
  const cZheng = mkChar(sc, 'zheng_qi', 1060, 990, false);

  const tag = el('div', 'tag', sc, '<span>1802 年 初 · 海 盗 勤 王 救 驾</span>');
  const title = el('div', 'big', sc, '敕 封 · 大 司 马');
  title.style.top = '178px'; title.style.left = '106px'; title.style.width = '960px'; title.style.textAlign = 'left';
  title.style.fontSize = '92px'; title.style.letterSpacing = '14px'; title.style.color = '#ffd478';
  const sub = el('div', 'big subline', sc, '陈添保苦劝出山 · 郑七率二百艘海盗战船南下北河赴国难');
  sub.style.top = '306px'; sub.style.left = '112px'; sub.style.width = '980px'; sub.style.textAlign = 'left';
  sub.style.fontSize = '29px'; sub.style.letterSpacing = '6px';

  const pr = el('div', 'plate right', sc, `<div class="bar" style="background:#f24829;color:#f24829;margin-left:auto"></div><div class="nm">大 司 马 · 郑 七</div><div class="sb">西山朝末代最高统帅 · 最后的江湖义气</div>`);
  pr.style.right = '78px'; pr.style.textAlign = 'right';

  sc.update = (t) => {
    const u = t - 381.6, D = 11.2;
    bg.style.transform = `scale(${1.03 + u * 0.006}) translateX(${-u * 2.5}px)`;
    cChen.style.transform = `translateX(${u * 1.6}px) scale(0.95)`;
    cZheng.style.transform = `translateX(${-u * 2.8}px) scale(${1.0 + u * 0.005})`;
    const fOut = 1 - sst(D - 0.85, D - 0.1, u);
    tag.style.opacity = sst(0.3, 1.0, u) * fOut;
    title.style.opacity = sst(0.8, 1.7, u) * fOut;
    sub.style.opacity = sst(1.5, 2.5, u) * fOut;
    pr.style.opacity = sst(2.2, 3.2, u) * fOut;
    return {
      shake: u > 6.8 && u < 7.6 ? Math.exp(-(u - 6.8) * 5) * 18 : 0,
      flash: (u < 0.25 ? (1 - u / 0.25) * 0.45 : 0) + (u > 6.8 && u < 7.3 ? Math.exp(-(u - 6.8) * 9) * 0.55 : 0),
      emb: 1.0, dust: 0.9,
      black: (1 - sst(0.0, 0.55, u)) * 0.85 + sst(D - 0.55, D, u)
    };
  };
  SC.push(sc);
}

// 9. P7a (415.8 - 429.5s): Act E · Summer 1802 Fall of Thang Long — Empress Bui Thi Nhan & Tran Thi Lan Suicide
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 415.8, t1: 429.5 };
  const bg = el('div', 'bg', sc);
  bg.style.backgroundImage = 'url(img/bg_five_phoenix.jpg)';
  bg.style.filter = 'brightness(0.45) saturate(0.45) contrast(1.18)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'linear-gradient(90deg, rgba(6,10,16,0.88) 0%, rgba(10,14,22,0.38) 56%, rgba(6,10,16,0.85) 100%), linear-gradient(to top, rgba(0,0,0,0.90), transparent 38%)';
  const ch = mkChar(sc, 'bui_thi_nhan', 1080, 965, false);
  const tag = el('div', 'tag', sc, '<span>1802 年 夏 · 升 龙 城 破 西 山 亡 国</span>');
  const title = el('div', 'big', sc, '五 凤 泣 血 · 拔 剑 殉 国');
  title.style.top = '195px'; title.style.left = '104px'; title.style.width = '1200px'; title.style.textAlign = 'left';
  title.style.fontSize = '66px'; title.style.letterSpacing = '10px'; title.style.whiteSpace = 'nowrap'; title.style.color = '#dbe8ff';
  const sub = el('div', 'big subline', sc, '皇太后裴氏雁与五凤女将陈氏兰 · 宁死不屈双双自刎');
  sub.style.top = '316px'; sub.style.left = '110px'; sub.style.width = '980px'; sub.style.textAlign = 'left';
  sub.style.fontSize = '29px'; sub.style.letterSpacing = '6px'; sub.style.color = '#c7d4eb';

  sc.update = (t) => {
    const u = t - 415.8, D = 13.7;
    bg.style.transform = `scale(${1.03 + u * 0.004})`;
    ch.style.transform = `translateX(${-u * 2.0}px) scale(${1.0 + u * 0.003})`;
    ch.style.filter = 'brightness(0.86) saturate(0.82) contrast(1.12)';
    const fOut = 1 - sst(D - 1.1, D - 0.15, u);
    tag.style.opacity = sst(0.5, 1.4, u) * fOut;
    title.style.opacity = sst(1.1, 2.2, u) * fOut;
    sub.style.opacity = sst(2.2, 3.4, u) * fOut;
    return {
      shake: 0, flash: 0, emb: 0.65, dust: 0.85, cold: true,
      black: (1 - sst(0.0, 0.7, u)) * 0.85 + sst(D - 0.75, D, u) * 0.92
    };
  };
  SC.push(sc);
}

// 10. P7b (429.5 - 444.5s): Act E · Martyrdom of General Bui Thi Xuan Before the War Elephants
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 429.5, t1: 444.5 };
  const bg = el('div', 'bg', sc);
  bg.style.backgroundImage = 'url(img/bg_tran_ninh_elephants.jpg)';
  bg.style.filter = 'brightness(0.68) contrast(1.15) saturate(1.12)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'linear-gradient(90deg, rgba(16,5,4,0.84) 0%, rgba(12,4,4,0.25) 55%, rgba(16,5,4,0.82) 100%), linear-gradient(to top, rgba(0,0,0,0.90), transparent 38%)';
  const ch = mkChar(sc, 'bui_thi_xuan', 1075, 975, false);
  const tag = el('div', 'tag', sc, '<span>1802 年 · 五 凤 绝 唱 · 象 踏 之 刑</span>');
  const title = el('div', 'big', sc, '绸 布 缠 身 · 昂 首 赴 死');
  title.style.top = '195px'; title.style.left = '104px'; title.style.width = '1200px'; title.style.textAlign = 'left';
  title.style.fontSize = '66px'; title.style.letterSpacing = '10px'; title.style.whiteSpace = 'nowrap'; title.style.color = '#ffd1a6';
  const sub = el('div', 'big subline', sc, '女战神裴氏春直视狂奔巨象 · 西山最壮烈的巾帼忠魂');
  sub.style.top = '318px'; sub.style.left = '110px'; sub.style.width = '980px'; sub.style.textAlign = 'left';
  sub.style.fontSize = '29px'; sub.style.letterSpacing = '6px';

  sc.update = (t) => {
    const u = t - 429.5, D = 15.0;
    bg.style.transform = `scale(${1.02 + u * 0.0055}) translateX(${-u * 1.8}px)`;
    ch.style.transform = `translateX(${-u * 2.2}px) scale(${1.0 + u * 0.004})`;
    ch.style.filter = 'brightness(0.92) contrast(1.12)';
    const fOut = 1 - sst(D - 1.1, D - 0.15, u);
    tag.style.opacity = sst(1.2, 2.2, u) * fOut;
    title.style.opacity = sst(1.8, 3.0, u) * fOut;
    sub.style.opacity = sst(3.0, 4.2, u) * fOut;
    return {
      shake: u > 1.55 && u < 2.2 ? Math.exp(-(u - 1.55) * 6) * 14 : 0,
      flash: u > 1.55 && u < 1.9 ? Math.exp(-(u - 1.55) * 10) * 0.42 : 0,
      emb: 1.05, dust: 0.9,
      black: (1 - sst(0.0, 0.85, u)) * 0.92 + sst(D - 0.7, D, u)
    };
  };
  SC.push(sc);
}

// 11. P8a (469.2 - 479.6s): Act F · Fall of Jiangping Naval Base & End of Tay Son
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 469.2, t1: 479.6 };
  const bg = el('div', 'bg', sc);
  bg.style.backgroundImage = 'url(img/bg_jiangping_burn.jpg)';
  bg.style.filter = 'brightness(0.80) contrast(1.14)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'linear-gradient(90deg, rgba(14,4,3,0.85) 0%, rgba(0,0,0,0.22) 52%, rgba(14,4,3,0.85) 100%), linear-gradient(to top, rgba(0,0,0,0.90), transparent 36%)';
  const cAnh = mkChar(sc, 'nguyen_anh', 100, 915, false);
  const cZheng = mkChar(sc, 'zheng_qi', 1095, 980, false);
  const tag = el('div', 'tag', sc, '<span>1802 年 九 月 · 江 坪 覆 灭 · 西 山 落 幕</span>');
  const title = el('div', 'big', sc, '大 司 马 授 首 · 西 山 终 结');
  title.style.top = '175px'; title.style.fontSize = '72px'; title.style.letterSpacing = '12px'; title.style.whiteSpace = 'nowrap'; title.style.color = '#ffd394';
  const sub = el('div', 'big subline', sc, '十里船坞化作焦土 · 三十一年西山王朝至此画上句号');
  sub.style.top = '286px'; sub.style.fontSize = '27px'; sub.style.letterSpacing = '6px';

  sc.update = (t) => {
    const u = t - 469.2, D = 10.4;
    bg.style.transform = `scale(${1.03 + u * 0.0055})`;
    cAnh.style.transform = `translateX(${u * 1.8}px) scale(0.95)`;
    cAnh.style.filter = 'brightness(0.75) contrast(1.15)';
    cZheng.style.transform = `translateX(${-u * 2.2}px) scale(${1.0 + u * 0.004})`;
    const fOut = 1 - sst(D - 0.85, D - 0.1, u);
    tag.style.opacity = sst(0.3, 1.0, u) * fOut;
    title.style.opacity = sst(0.6, 1.5, u) * fOut;
    sub.style.opacity = sst(1.3, 2.3, u) * fOut;
    return {
      shake: u < 0.6 ? (1 - u / 0.6) * 16 : 0,
      flash: u < 0.35 ? (1 - u / 0.35) * 0.55 : 0,
      emb: 1.25, dust: 0.95,
      black: (1 - sst(0.0, 0.5, u)) * 0.8 + sst(D - 0.55, D, u) * 0.85
    };
  };
  SC.push(sc);
}

// 12. P8b (479.6 - 495.4s): Second Golden Age of South China Sea Pirates — Zheng Yi & Zheng Yi Sao!
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 479.6, t1: 495.4 };
  const bg = el('div', 'bg', sc);
  bg.style.backgroundImage = 'url(img/bg_pirate_fleet.jpg)';
  bg.style.filter = 'brightness(0.76) contrast(1.16) saturate(1.18)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'radial-gradient(ellipse at 50% 44%, rgba(255,95,45,0.20), rgba(4,6,12,0.88) 80%), linear-gradient(to top, rgba(0,0,0,0.92), transparent 36%)';

  const tag = el('div', 'tag', sc, '<span>西 山 虽 亡 · 怒 海 未 平 · 海 盗 传 奇 续 篇</span>');
  const title = el('div', 'big', sc, '华 南 海 盗 第 二 春');
  title.style.top = '235px'; title.style.fontSize = '88px'; title.style.letterSpacing = '16px'; title.style.color = '#ffca6b';
  const sub1 = el('div', 'big subline', sc, '从弟郑一 ＆ 女杰郑一嫂收拢江坪余部杀回广东');
  sub1.style.top = '375px'; sub1.style.fontSize = '31px'; sub1.style.letterSpacing = '7px'; sub1.style.color = '#ffe6be';
  const sub2 = el('div', 'big subline', sc, '整编红旗帮上千重炮战船 · 震动晚清洋面');
  sub2.style.top = '440px'; sub2.style.fontSize = '29px'; sub2.style.letterSpacing = '8px'; sub2.style.color = '#ff9d78';

  sc.update = (t) => {
    const u = t - 479.6, D = 15.8;
    bg.style.transform = `scale(${1.02 + u * 0.005}) translateX(${-u * 2.2}px)`;
    const fOut = 1 - sst(D - 1.0, D - 0.15, u);
    tag.style.opacity = sst(0.4, 1.2, u) * fOut;
    title.style.opacity = sst(1.0, 2.2, u) * fOut;
    sub1.style.opacity = sst(2.4, 3.8, u) * fOut;
    sub2.style.opacity = sst(4.2, 5.8, u) * fOut;
    return {
      shake: u > 5.0 && u < 5.7 ? Math.exp(-(u - 5.0) * 5) * 12 : 0,
      flash: u < 0.3 ? (1 - u / 0.3) * 0.45 : 0,
      emb: 1.05, dust: 0.90,
      black: (1 - sst(0.0, 0.55, u)) * 0.85 + sst(D - 0.65, D, u) * 0.85
    };
  };
  SC.push(sc);
}

// 13. P8c (495.4 - 517.2s): Epilogue & Final Epitaph Card (holds 8.5s after L49 ends at 508.62s!)
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 495.4, t1: 517.2 };
  const bg = el('div', 'bg', sc);
  bg.style.backgroundImage = 'url(img/bg_tran_ninh_elephants.jpg)';
  bg.style.filter = 'brightness(0.55) contrast(1.12) saturate(0.88)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'radial-gradient(ellipse at 50% 45%, rgba(255,155,75,0.14), rgba(0,0,0,0.92) 80%), linear-gradient(to top, rgba(0,0,0,0.92), transparent 36%)';

  const tag = el('div', 'tag', sc, '<span>历 史 余 响 · 沧 海 桑 田</span>');
  const title = el('div', 'big', sc, '西 山 朝 · 1771 — 1802');
  title.style.top = '265px'; title.style.fontSize = '88px'; title.style.letterSpacing = '18px'; title.style.color = '#fbe4b4';
  const sub1 = el('div', 'big subline', sc, '从西山红旗大破清军、郑七喋血江坪，到郑一嫂再掀南海狂澜');
  sub1.style.top = '408px'; sub1.style.fontSize = '29px'; sub1.style.letterSpacing = '5px';
  const sub2 = el('div', 'big subline', sc, '唯余北部湾的惊涛，还在回响那年春节大雾里的战象悲鸣');
  sub2.style.top = '468px'; sub2.style.fontSize = '27px'; sub2.style.letterSpacing = '7px'; sub2.style.color = '#ecc882';

  sc.update = (t) => {
    const u = t - 495.4, D = 21.7;
    bg.style.transform = `scale(${1.02 + u * 0.003}) translateX(${-u * 1.1}px)`;
    const f = sst(0.6, 1.8, u) * (1 - sst(D - 2.4, D - 0.4, u));
    tag.style.opacity = f;
    title.style.opacity = sst(1.1, 2.4, u) * (1 - sst(D - 2.4, D - 0.4, u));
    sub1.style.opacity = sst(2.2, 3.8, u) * (1 - sst(D - 2.4, D - 0.4, u));
    sub2.style.opacity = sst(6.2, 8.2, u) * (1 - sst(D - 2.4, D - 0.4, u));
    return {
      shake: 0, flash: 0,
      emb: 0.65 * (1 - sst(D - 4.0, D, u)),
      dust: 0.55 * (1 - sst(D - 4.0, D, u)),
      black: (1 - sst(0.0, 0.7, u)) * 0.85 + sst(D - 2.2, D - 0.15, u)
    };
  };
  SC.push(sc);
}

// Deterministic FX canvas: embers & dust
const fx = document.getElementById('fx').getContext('2d');
function drawFx(t, emb, dust, cold) {
  fx.clearRect(0, 0, 1920, 1080);
  fx.globalCompositeOperation = 'lighter';
  const nEmb = Math.floor(150 * emb);
  for (let i = 0; i < nEmb; i++) {
    const r1 = Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1);
    const r2 = Math.abs(Math.sin(i * 78.233) * 12345.678 % 1);
    const r3 = Math.abs(Math.sin(i * 3.17) * 9876.5 % 1);
    const life = 3 + r3 * 3;
    const age = ((t + r1 * life) % life) / life;
    const x = (r2 * 2200 - 140) + Math.sin(t * 0.8 + i) * 30 + age * 110;
    const y = 1100 - age * (680 + r1 * 480);
    const a = Math.sin(age * Math.PI) * (0.58 + 0.42 * Math.sin(t * 8.5 + i));
    const s = 1 + r3 * 2.4;
    fx.fillStyle = cold ? `rgba(165,200,255,${a * 0.65})` : `rgba(255,${(155 + r1 * 80) | 0},65,${a})`;
    fx.beginPath(); fx.arc(x, y, s, 0, 6.283); fx.fill();
    fx.fillStyle = cold ? `rgba(110,155,245,${a * 0.11})` : `rgba(255,140,40,${a * 0.14})`;
    fx.beginPath(); fx.arc(x, y, s * 4.8, 0, 6.283); fx.fill();
  }
  fx.globalCompositeOperation = 'source-over';
  const nDust = Math.floor(13 * dust);
  for (let i = 0; i < nDust; i++) {
    const r1 = Math.abs(Math.sin(i * 5.13) * 999.1 % 1);
    const r2 = Math.abs(Math.sin(i * 7.77) * 777.7 % 1);
    const x = ((r1 * 2400 + t * (28 + r2 * 45)) % 2400) - 240;
    const y = 560 + r2 * 500;
    const R = 210 + r1 * 290;
    const g = fx.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, cold ? 'rgba(130,150,180,0.09)' : 'rgba(205,165,115,0.11)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    fx.fillStyle = g;
    fx.fillRect(x - R, y - R, 2 * R, 2 * R);
  }
}

const gc = document.getElementById('grain'), gx = gc.getContext('2d');
const gim = gx.createImageData(1040, 1200);
let gSeed = 1337;
for (let i = 0; i < gim.data.length; i += 4) {
  gSeed = (gSeed * 16807) % 2147483647;
  const v = (gSeed / 2147483647) * 255;
  gim.data[i] = gim.data[i + 1] = gim.data[i + 2] = v;
  gim.data[i + 3] = 255;
}
gx.putImageData(gim, 0, 0);

const turbOff = document.getElementById('toff');
const flashEl = document.getElementById('flash');
const blackEl = document.getElementById('black');

window.renderFrame = function (t) {
  let st = { shake: 0, flash: 0, emb: 0, dust: 0, black: 0 };
  let any = false;
  for (const sc of SC) {
    const on = t >= sc.cfg.t0 && t < sc.cfg.t1;
    sc.style.display = on ? 'block' : 'none';
    if (on) {
      st = sc.update(t);
      any = true;
    }
  }
  if (!any) return false;

  turbOff.setAttribute('dx', (t * 36 % 2000).toFixed(1));
  turbOff.setAttribute('dy', (t * 22 % 2000).toFixed(1));
  const sx = Math.sin(t * 69) * (st.shake || 0);
  const sy = Math.cos(t * 57) * (st.shake || 0);
  stage.style.transform = `translate(${sx}px,${sy}px) scale(1.028)`;
  drawFx(t, st.emb || 0, st.dust || 0, st.cold);
  flashEl.style.opacity = clamp(st.flash || 0, 0, 1);
  flashEl.style.background = st.cold ? '#d8e9ff' : '#fff5dc';
  blackEl.style.opacity = clamp(st.black || 0, 0, 1);
  gc.style.transform = `translate(${(Math.sin(t * 89) * 48) | 0}px,${(Math.cos(t * 41) * 48) | 0}px)`;
  return true;
};

const bgUrls = [
  'img/bg_tayson_uprising.jpg', 'img/bg_tet_ngoc_hoi.jpg', 'img/bg_five_phoenix.jpg',
  'img/bg_five_phoenix_group.jpg', 'img/bg_pirate_fleet.jpg',
  'img/bg_tran_ninh_elephants.jpg', 'img/bg_jiangping_burn.jpg'
];
window.READY = false;
Promise.all([
  ...[...document.images].map(i => i.complete ? 1 : new Promise(r => { i.onload = i.onerror = r; })),
  ...bgUrls.map(u => new Promise(r => { const im = new Image(); im.onload = im.onerror = r; im.src = u; }))
]).then(() => { window.READY = true; });
