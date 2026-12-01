// 옥상 클릭 산출 — 계산 핵심 (브라우저·node 공용, 좌표 단위 mm, y는 아래쪽이 +)
(function (root) {
  'use strict';

  // ── 3x3 행렬
  const mul3 = (A, B) => { const C = new Array(9).fill(0); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) C[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j]; return C; };
  function inv3(m) {
    const [a, b, c, d, e, f, g, h, i] = m;
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-18) throw new Error('행렬을 뒤집을 수 없음');
    return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map(v => v / det);
  }
  const apply = (H, p) => { const w = H[6] * p[0] + H[7] * p[1] + H[8]; return [(H[0] * p[0] + H[1] * p[1] + H[2]) / w, (H[3] * p[0] + H[4] * p[1] + H[5]) / w]; };

  function normT(pts) { // 평균 0, 평균거리 √2 로 옮기는 행렬
    const n = pts.length, mx = pts.reduce((s, p) => s + p[0], 0) / n, my = pts.reduce((s, p) => s + p[1], 0) / n;
    const d = pts.reduce((s, p) => s + Math.hypot(p[0] - mx, p[1] - my), 0) / n || 1;
    const k = Math.SQRT2 / d;
    return [k, 0, -k * mx, 0, k, -k * my, 0, 0, 1];
  }
  function solveLin(M, v) { // 가우스 소거 (부분 피벗)
    const n = v.length, A = M.map((r, i) => [...r, v[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      if (Math.abs(A[c][c]) < 1e-14) throw new Error('기준점이 한 줄에 있거나 부족함');
      for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
    }
    return A.map((r, i) => r[n] / r[i]);
  }
  // 도면(mm) → 사진(px) 원근 변환. pairs: [{img:[x,y], plan:[X,Y]}] 4개 이상 (많으면 최소제곱)
  function fitHomography(pairs) {
    if (pairs.length < 4) throw new Error('기준점이 4개 이상 필요');
    const Ti = normT(pairs.map(p => p.img)), Tp = normT(pairs.map(p => p.plan));
    const N = Array.from({ length: 8 }, () => new Array(8).fill(0)), b = new Array(8).fill(0);
    for (const pr of pairs) {
      const [X, Y] = apply(Tp, pr.plan), [x, y] = apply(Ti, pr.img);
      for (const [row, rhs] of [[[X, Y, 1, 0, 0, 0, -X * x, -Y * x], x], [[0, 0, 0, X, Y, 1, -X * y, -Y * y], y]]) {
        for (let i = 0; i < 8; i++) { b[i] += row[i] * rhs; for (let j = 0; j < 8; j++) N[i][j] += row[i] * row[j]; }
      }
    }
    const h = solveLin(N, b);
    const Hn = [...h, 1];
    const H = mul3(inv3(Ti), mul3(Hn, Tp));
    const s = H[8]; return H.map(v => v / s);
  }
  // 2점 + 실제 길이 → 축척만 (회전·원근 없음). 도면 원점 = 첫 점
  function scaleOnly(p1, p2, mm) {
    const px = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const k = px / mm; // px per mm
    return [k, 0, p1[0], 0, k, p1[1], 0, 0, 1];
  }
  // 기준점 오차 (mm): 사진 점을 도면으로 되돌려 입력값과 비교
  function residuals(H, pairs) {
    const Hi = inv3(H);
    return pairs.map(p => { const q = apply(Hi, p.img); return Math.hypot(q[0] - p.plan[0], q[1] - p.plan[1]); });
  }

  // ── 다각형
  const area = (P) => { let s = 0; for (let i = 0; i < P.length; i++) { const [x1, y1] = P[i], [x2, y2] = P[(i + 1) % P.length]; s += x1 * y2 - x2 * y1; } return s / 2; };
  const absArea = (P) => Math.abs(area(P));
  const perim = (P, closed = true) => { let s = 0; const n = P.length; for (let i = 0; i < (closed ? n : n - 1); i++) { const a = P[i], b = P[(i + 1) % n]; s += Math.hypot(b[0] - a[0], b[1] - a[1]); } return s; };
  function inside(p, P) {
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [xi, yi] = P[i], [xj, yj] = P[j];
      if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  function isConvex(P) {
    let sgn = 0;
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], c = P[(i + 2) % P.length];
      const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(cr) < 1e-9) continue;
      const s = Math.sign(cr); if (sgn && s !== sgn) return false; sgn = s;
    }
    return true;
  }
  // Sutherland–Hodgman: subject(아무 모양) ∩ clip(볼록) → 겹친 넓이가 정확
  function clipConvex(subject, clip) {
    const ccw = area(clip) > 0; let out = subject;
    for (let i = 0; i < clip.length && out.length; i++) {
      const A = clip[i], B = clip[(i + 1) % clip.length];
      const side = (p) => { const c = (B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0]); return ccw ? c : -c; };
      const inp = out; out = [];
      for (let j = 0; j < inp.length; j++) {
        const P = inp[j], Q = inp[(j + 1) % inp.length], sp = side(P), sq = side(Q);
        if (sp >= 0) out.push(P);
        if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); }
      }
    }
    return out;
  }
  function overlapArea(A, B) { // mm²
    if (isConvex(B)) return absArea(clipConvex(A, B));
    if (isConvex(A)) return absArea(clipConvex(B, A));
    // 둘 다 오목: 격자 표본 (약 600×600)
    const xs = B.map(p => p[0]), ys = B.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const st = Math.max((x1 - x0), (y1 - y0)) / 600 || 1; let n = 0;
    for (let x = x0 + st / 2; x < x1; x += st) for (let y = y0 + st / 2; y < y1; y += st) if (inside([x, y], B) && inside([x, y], A)) n++;
    return n * st * st;
  }

  // ── 배수로 띠: 중심선(꺾은선) + 폭. 옥탑 안을 지나는 부분은 자동으로 끊음
  function bandPieces(line, width, cutters = []) {
    const pieces = []; let cur = null;
    const segHits = (a, b, P) => { const ts = []; for (let i = 0; i < P.length; i++) { const c = P[i], d = P[(i + 1) % P.length]; const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]]; const den = r[0] * s[1] - r[1] * s[0]; if (Math.abs(den) < 1e-12) continue; const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den; if (t > 1e-9 && t < 1 - 1e-9 && u >= 0 && u <= 1) ts.push(t); } return ts; };
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i], b = line[i + 1];
      const ts = [0, 1, ...cutters.flatMap(P => segHits(a, b, P))].sort((x, y) => x - y);
      for (let k = 0; k < ts.length - 1; k++) {
        const t0 = ts[k], t1 = ts[k + 1]; if (t1 - t0 < 1e-9) continue;
        const pt = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const mid = pt((t0 + t1) / 2), blocked = cutters.some(P => inside(mid, P));
        if (blocked) { if (cur) { pieces.push(cur); cur = null; } continue; }
        const p0 = pt(t0), p1 = pt(t1);
        if (cur && Math.hypot(cur[cur.length - 1][0] - p0[0], cur[cur.length - 1][1] - p0[1]) < 1e-6) cur.push(p1); else { if (cur) pieces.push(cur); cur = [p0, p1]; }
      }
    }
    if (cur) pieces.push(cur);
    return pieces.map(pl => ({ line: pl, len: perim(pl, false) }));
  }
  // 띠를 사각형 조각들로 (빼기 계산·그리기용)
  function bandRects(piece, width) {
    const out = [], h = width / 2;
    for (let i = 0; i < piece.line.length - 1; i++) {
      const [a, b] = [piece.line[i], piece.line[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-9) continue;
      const nx = -(b[1] - a[1]) / L * h, ny = (b[0] - a[0]) / L * h;
      out.push([[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]]);
    }
    return out;
  }

  // ── 산출: shapes = [{id,name,cat,kind:'poly'|'band', pts, width}]
  const SUBTRACT_FROM = ['roof_shingle', 'roof_metal', 'slab'];
  function compute(shapes, opt = {}) {
    const { autoSubtract = true } = opt;
    const towers = shapes.filter(s => s.cat === 'tower' && s.kind === 'poly');
    const rows = [];
    const bandGeo = new Map();
    for (const s of shapes.filter(s => s.kind === 'band')) {
      const pieces = bandPieces(s.pts, s.width, towers.filter(t => (t.group || '') === (s.group || '')).map(t => t.pts));
      bandGeo.set(s.id, pieces);
    }
    for (const s of shapes) {
      if (s.kind === 'band') {
        const pieces = bandGeo.get(s.id);
        const len = pieces.reduce((t, p) => t + p.len, 0);
        rows.push({ id: s.id, name: s.name, cat: s.cat, group: s.group || '', A: len * s.width / 1e6, L: pieces.reduce((t, p) => t + 2 * (p.len + s.width), 0) / 1e3, len: len / 1e3, pieces: pieces.length, note: `폭 ${s.width}mm, 조각 ${pieces.length}개` });
        continue;
      }
      let A = absArea(s.pts), L = perim(s.pts), notes = [];
      if (autoSubtract && SUBTRACT_FROM.includes(s.cat)) {
        let sub = 0;
        for (const o of shapes) {
          if (o === s) continue;
          if ((o.group || '') !== (s.group || '')) continue; // 다른 동 도형은 빼지 않음
          if (o.noSub) continue; // noSub: 겹쳐도 빼지 않음 (예: 옥탑은 3.7폭으로 그리되 지붕재는 코어 2.8폭만 뺄 때)
          if (o.kind === 'poly' && ['tower', 'shelter', 'drain', 'strip', 'parapet', 'deduct'].includes(o.cat)) {
            const ov = overlapArea(s.pts, o.pts); if (ov < 1) continue;
            sub += ov;
            if (o.pts.every(p => inside(p, s.pts)) && !['drain', 'strip'].includes(o.cat)) L += perim(o.pts); // 완전히 안에 든 구멍 둘레는 더함
          }
          if (o.kind === 'band') for (const pc of bandGeo.get(o.id)) for (const r of bandRects(pc, o.width)) sub += overlapArea(s.pts, r);
        }
        if (sub > 0) { A -= sub; notes.push(`겹친 ${(sub / 1e6).toFixed(2)}㎡ 뺌`); }
      }
      rows.push({ id: s.id, name: s.name, cat: s.cat, group: s.group || '', A: A / 1e6, L: L / 1e3, note: notes.join(', ') });
    }
    return rows;
  }

  // 내역서 산식 (README STEP 2 기본값)
  const FORMULA = {
    roof_shingle: { label: '(A+L×0.1)×1.05', f: (A, L) => (A + L * 0.1) * 1.05 },
    roof_metal: { label: 'A×1.05', f: (A) => A * 1.05 },
    slab: { label: 'A+L×0.1', f: (A, L) => A + L * 0.1 },
    tower: { label: 'A+L×0.15', f: (A, L) => A + L * 0.15 },
    drain: { label: 'A+L×0.15', f: (A, L) => A + L * 0.15 },
  };
  const PYEONG = 3.305785;

  const api = { fitHomography, scaleOnly, residuals, apply, inv3, area, absArea, perim, inside, isConvex, clipConvex, overlapArea, bandPieces, bandRects, compute, FORMULA, PYEONG };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RoofCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
