// 옥상 클릭 산출 — 화면
'use strict';
const $ = (q) => document.querySelector(q);
const C = window.RoofCore;

const CATS = {
  roof_shingle: { label: '지붕재 - 싱글', color: '#dc2626' },
  roof_metal: { label: '지붕재 - 금속기와', color: '#ea580c' },
  slab: { label: '슬라브(옥상 바닥)', color: '#0284c7' },
  drain: { label: '배수로 (면으로 그림)', color: '#2563eb' },
  tower: { label: '옥탑', color: '#16a34a' },
  shelter: { label: '대피소', color: '#ca8a04' },
  parapet: { label: '파라펫', color: '#9333ea' },
  outer: { label: '외곽 (검산용)', color: '#475569' },
  strip: { label: '띠 (처마·홈통 — 지붕재에서만 뺌)', color: '#94a3b8' },
  deduct: { label: '공제 (빼기만)', color: '#6b7280' },
};
const HINT = {
  none: '① 도면 그림을 여세요.',
  pan: '선택·이동: 영역을 눌러 선택 · 빈 곳 드래그 = 화면 이동 · 휠 = 확대 · 선택한 영역의 꼭짓점은 끌어서 옮김',
  ref4: '사각형 4점: 치수를 아는 사각형(예: 동 외곽, 그리드)의 모서리를 좌상 → 우상 → 우하 → 좌하 순서로 누르세요.',
  refpt: '기준점 추가: 위치를 아는 점을 누르고 도면 좌표(X,Y mm)를 입력. 4점 이상이면 원근 보정이 더 정확해집니다.',
  scale2: '2점 축척: 치수선 양 끝을 누르고 실제 길이(mm)를 입력. 원근은 보정하지 않습니다 (CAD 스캔·정면 사진용).',
  poly: '다각형: 꼭짓점을 차례로 누르고 더블클릭 또는 Enter로 끝. D = 길이 입력, Backspace = 점 취소.',
  rect: '사각형: 마주 보는 두 모서리를 누르세요.',
  band: '배수로 띠: 배수로 중심선을 따라 누르고 Enter → 폭(mm) 입력. 옥탑을 지나는 부분은 자동으로 끊깁니다.',
  check: '치수 확인: 치수선 양 끝을 누르고 도면에 적힌 길이를 입력하면 축척 오차를 보여 줍니다.',
  move: '복사해서 옮기기: 먼저 영역을 선택(선택·이동 도구)한 뒤, 기준점 → 목표점을 누르세요.',
  mirror: '대칭 복사: 먼저 영역을 선택한 뒤, 대칭축의 두 점을 누르세요.',
};

const S = {
  img: null, imgName: '', imgData: null,
  pairs: [], scaleRef: null, H: null, Hi: null,
  rect: null, // {canvas, X0, Y0, r}
  view: 'photo', cam: { photo: { k: 1, x: 0, y: 0 }, plan: { k: 1, x: 0, y: 0 } },
  shapes: [], nextId: 1, sel: null, tool: 'none', tmp: [], mouse: null, undo: [], checks: [], excluded: [], cores: {},
  drag: null,
};
const cv = $('#cv'), ctx = cv.getContext('2d');

// ── 좌표
const W2S = (p) => { const c = S.cam[S.view]; return [p[0] * c.k + c.x, p[1] * c.k + c.y]; };
const S2W = (p) => { const c = S.cam[S.view]; return [(p[0] - c.x) / c.k, (p[1] - c.y) / c.k]; };
const planToImg = (p) => C.apply(S.H, p);
const imgToPlan = (p) => C.apply(S.Hi, p);
// 도형은 항상 도면 좌표(mm)로 저장. 사진 보기에서는 변환해서 그림
const toView = (p) => S.view === 'plan' ? p : planToImg(p);
const fromView = (p) => S.view === 'plan' ? p : imgToPlan(p);
// 화면 1px이 도면 몇 mm인지 (마우스 위치 기준)
function mmPerPx() { const m = S.mouse || [100, 100]; const a = fromView(S2W(m)), b = fromView(S2W([m[0] + 1, m[1]])); return Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; }

function resize() { const r = cv.getBoundingClientRect(); cv.width = r.width * devicePixelRatio; cv.height = r.height * devicePixelRatio; ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0); draw(); }
window.addEventListener('resize', resize);
new ResizeObserver(() => { const had = cv.width; resize(); if (!had || S._autoFit) fit(); }).observe($('#stage'));

// ── 그림 열기
$('#fileImg').onchange = (e) => { const f = e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => loadImage(rd.result, f.name); rd.readAsDataURL(f); e.target.value = ''; };
function loadImage(src, name, after) {
  const im = new Image();
  im.onload = () => {
    S.img = im; S.imgName = name; S.imgData = src;
    if (!after) { S.pairs = []; S.scaleRef = null; S.H = S.Hi = null; S.rect = null; S.shapes = []; S.sel = null; S.checks = []; S.view = 'photo'; }
    S._autoFit = true; resize(); fit(); setTool('ref4'); refresh(); if (after) after();
    else if (window.Auto) setTimeout(() => window.Auto.run(true), 0); // 사진 열면 도곽 자동 보정
  };
  im.src = src;
}

// ── 기준 (원근·축척)
function updateTransform() {
  try {
    if (S.pairs.length >= 4) { S.H = C.fitHomography(S.pairs); S.scaleRef = null; }
    else if (S.scaleRef) S.H = C.scaleOnly(S.scaleRef.p1, S.scaleRef.p2, S.scaleRef.mm);
    else { S.H = S.Hi = null; S.rect = null; refreshRefInfo(); return; }
    S.Hi = C.inv3(S.H);
    buildRect();
    if (S.view === 'photo' && S.shapes.length === 0) setView('plan');
  } catch (e) { alert('기준점 계산 실패: ' + e.message); }
  refreshRefInfo();
}
function refreshRefInfo() {
  const el = $('#refInfo'); el.className = 'info';
  if (!S.H) { el.innerHTML = S.pairs.length ? `기준점 ${S.pairs.length}개 (4개 이상 필요)` : '기준 없음'; return; }
  let h = '';
  if (S.pairs.length >= 4) {
    const r = C.residuals(S.H, S.pairs), rms = Math.sqrt(r.reduce((s, v) => s + v * v, 0) / r.length);
    h = `원근 보정: 기준점 ${S.pairs.length}개<br>기준점 오차 rms <b>${rms.toFixed(0)} mm</b>` + (S.pairs.length === 4 ? '<br><span class="small">4점은 오차가 항상 0 → 점을 더 넣거나 치수 확인으로 검산</span>' : '');
    if (rms > 150) el.className = 'info warn';
  } else h = `2점 축척: ${S.scaleRef.mm.toLocaleString()} mm`;
  if (S.checks.length) {
    h += '<br>치수 확인:';
    for (const c of S.checks) { const e = (c.meas - c.mm) / c.mm * 100; h += `<br>· ${c.mm.toLocaleString()} → ${c.meas.toFixed(0)} (${e >= 0 ? '+' : ''}${e.toFixed(1)}%)`; if (Math.abs(e) > 2) el.className = 'info warn'; }
  }
  el.innerHTML = h;
}
function buildRect() {
  // 사진 네 모서리를 도면으로 → 범위 (너무 크면 기준점 범위의 1.6배로 자름)
  const w = S.img.naturalWidth, h = S.img.naturalHeight;
  let pts = [[0, 0], [w, 0], [w, h], [0, h]].map(imgToPlan).filter(p => isFinite(p[0]) && isFinite(p[1]));
  const refPlan = S.pairs.length >= 4 ? S.pairs.map(p => p.plan) : [[0, 0], C.apply(S.Hi, S.scaleRef.p2)];
  const rx = refPlan.map(p => p[0]), ry = refPlan.map(p => p[1]);
  const cx0 = Math.min(...rx), cx1 = Math.max(...rx), cy0 = Math.min(...ry), cy1 = Math.max(...ry), span = Math.max(cx1 - cx0, cy1 - cy0, 1);
  const lim = [cx0 - span * 0.8, cy0 - span * 0.8, cx1 + span * 0.8, cy1 + span * 0.8];
  let X0 = Math.max(lim[0], Math.min(...pts.map(p => p[0]))), X1 = Math.min(lim[2], Math.max(...pts.map(p => p[0])));
  let Y0 = Math.max(lim[1], Math.min(...pts.map(p => p[1]))), Y1 = Math.min(lim[3], Math.max(...pts.map(p => p[1])));
  const r = Math.max(X1 - X0, Y1 - Y0) / 2600; // mm/px
  const ow = Math.max(1, Math.round((X1 - X0) / r)), oh = Math.max(1, Math.round((Y1 - Y0) / r));
  const src = document.createElement('canvas'); src.width = w; src.height = h; const sctx = src.getContext('2d'); sctx.drawImage(S.img, 0, 0);
  const sd = sctx.getImageData(0, 0, w, h).data;
  const out = document.createElement('canvas'); out.width = ow; out.height = oh; const octx = out.getContext('2d');
  const od = octx.createImageData(ow, oh), o = od.data, H = S.H;
  for (let j = 0; j < oh; j++) {
    const Y = Y0 + (j + 0.5) * r;
    for (let i = 0; i < ow; i++) {
      const X = X0 + (i + 0.5) * r, ww = H[6] * X + H[7] * Y + H[8];
      const x = Math.round((H[0] * X + H[1] * Y + H[2]) / ww), y = Math.round((H[3] * X + H[4] * Y + H[5]) / ww), k = (j * ow + i) * 4;
      if (x >= 0 && y >= 0 && x < w && y < h) { const s = (y * w + x) * 4; o[k] = sd[s]; o[k + 1] = sd[s + 1]; o[k + 2] = sd[s + 2]; o[k + 3] = 255; }
      else { o[k] = o[k + 1] = o[k + 2] = 230; o[k + 3] = 255; }
    }
  }
  octx.putImageData(od, 0, 0);
  S.rect = { canvas: out, X0, Y0, r };
  if (S.enh) S.enh.plan = null; // 펴진 도면이 바뀌면 진하게 그림도 다시
}

// ── 진하게 (흐린 청사진·그림자): 종이 바탕 밝기를 흐린 바탕으로 나눠 없애고 선만 진하게. 보기 전용 — 좌표·면적은 그대로
const ENH_CURVE = [[0, 0], [0.6, 0.12], [0.88, 0.62], [0.97, 1], [1.5, 1]];
function enhanceCanvas(src, w, h) {
  const a = document.createElement('canvas'); a.width = w; a.height = h; const ag = a.getContext('2d'); ag.drawImage(src, 0, 0, w, h);
  // 바탕: 1/24로 줄였다가 흐리게 다시 키움 (선은 사라지고 그림자·바램만 남음)
  const sw = Math.max(8, Math.round(w / 24)), sh = Math.max(8, Math.round(h / 24));
  const sm = document.createElement('canvas'); sm.width = sw; sm.height = sh; const smg = sm.getContext('2d'); smg.imageSmoothingQuality = 'high'; smg.drawImage(a, 0, 0, sw, sh);
  const bg = document.createElement('canvas'); bg.width = w; bg.height = h; const bgg = bg.getContext('2d'); bgg.filter = 'blur(' + Math.max(2, Math.round(w / 400)) + 'px)'; bgg.imageSmoothingQuality = 'high'; bgg.drawImage(sm, 0, 0, w, h);
  const id = ag.getImageData(0, 0, w, h), d = id.data, b = bgg.getImageData(0, 0, w, h).data;
  const lut = new Uint8ClampedArray(1501); // t = 화소/바탕 (0~1.5)
  for (let i = 0; i <= 1500; i++) { const t = i / 1000; let k = 1; while (k < ENH_CURVE.length - 1 && ENH_CURVE[k][0] < t) k++; const [x0, y0] = ENH_CURVE[k - 1], [x1, y1] = ENH_CURVE[k]; lut[i] = 255 * (y0 + (y1 - y0) * Math.min(1, Math.max(0, (t - x0) / (x1 - x0)))); }
  for (let i = 0; i < d.length; i += 4) {
    const L = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11, B = b[i] * 0.3 + b[i + 1] * 0.59 + b[i + 2] * 0.11 + 1;
    const v = lut[Math.min(1500, Math.round(L / B * 1000))]; d[i] = d[i + 1] = d[i + 2] = v;
  }
  ag.putImageData(id, 0, 0); return a;
}
function enhSrc(which) {
  S.enh = S.enh || {};
  if (which === 'photo') { if (!S.enh.photo || S.enh.photoOf !== S.img) { S.enh.photo = enhanceCanvas(S.img, S.img.naturalWidth, S.img.naturalHeight); S.enh.photoOf = S.img; } return S.enh.photo; }
  if (!S.enh.plan) S.enh.plan = enhanceCanvas(S.rect.canvas, S.rect.canvas.width, S.rect.canvas.height); return S.enh.plan;
}
function toggleEnh() {
  if (!S.img) return; S.enhOn = !S.enhOn; $('#btnEnh').classList.toggle('on', S.enhOn);
  if (S.enhOn) { $('#btnEnh').textContent = '진하게 만드는 중…'; setTimeout(() => { try { draw(); } finally { $('#btnEnh').textContent = '진하게 (흐린 도면)'; } }, 20); } else draw();
}

// ── 보기
function setView(v) {
  if (v === 'plan' && !S.rect) { alert('먼저 ② 축척·원근을 잡으세요.'); return; }
  S.view = v; $('#btnPlan').classList.toggle('on', v === 'plan'); $('#btnPhoto').classList.toggle('on', v === 'photo'); fit();
}
function fit() {
  if (!S.img) return draw();
  const r = cv.getBoundingClientRect();
  let x0, y0, w, h;
  if (S.view === 'plan' && S.rect) { x0 = S.rect.X0; y0 = S.rect.Y0; w = S.rect.canvas.width * S.rect.r; h = S.rect.canvas.height * S.rect.r; }
  else { x0 = 0; y0 = 0; w = S.img.naturalWidth; h = S.img.naturalHeight; }
  const k = Math.min(r.width / w, r.height / h) * 0.95;
  S.cam[S.view] = { k, x: (r.width - w * k) / 2 - x0 * k, y: (r.height - h * k) / 2 - y0 * k };
  draw();
}

// ── 도구
function setTool(t) {
  S.tool = t; S.tmp = [];
  document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  $('#hint').textContent = HINT[t] || '';
  draw();
}
document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => {
  const t = b.dataset.tool;
  if (!S.img) return alert('먼저 그림을 여세요.');
  if (['poly', 'rect', 'band', 'move', 'mirror', 'check'].includes(t) && !S.H) return alert('먼저 ② 축척·원근을 잡으세요.');
  if (['move', 'mirror'].includes(t) && !S.sel) return alert('먼저 선택·이동 도구로 영역을 선택하세요.');
  if (['ref4', 'refpt', 'scale2'].includes(t) && S.view !== 'photo') setView('photo');
  setTool(t);
});
const catSel = $('#cat');
for (const [k, v] of Object.entries(CATS)) { const o = document.createElement('option'); o.value = k; o.textContent = v.label; catSel.appendChild(o); }

// ── 붙기 (도면 좌표에서)
function snap(pw, shift) {
  let p = [...pw];
  const prev = S.tmp.length ? S.tmp[S.tmp.length - 1] : null;
  const ortho = $('#ortho').checked !== !!shift;
  // 꼭짓점 붙기 (화면 10px)
  if ($('#snapV').checked) {
    let best = null, bd = 10;
    const cand = [...S.shapes.flatMap(s => s.pts), ...S.tmp];
    for (const q of cand) { const a = W2S(toView(q)), b = W2S(toView(p)); const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (d < bd) { bd = d; best = q; } }
    if (best) return [...best];
  }
  let lockX = false, lockY = false;
  if (ortho && prev && ['poly', 'band'].includes(S.tool)) {
    if (Math.abs(p[0] - prev[0]) > Math.abs(p[1] - prev[1])) { p[1] = prev[1]; lockY = true; } else { p[0] = prev[0]; lockX = true; }
    // 직각선 위에서도 다른 꼭짓점의 X 또는 Y에 맞춤
    if ($('#snapV').checked) {
      const tol = 8 * mmPerPx();
      for (const q of S.shapes.flatMap(s => s.pts)) {
        if (lockY && Math.abs(q[0] - p[0]) < tol) { p[0] = q[0]; lockX = true; break; }
        if (lockX && !lockY && Math.abs(q[1] - p[1]) < tol) { p[1] = q[1]; lockY = true; break; }
      }
    }
  }
  const g = +$('#grid').value;
  if (g > 0) { if (!lockY) p[1] = Math.round(p[1] / g) * g; if (!lockX) p[0] = Math.round(p[0] / g) * g; }
  return p;
}

// ── 마우스
let down = null;
cv.addEventListener('mousedown', (e) => {
  const sp = [e.offsetX, e.offsetY];
  S._autoFit = false;
  down = { sp, cam: { ...S.cam[S.view] }, moved: false, button: e.button };
  if (e.button !== 0 || !S.img) return;
  if (S.tool === 'pan' && S.sel && S.H) { // 꼭짓점 끌기
    const s = S.shapes.find(x => x.id === S.sel);
    if (s) for (let i = 0; i < s.pts.length; i++) { const q = W2S(toView(s.pts[i])); if (Math.hypot(q[0] - sp[0], q[1] - sp[1]) < 8) { pushUndo(); S.drag = { s, i }; return; } }
  }
});
cv.addEventListener('mousemove', (e) => {
  const sp = [e.offsetX, e.offsetY];
  S.mouse = sp;
  if (down) {
    const dx = sp[0] - down.sp[0], dy = sp[1] - down.sp[1];
    if (Math.hypot(dx, dy) > 3) down.moved = true;
    if (S.drag) { S.drag.s.pts[S.drag.i] = snapFree(fromView(S2W(sp))); refresh(); return; }
    if (down.button === 1 || down.button === 2 || (S.tool === 'pan' || S.tool === 'none') && down.moved) { const c = S.cam[S.view]; c.x = down.cam.x + dx; c.y = down.cam.y + dy; }
  }
  const w = S2W(sp);
  let t = S.view === 'photo' ? `사진 ${w[0].toFixed(0)}, ${w[1].toFixed(0)} px` : '';
  if (S.H) { const p = S.view === 'plan' ? w : imgToPlan(w); t += `  도면 X ${p[0].toFixed(0)}  Y ${p[1].toFixed(0)} mm`; }
  $('#coord').textContent = t;
  draw();
});
function snapFree(p) { const g = +$('#grid').value; return g > 0 ? [Math.round(p[0] / g) * g, Math.round(p[1] / g) * g] : p; }
window.addEventListener('mouseup', (e) => {
  if (!down) return;
  const wasMoved = down.moved, sp = [e.offsetX, e.offsetY], btn = down.button; down = null;
  if (S.drag) { S.drag = null; refresh(); return; }
  if (btn !== 0 || wasMoved || e.target !== cv) return;
  click(sp, e.shiftKey);
});
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('wheel', (e) => {
  e.preventDefault(); const c = S.cam[S.view], f = e.deltaY < 0 ? 1.2 : 1 / 1.2;
  c.x = e.offsetX - (e.offsetX - c.x) * f; c.y = e.offsetY - (e.offsetY - c.y) * f; c.k *= f; draw();
}, { passive: false });
cv.addEventListener('dblclick', () => finish());

function askNum(msg, def) { const v = prompt(msg, def ?? ''); if (v === null) return null; const n = +String(v).replace(/,/g, ''); return isFinite(n) && n > 0 ? n : (alert('숫자를 입력하세요'), null); }

function click(sp, shift) {
  if (!S.img) return;
  const w = S2W(sp);
  switch (S.tool) {
    case 'ref4': {
      S.tmp.push(w);
      if (S.tmp.length === 4) {
        const v = prompt('이 사각형의 실제 크기 "가로, 세로" (mm)\n예: 38720, 10500', '');
        if (v) {
          const [a, b] = v.split(/[ ,x×*]+/).map(s => +s.replace(/,/g, ''));
          if (a > 0 && b > 0) {
            const base = S.pairs.length ? prompt('이미 기준점이 있습니다. 이 사각형 좌상 모서리의 도면 좌표 "X, Y" (mm)', '0, 0') : '0, 0';
            const [ox, oy] = (base || '0,0').split(/[ ,]+/).map(Number);
            const P = [[ox, oy], [ox + a, oy], [ox + a, oy + b], [ox, oy + b]];
            S.tmp.forEach((p, i) => S.pairs.push({ img: p, plan: P[i] }));
            updateTransform();
          }
        }
        S.tmp = []; setTool(S.H ? 'poly' : 'ref4');
      }
      break;
    }
    case 'refpt': {
      const v = prompt('이 점의 도면 좌표 "X, Y" (mm)', '');
      if (v) { const [x, y] = v.split(/[ ,]+/).map(s => +s); if (isFinite(x) && isFinite(y)) { S.pairs.push({ img: w, plan: [x, y] }); updateTransform(); } }
      break;
    }
    case 'scale2': {
      S.tmp.push(w);
      if (S.tmp.length === 2) { const mm = askNum('두 점 사이 실제 길이 (mm)'); if (mm) { S.pairs = []; S.scaleRef = { p1: S.tmp[0], p2: S.tmp[1], mm }; updateTransform(); } S.tmp = []; if (S.H) setTool('poly'); }
      break;
    }
    case 'poly': case 'band': S.tmp.push(snap(fromView(w), shift)); break;
    case 'rect': {
      S.tmp.push(snap(fromView(w), shift));
      if (S.tmp.length === 2) { const [a, b] = S.tmp; addShape({ kind: 'poly', cat: catSel.value, pts: [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]] }); S.tmp = []; }
      break;
    }
    case 'check': {
      S.tmp.push(fromView(w));
      if (S.tmp.length === 2) { const mm = askNum('도면에 적힌 길이 (mm)'); if (mm) { const [a, b] = S.tmp; S.checks.push({ a, b, mm, meas: Math.hypot(b[0] - a[0], b[1] - a[1]) }); refreshRefInfo(); } S.tmp = []; }
      break;
    }
    case 'move': {
      S.tmp.push(snap(fromView(w), shift));
      if (S.tmp.length === 2) { const s = S.shapes.find(x => x.id === S.sel), [a, b] = S.tmp, dx = b[0] - a[0], dy = b[1] - a[1]; addShape({ ...s, name: s.name + ' 복사', pts: s.pts.map(p => [p[0] + dx, p[1] + dy]) }); S.tmp = []; setTool('pan'); }
      break;
    }
    case 'mirror': {
      S.tmp.push(snap(fromView(w), shift));
      if (S.tmp.length === 2) {
        const s = S.shapes.find(x => x.id === S.sel), [a, b] = S.tmp, ux = b[0] - a[0], uy = b[1] - a[1], L2 = ux * ux + uy * uy;
        if (L2 > 0) { const m = (p) => { const t = ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / L2, fx = a[0] + ux * t, fy = a[1] + uy * t; return [2 * fx - p[0], 2 * fy - p[1]]; }; addShape({ ...s, name: s.name + ' 대칭', pts: s.pts.map(m).reverse() }); }
        S.tmp = []; setTool('pan');
      }
      break;
    }
    case 'pan': case 'none': select(w); break;
  }
  draw();
}
function select(w) {
  if (!S.H) return;
  const p = fromView(w); let hit = null;
  for (const s of [...S.shapes].reverse()) {
    if (s.kind === 'poly' && C.inside(p, s.pts)) { hit = s; break; }
    if (s.kind === 'band') for (let i = 0; i < s.pts.length - 1; i++) { if (distSeg(p, s.pts[i], s.pts[i + 1]) < Math.max(s.width / 2, 8 * mmPerPx())) { hit = s; break; } }
    if (hit) break;
  }
  S.sel = hit ? hit.id : null; refresh();
}
function distSeg(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy; let t = L2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t); }

function finish() {
  if (S.tool === 'poly' && S.tmp.length >= 3) { addShape({ kind: 'poly', cat: catSel.value, pts: dedupe(S.tmp) }); S.tmp = []; }
  else if (S.tool === 'band' && S.tmp.length >= 2) {
    const wv = askNum('배수로 폭 (mm)\n예: 홈통 300 · 처마띠 600 · 원주형 800 · 송파형 1500', S.lastBandW || 600);
    if (wv) { S.lastBandW = wv; addShape({ kind: 'band', cat: catSel.value === 'strip' ? 'strip' : 'drain', width: wv, pts: dedupe(S.tmp) }); }
    S.tmp = [];
  }
  draw();
}
const dedupe = (pts) => pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1);

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.key === 'Escape') { S.tmp = []; draw(); }
  else if (e.key === 'Enter') finish();
  else if (e.key === 'Backspace') { S.tmp.pop(); draw(); e.preventDefault(); }
  else if (e.key === 'Delete') delSel();
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') undo();
  else if (e.key.toLowerCase() === 'd' && ['poly', 'band'].includes(S.tool) && S.tmp.length && S.mouse) {
    const prev = S.tmp[S.tmp.length - 1], m = fromView(S2W(S.mouse));
    let dx = m[0] - prev[0], dy = m[1] - prev[1];
    if ($('#ortho').checked !== e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    const L = Math.hypot(dx, dy); if (!L) return;
    const mm = askNum('다음 점까지 길이 (mm) — 지금 마우스 방향으로'); if (!mm) return;
    S.tmp.push([prev[0] + dx / L * mm, prev[1] + dy / L * mm]); draw();
  }
});

// ── 도형 관리
function pushUndo() { S.undo.push(JSON.stringify({ shapes: S.shapes, nextId: S.nextId })); if (S.undo.length > 100) S.undo.shift(); }
function undo() { const u = S.undo.pop(); if (!u) return; const o = JSON.parse(u); S.shapes = o.shapes; S.nextId = o.nextId; S.sel = null; refresh(); }
function addShape(s) {
  pushUndo();
  const id = S.nextId++;
  const n = S.shapes.filter(x => x.cat === s.cat).length + 1;
  const shp = { ...s, id, group: s.group ?? $('#grp').value.trim(), name: s.name && s.name !== '' ? s.name : `${CATS[s.cat].label.split(' ')[0]} ${n}` };
  if (!shp.review && $('#reviewMode') && $('#reviewMode').checked) { const m = prompt('무엇을 확인해야 하나요? (예: 계단실 옥탑인지)', '확인 필요'); shp.review = (m && m.trim()) || '확인 필요'; }
  S.shapes.push(shp);
  S.sel = id; refresh();
}
function delSel() { if (!S.sel) return; pushUndo(); S.shapes = S.shapes.filter(s => s.id !== S.sel); S.sel = null; refresh(); }

// ── 결과
let rows = [], reviewRows = [];
function refresh() {
  const live = S.shapes.filter(s => !s.review), opt = { autoSubtract: $('#autoSub').checked };
  rows = S.H ? C.compute(live, opt) : [];
  reviewRows = S.H ? S.shapes.filter(s => s.review).map(s => ({ ...C.compute([...live.filter(x => (x.group || '') === (s.group || '')), s], opt).find(r => r.id === s.id), memo: s.review })) : [];
  refreshGroups();
  const byCat = {};
  for (const r of rows) { if (S.excluded.includes(r.group)) continue; const b = byCat[r.cat] ||= { A: 0, L: 0, n: 0 }; b.A += r.A; b.L += r.L; b.n++; }
  let h = '<table><tr><th>분류</th><th>A ㎡</th><th>L m</th><th>평</th><th>내역서 수량</th></tr>';
  for (const [k, v] of Object.entries(CATS)) {
    const b = byCat[k]; if (!b) continue;
    const f = C.FORMULA[k];
    h += `<tr><td><span class="sw" style="background:${v.color}"></span>${v.label} (${b.n})</td><td>${b.A.toFixed(2)}</td><td>${b.L.toFixed(2)}</td><td>${(b.A / C.PYEONG).toFixed(2)}</td><td title="${f ? f.label : ''}">${f ? f.f(b.A, b.L).toFixed(2) : '-'}</td></tr>`;
  }
  $('#totals').innerHTML = h + '</table><div class="small">내역서 수량: 싱글 (A+L×0.1)×1.05 · 금속기와 A×1.05 · 슬라브 A+L×0.1 · 옥탑·배수로 A+L×0.15</div>';
  // 검산
  const chk = $('#check');
  if (byCat.outer) {
    const parts = ['roof_shingle', 'roof_metal', 'slab', 'drain', 'tower', 'shelter', 'parapet'].reduce((s, k) => s + (byCat[k]?.A || 0), 0);
    const d = (parts - byCat.outer.A) / byCat.outer.A * 100;
    chk.className = 'info ' + (Math.abs(d) > 1 ? 'bad' : '');
    chk.innerHTML = `검산: 나눈 영역 합 ${parts.toFixed(2)} ㎡ / 외곽 ${byCat.outer.A.toFixed(2)} ㎡ → <b>${d >= 0 ? '+' : ''}${d.toFixed(1)}%</b>` + (Math.abs(d) > 1 ? '<br>빠진 곳이나 겹친 곳이 있습니다.' : ' (맞음)');
  } else { chk.className = 'info'; chk.innerHTML = '검산하려면 분류 "외곽 (검산용)"으로 동 전체 외곽을 하나 그리세요.'; }
  // 같은 크기 경고 (같은 이름 앞부분, 다른 넓이)
  let lh = '<table><tr><th>이름</th><th>동</th><th>분류</th><th>A ㎡</th><th>L m</th><th></th></tr>';
  for (const r of rows) {
    const s = S.shapes.find(x => x.id === r.id);
    lh += `<tr class="${r.id === S.sel ? 'sel' : ''}" onclick="App.selectId(${r.id})"><td><span class="nm" onclick="event.stopPropagation();App.rename(${r.id})">${esc(r.name)}</span><div class="small">${esc(r.note || '')}</div></td><td><span class="nm" onclick="event.stopPropagation();App.regroup(${r.id})">${esc(r.group || '-')}</span></td>
      <td><select onclick="event.stopPropagation()" onchange="App.setCat(${r.id},this.value)" >${Object.entries(CATS).filter(([k]) => s.kind !== 'band' || ['drain', 'strip'].includes(k)).map(([k, v]) => `<option value="${k}" ${k === r.cat ? 'selected' : ''}>${v.label}</option>`).join('')}</select></td>
      <td>${r.A.toFixed(2)}</td><td>${r.L.toFixed(2)}</td><td style="white-space:nowrap"><button class="x q" title="확인 필요로 돌리기" onclick="event.stopPropagation();App.markReview(${r.id})">?</button><button class="x" onclick="event.stopPropagation();App.del(${r.id})">✕</button></td></tr>`;
  }
  $('#list').innerHTML = rows.length ? lh + '</table>' : '<div class="small">아직 영역이 없습니다.</div>';
  renderReview(); renderGate();
  draw();
}

// ── 검증 (내보내기 전 꼭 통과)
// 1) 축척 기준  2) 치수 확인 2개 이상, 모두 ±1% 안  3) 확인 필요 영역이 남아 있으면 안 됨
// 4) 옥탑을 그린 동은 코어(계단실) 개수를 넣고, 그린 옥탑 수와 같아야 함
const GATE_TOL = 1;
function gateProblems() {
  const p = [];
  if (!S.H) { p.push('축척·원근 기준이 없어요'); return p; }
  if (S.checks.length < 2) p.push('치수 확인이 ' + S.checks.length + '개예요 — 가로·세로 전체 치수 등 2개 이상 재 주세요');
  for (const c of S.checks) { const e = (c.meas - c.mm) / c.mm * 100; if (Math.abs(e) > GATE_TOL) p.push('치수 확인 ' + c.mm.toLocaleString() + 'mm가 ' + (e >= 0 ? '+' : '') + e.toFixed(1) + '% 어긋나요 (±' + GATE_TOL + '% 안이어야 함)'); }
  if (reviewRows.length) p.push('확인 필요 영역 ' + reviewRows.length + '개 — 넣을지 뺄지 정해 주세요');
  const groups = [...new Set(S.shapes.filter(s => !s.review).map(s => s.group || ''))].filter(g => !S.excluded.includes(g));
  for (const g of groups) {
    const nT = S.shapes.filter(s => (s.group || '') === g && s.cat === 'tower' && !s.review).length;
    const has = S.cores[g] != null;
    if (nT && !has) p.push((g || '(동 없음)') + ': 코어(계단실) 개수를 넣어 주세요 (그린 옥탑 ' + nT + '개)');
    else if (has && S.cores[g] !== nT) p.push((g || '(동 없음)') + ': 코어 ' + S.cores[g] + '개인데 옥탑은 ' + nT + '개 그렸어요 — ' + (nT < S.cores[g] ? '빠진 옥탑이 없는지 확인' : '겹치거나 잘못 그린 옥탑이 없는지 확인'));
  }
  return p;
}
function renderGate() {
  const el = $('#gate'); if (!el) return;
  const p = gateProblems();
  el.className = 'info ' + (p.length ? 'bad' : 'ok');
  el.innerHTML = p.length ? '<b>⛔ 아직 내보낼 수 없어요</b><br>· ' + p.map(esc).join('<br>· ') : '<b>✅ 검증 통과</b> — 치수 검산 ' + S.checks.length + '개 ±' + GATE_TOL + '% 안 · 확인 필요 없음 · 코어·옥탑 수 일치';
}
function renderReview() {
  const el = $('#review'); if (!el) return;
  if (!reviewRows.length) { el.innerHTML = '<div class="small">없음 — 애매한 칸은 지우지 말고 <b>?</b> 를 눌러 여기로 보내 주세요</div>'; return; }
  el.innerHTML = '<table><tr><th>이름</th><th>동</th><th>A ㎡</th><th>확인할 것</th><th></th></tr>' + reviewRows.map(r => '<tr onclick="App.selectId(' + r.id + ')"><td>' + esc(r.name) + '<div class="small">' + esc(CATS[r.cat].label) + '</div></td><td>' + esc(r.group || '-') + '</td><td>' + r.A.toFixed(2) + '</td><td class="small" style="text-align:left">' + esc(r.memo) + '</td><td style="white-space:nowrap"><button class="mini ok" onclick="event.stopPropagation();App.confirmReview(' + r.id + ')">넣기</button><button class="mini" onclick="event.stopPropagation();App.del(' + r.id + ')">빼기</button></td></tr>').join('') + '</table>';
}
function refreshGroups() {
  const groups = [...new Set(S.shapes.map(s => s.group || ''))];
  const el = $('#groups'); if (!el) return;
  if (groups.length <= 1 && !groups[0]) { el.innerHTML = '<div class="small">동 이름을 넣고 그리면 동별로 묶입니다.</div>'; return; }
  el.innerHTML = groups.map(g => {
    const A = rows.filter(r => r.group === g && !['outer', 'strip', 'deduct'].includes(r.cat));
    const sum = (c) => A.filter(r => r.cat === c).reduce((s, r) => s + r.A, 0);
    const parts = Object.keys(CATS).filter(c => !['outer', 'strip', 'deduct'].includes(c)).map(c => [c, sum(c)]).filter(([, v]) => v > 0).map(([c, v]) => `${CATS[c].label.split(' ')[0]} ${v.toFixed(2)}`).join(' · ');
    const gq = g.replace(/'/g, "\\'"), nT = S.shapes.filter(s => (s.group || '') === g && s.cat === 'tower' && !s.review).length;
    return `<label><input type="checkbox" ${S.excluded.includes(g) ? '' : 'checked'} onchange="App.toggleGroup('${gq}', this.checked)"> <b>${esc(g || '(동 없음)')}</b> <span class="small">${parts}</span></label><div class="cores">코어(계단실) <input type="number" min="0" step="1" value="${S.cores[g] ?? ''}" placeholder="?" onchange="App.setCores('${gq}', this.value)"> 개 · 그린 옥탑 <b>${nT}</b>개</div>`;
  }).join('');
}
const esc = (s) => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
$('#autoSub').onchange = refresh;
$('#showLabels').onchange = draw; $('#alpha').oninput = draw;

// ── 그리기
function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
function draw() {
  const r = cv.getBoundingClientRect();
  ctx.clearRect(0, 0, r.width, r.height);
  if (!S.img) return;
  const c = S.cam[S.view];
  if (S.view === 'photo') ctx.drawImage(S.enhOn ? enhSrc('photo') : S.img, c.x, c.y, S.img.naturalWidth * c.k, S.img.naturalHeight * c.k);
  else if (S.rect) { const R = S.rect; ctx.imageSmoothingEnabled = c.k * R.r < 2; ctx.drawImage(S.enhOn ? enhSrc('plan') : R.canvas,R.X0 * c.k + c.x, R.Y0 * c.k + c.y, R.canvas.width * R.r * c.k, R.canvas.height * R.r * c.k); }
  const alpha = +$('#alpha').value;
  if (S.H) {
    const order = ['outer', 'slab', 'roof_shingle', 'roof_metal', 'shelter', 'parapet', 'drain', 'deduct', 'tower'];
    const shapes = [...S.shapes].sort((a, b) => order.indexOf(a.cat) - order.indexOf(b.cat));
    for (const s of shapes) {
      const col = CATS[s.cat].color, sel = s.id === S.sel;
      if (s.kind === 'poly') {
        path(s.pts, true);
        ctx.fillStyle = hexA(col, s.cat === 'outer' ? 0.04 : alpha); ctx.fill();
        ctx.strokeStyle = s.review ? '#f59e0b' : col; ctx.lineWidth = sel ? 3 : (s.review ? 2.5 : 1.5); ctx.setLineDash(s.review ? [8, 5] : s.cat === 'outer' ? [6, 4] : []); ctx.stroke(); ctx.setLineDash([]);
        if (s.review) { const q = W2S(toView(centroid(s.pts))); ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.arc(q[0], q[1] - 26, 11, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = 'bold 15px Malgun Gothic'; ctx.textAlign = 'center'; ctx.fillText('?', q[0], q[1] - 21); }
      } else {
        const pieces = C.bandPieces(s.pts, s.width, S.shapes.filter(t => t.cat === 'tower' && t.kind === 'poly' && (t.group || '') === (s.group || '')).map(t => t.pts));
        for (const pc of pieces) for (const rc of C.bandRects(pc, s.width)) { path(rc, true); ctx.fillStyle = hexA(col, Math.min(0.85, alpha + 0.3)); ctx.fill(); }
        path(s.pts, false); ctx.strokeStyle = col; ctx.lineWidth = sel ? 3 : 1; ctx.setLineDash([4, 3]); ctx.stroke(); ctx.setLineDash([]);
      }
      if (sel) for (const p of s.pts) { const q = W2S(toView(p)); ctx.fillStyle = '#fff'; ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.fillRect(q[0] - 4, q[1] - 4, 8, 8); ctx.strokeRect(q[0] - 4, q[1] - 4, 8, 8); }
    }
    if ($('#showLabels').checked) for (const rw of [...rows, ...reviewRows]) {
      const s = S.shapes.find(x => x.id === rw.id); if (!s) continue;
      const cpt = s.kind === 'poly' ? centroid(s.pts) : [(s.pts[0][0] + s.pts[1][0]) / 2, (s.pts[0][1] + s.pts[1][1]) / 2];
      const q = W2S(toView(cpt));
      ctx.font = 'bold 12px Malgun Gothic'; ctx.textAlign = 'center';
      const t1 = rw.name, t2 = `A ${rw.A.toFixed(2)} · L ${rw.L.toFixed(2)}`;
      const w = Math.max(ctx.measureText(t1).width, ctx.measureText(t2).width) + 8;
      ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(q[0] - w / 2, q[1] - 15, w, 31);
      ctx.fillStyle = CATS[s.cat].color; ctx.fillText(t1, q[0], q[1] - 2); ctx.fillText(t2, q[0], q[1] + 12);
    }
    // 치수 확인 선
    for (const ck of S.checks) { const a = W2S(toView(ck.a)), b = W2S(toView(ck.b)); ctx.strokeStyle = '#be185d'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); }
  }
  // 기준점
  if (S.view === 'photo') for (const p of S.pairs) { const q = W2S(p.img); ctx.strokeStyle = '#be185d'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(q[0], q[1], 7, 0, 7); ctx.stroke(); ctx.fillStyle = '#be185d'; ctx.font = '11px Malgun Gothic'; ctx.textAlign = 'left'; ctx.fillText(`${p.plan[0]},${p.plan[1]}`, q[0] + 9, q[1] - 6); }
  if (S.view === 'photo' && S.scaleRef) { const a = W2S(S.scaleRef.p1), b = W2S(S.scaleRef.p2); ctx.strokeStyle = '#be185d'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); }
  // 그리는 중
  if (S.tmp.length) {
    const raw = ['ref4', 'scale2'].includes(S.tool);
    const pts = S.tmp.map(p => W2S(raw ? p : toView(p)));
    let m = S.mouse;
    if (m && !raw && ['poly', 'band', 'rect', 'move', 'mirror'].includes(S.tool)) m = W2S(toView(snap(fromView(S2W(m)), false)));
    ctx.strokeStyle = '#db2777'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(...pts[0]); pts.slice(1).forEach(p => ctx.lineTo(...p));
    if (m) { if (S.tool === 'rect') { const a = pts[0]; ctx.lineTo(m[0], a[1]); ctx.lineTo(m[0], m[1]); ctx.lineTo(a[0], m[1]); ctx.closePath(); } else ctx.lineTo(...m); }
    ctx.stroke();
    for (const p of pts) { ctx.fillStyle = '#db2777'; ctx.fillRect(p[0] - 3, p[1] - 3, 6, 6); }
    if (m && !raw && S.H && S.tmp.length) { const a = S.tmp[S.tmp.length - 1], b = fromView(S2W(m)); const L = Math.hypot(b[0] - a[0], b[1] - a[1]); ctx.fillStyle = '#831843'; ctx.font = 'bold 12px Malgun Gothic'; ctx.textAlign = 'left'; ctx.fillText(`${L.toFixed(0)} mm`, m[0] + 10, m[1] + 16); }
  }
}
function path(pts, close) { ctx.beginPath(); pts.forEach((p, i) => { const q = W2S(toView(p)); i ? ctx.lineTo(...q) : ctx.moveTo(...q); }); if (close) ctx.closePath(); }
function centroid(P) { let a = 0, x = 0, y = 0; for (let i = 0; i < P.length; i++) { const [x1, y1] = P[i], [x2, y2] = P[(i + 1) % P.length], f = x1 * y2 - x2 * y1; a += f; x += (x1 + x2) * f; y += (y1 + y2) * f; } return a ? [x / (3 * a), y / (3 * a)] : P[0]; }

// ── 저장·내보내기
function download(name, data, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
const baseName = () => (S.imgName || '옥상').replace(/\.[^.]+$/, '');
function saveJSON() { download(baseName() + '_산출.json', JSON.stringify({ v: 1, imgName: S.imgName, img: S.imgData, pairs: S.pairs, scaleRef: S.scaleRef, shapes: S.shapes, nextId: S.nextId, checks: S.checks, excluded: S.excluded, cores: S.cores }), 'application/json'); }
$('#fileJson').onchange = (e) => {
  const f = e.target.files[0]; if (!f) return; const rd = new FileReader();
  rd.onload = () => { const o = JSON.parse(rd.result); loadImage(o.img, o.imgName, () => { Object.assign(S, { pairs: o.pairs || [], scaleRef: o.scaleRef, shapes: o.shapes || [], nextId: o.nextId || 1, checks: o.checks || [], excluded: o.excluded || [], cores: o.cores || {}, sel: null }); updateTransform(); if (S.rect) setView('plan'); refresh(); setTool('pan'); }); };
  rd.readAsText(f); e.target.value = '';
};
function exportCSV() {
  const probs = gateProblems();
  if (probs.length && !confirm('검증이 끝나지 않았어요:\n\n· ' + probs.join('\n· ') + '\n\n그래도 저장할까요? (파일에 "미검증"으로 표시돼요)')) return;
  const lines = [['동', '이름', '분류', '산출대상', 'A(㎡)', 'L(m)', '평', '메모'].join(',')];
  for (const r of rows) lines.push([r.group || '', r.name, CATS[r.cat].label, S.excluded.includes(r.group) ? '제외' : 'O', r.A.toFixed(2), r.L.toFixed(2), (r.A / C.PYEONG).toFixed(2), (r.note || '').replace(/,/g, ' ')].join(','));
  for (const r of reviewRows) lines.push([r.group || '', r.name, CATS[r.cat].label, '확인필요', r.A.toFixed(2), r.L.toFixed(2), (r.A / C.PYEONG).toFixed(2), ('확인 필요: ' + r.memo).replace(/,/g, ' ')].join(','));
  if (probs.length) lines.push(['', '※ 미검증', '', '제외', '', '', '', probs.join(' / ').replace(/,/g, ' ')].join(','));
  download(baseName() + '_산출.csv', '﻿' + lines.join('\r\n'), 'text/csv');
}
function exportPNG() { cv.toBlob(b => download(baseName() + '_산출.png', b, 'image/png')); }

window.App = {
  setView, fit, undo, delSel, saveJSON, exportCSV, exportPNG, toggleEnh,
  clearRefs() { S.pairs = []; S.scaleRef = null; S.checks = []; updateTransform(); setView('photo'); setTool('ref4'); },
  selectId(id) { S.sel = id; refresh(); },
  rename(id) { const s = S.shapes.find(x => x.id === id); const v = prompt('이름', s.name); if (v) { pushUndo(); s.name = v; refresh(); } },
  setCat(id, c) { const s = S.shapes.find(x => x.id === id); pushUndo(); s.cat = c; refresh(); },
  del(id) { S.sel = id; delSel(); },
  _state: S, loadImage, gateProblems: () => gateProblems(),
  markReview(id) { const s = S.shapes.find(x => x.id === id); const m = prompt('무엇을 확인해야 하나요?', s.review || '확인 필요'); if (m === null) return; pushUndo(); s.review = m.trim() || '확인 필요'; refresh(); },
  confirmReview(id) { const s = S.shapes.find(x => x.id === id); pushUndo(); delete s.review; refresh(); },
  setCores(g, v) { if (v === '' || v == null) delete S.cores[g]; else S.cores[g] = Math.max(0, Math.round(+v)); refresh(); },
  toggleGroup(g, on) { S.excluded = S.excluded.filter(x => x !== g); if (!on) S.excluded.push(g); refresh(); },
  regroup(id) { const s = S.shapes.find(x => x.id === id); const v = prompt('동 이름 (예: 208동 1·2·3라인)', s.group || ''); if (v !== null) { pushUndo(); s.group = v.trim(); refresh(); } },
};
resize(); setTool('none'); refresh();
