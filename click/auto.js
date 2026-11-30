// 사진 자동 보정 — 도면의 긴 직선들로 원근을 펴고(소실점), 용지·축척으로 대략 크기를 잡는다.
// 그다음 「치수 확인」으로 치수 1~2개를 찍고 「치수로 축척 맞추기」를 누르면 정확한 축척이 된다.
// 물량산출(검토 대시보드) 안에 넣어 쓸 때(?embed=1): 부모 화면에서 사진을 받고, 결과를 부모에게 돌려준다.
'use strict';
(function () {
  const PAPER = { A1: [841, 594], A2: [594, 420], A3: [420, 297], A4: [297, 210] };
  
  // ── 원근 자동 보정: 도면의 긴 직선(그리드·치수 보조선·벽선)을 찾아 두 방향의 소실점을 구하고,
  //    그 두 방향이 직각인 평면으로 편다. 도곽이 사진 밖으로 잘려도 된다.
  //    가로·세로 축척은 대략값 → 「치수 확인」 + 「치수로 축척 맞추기」로 맞춘다.
  function lineMask(img, max) {
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data, N = w * h, L = new Float32Array(N);
    for (let i = 0; i < N; i++) L[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
    const W1 = w + 1, I = new Float64Array(W1 * (h + 1));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += L[y * w + x]; I[(y + 1) * W1 + x + 1] = I[y * W1 + x + 1] + row; } }
    const r = Math.max(5, Math.round(Math.max(w, h) / 60)), M = new Uint8Array(N); let n = 0;
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const mean = (I[y1 * W1 + x1] - I[y0 * W1 + x1] - I[y1 * W1 + x0] + I[y0 * W1 + x0]) / ((x1 - x0) * (y1 - y0));
        if (L[y * w + x] < mean - 22) { M[y * w + x] = 1; n++; }
      }
    }
    return { M, w, h, k, n };
  }
  function houghLines(m) {
    const { M, w, h } = m, NT = 360, diag = Math.ceil(Math.hypot(w, h)), NR = diag * 2 + 1;
    const cs = new Float32Array(NT), sn = new Float32Array(NT);
    for (let t = 0; t < NT; t++) { const a = t * Math.PI / NT; cs[t] = Math.cos(a); sn[t] = Math.sin(a); }
    const acc = new Uint32Array(NT * NR);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (!M[y * w + x]) continue; for (let t = 0; t < NT; t++) acc[t * NR + Math.round(x * cs[t] + y * sn[t]) + diag]++; }
    const minV = Math.max(w, h) * 0.18, peaks = [];
    for (let t = 0; t < NT; t++) for (let r = 4; r < NR - 4; r++) {
      const v = acc[t * NR + r]; if (v < minV) continue; let ok = true;
      for (let dt = -3; dt <= 3 && ok; dt++) for (let dr = -4; dr <= 4; dr++) {
        if (!dt && !dr) continue; const tt = (t + dt + NT) % NT, q = acc[tt * NR + r + dr];
        if (q > v || (q === v && (dt < 0 || (dt === 0 && dr < 0)))) { ok = false; break; }
      }
      if (ok) peaks.push({ th: t * Math.PI / NT, rho: r - diag, v });
    }
    peaks.sort((a, b) => b.v - a.v);
    return peaks.slice(0, 120);
  }
  function eigMin3(A) { // 3x3 대칭행렬의 가장 작은 고유값 고유벡터 (야코비)
    const a = A.map(r => r.slice()), V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    for (let it = 0; it < 80; it++) {
      let p = 0, q = 1; if (Math.abs(a[0][2]) > Math.abs(a[p][q])) { p = 0; q = 2; } if (Math.abs(a[1][2]) > Math.abs(a[p][q])) { p = 1; q = 2; }
      if (Math.abs(a[p][q]) < 1e-15) break;
      const th = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]), c = Math.cos(th), s = Math.sin(th);
      for (let k = 0; k < 3; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
      for (let k = 0; k < 3; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < 3; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; }
    }
    let m = 0; for (let i = 1; i < 3; i++) if (a[i][i] < a[m][m]) m = i;
    return [V[0][m], V[1][m], V[2][m]];
  }
  const angD = (a, b) => { const d = Math.abs(a - b) % Math.PI; return Math.min(d, Math.PI - d); };
  // 사진px → 펴진 평면(축척 미정) 3x3 (행 우선 9칸). 실패하면 null
  function autoRectify(img) {
    const m = lineMask(img, 1000), peaks = houghLines(m);
    if (peaks.length < 6) return null;
    const hist = new Float64Array(360);
    peaks.forEach(p => { const b = Math.round(p.th / Math.PI * 360) % 360; for (let d = -4; d <= 4; d++) hist[(b + d + 360) % 360] += p.v * (1 - Math.abs(d) / 5); });
    let a1 = 0; for (let i = 1; i < 360; i++) if (hist[i] > hist[a1]) a1 = i;
    let a2 = -1; for (let i = 0; i < 360; i++) { const d = Math.min(Math.abs(i - a1), 360 - Math.abs(i - a1)); if (d < 90) continue; if (a2 < 0 || hist[i] > hist[a2]) a2 = i; }
    const t1 = a1 / 360 * Math.PI, t2 = a2 / 360 * Math.PI;
    const fam = t => peaks.filter(p => angD(p.th, t) < 8 * Math.PI / 180);
    const F1 = fam(t1), F2 = fam(t2); if (F1.length < 3 || F2.length < 3) return null;
    // 선마다 실제 점(±2px)에 맞춰 각도·위치를 정밀하게 다시 맞춤 (주성분 직선)
    const refine = (p) => {
      for (let pass = 0; pass < 2; pass++) {
        const c = Math.cos(p.th), sn = Math.sin(p.th), x0 = p.rho * c, y0 = p.rho * sn, D = Math.hypot(m.w, m.h), band = pass ? 1.2 : 2.2;
        let n = 0, mx = 0, my = 0; const P = [];
        for (let t = -D; t <= D; t += 0.7) for (let o = -band; o <= band; o += 0.7) {
          const x = Math.round(x0 - t * sn + o * c), y = Math.round(y0 + t * c + o * sn);
          if (x < 0 || y < 0 || x >= m.w || y >= m.h || !m.M[y * m.w + x]) continue; P.push(x, y);
        }
        if (P.length < 40) return null;
        for (let i = 0; i < P.length; i += 2) { mx += P[i]; my += P[i + 1]; n++; } mx /= n; my /= n;
        let sxx = 0, syy = 0, sxy = 0; for (let i = 0; i < P.length; i += 2) { const dx = P[i] - mx, dy = P[i + 1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
        const th = 0.5 * Math.atan2(2 * sxy, sxx - syy) + Math.PI / 2; // 법선 각도
        let nth = ((th % Math.PI) + Math.PI) % Math.PI; const rho = mx * Math.cos(nth) + my * Math.sin(nth);
        p = { th: nth, rho, v: n };
      }
      return p;
    };
    const R1 = F1.map(refine).filter(Boolean), R2 = F2.map(refine).filter(Boolean);
    if (R1.length < 3 || R2.length < 3) return null;
    F1.length = 0; R1.forEach(p => F1.push(p)); F2.length = 0; R2.forEach(p => F2.push(p));
    const cx = m.w / 2, cy = m.h / 2, sc = Math.max(m.w, m.h) / 2;
    const vp = F => {
      const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      F.forEach(p => { const l = [Math.cos(p.th) * sc, Math.sin(p.th) * sc, Math.cos(p.th) * cx + Math.sin(p.th) * cy - p.rho]; const n2 = l[0] * l[0] + l[1] * l[1] + l[2] * l[2]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) A[i][j] += p.v * l[i] * l[j] / n2; });
      return eigMin3(A);
    };
    // 겉도는 선(종이 끝·겹친 종이·휜 가장자리)을 빼고 서로 맞는 선들로만 소실점 (RANSAC → 최소제곱)
    const robust = (F) => {
      const L = F.map(p => { const c = Math.cos(p.th), sn = Math.sin(p.th), t = c * cx + sn * cy - p.rho; return { p, h: [c, sn, -p.rho], q: [cx - t * c, cy - t * sn], d: [-sn, c] }; });
      const err = (l, v) => { // 선 방향과 (선 위 점 → 소실점) 방향의 각도 차
        let dx, dy; if (Math.abs(v[2]) < 1e-9 * Math.hypot(v[0], v[1])) { dx = v[0]; dy = v[1]; } else { dx = v[0] / v[2] - l.q[0]; dy = v[1] / v[2] - l.q[1]; }
        const a = Math.abs(Math.atan2(l.d[0] * dy - l.d[1] * dx, l.d[0] * dx + l.d[1] * dy)); return Math.min(a, Math.PI - a);
      };
      const tol = 0.4 * Math.PI / 180; let best = null, bestS = -1;
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
        const a = L[i].h, b = L[j].h; const v = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        let sc2 = 0; for (const l of L) if (err(l, v) < tol) sc2 += l.p.v;
        if (sc2 > bestS) { bestS = sc2; best = v; }
      }
      const inl = best ? F.filter((p, i) => err(L[i], best) < tol * 1.5) : F;
      return { v: vp(inl.length >= 3 ? inl : F), n: inl.length };
    };
    const r1 = robust(F1), r2 = robust(F2), v1 = r1.v, v2 = r2.v;
    F1.length = Math.min(F1.length, r1.n); F2.length = Math.min(F2.length, r2.n);
    let l = [v1[1] * v2[2] - v1[2] * v2[1], v1[2] * v2[0] - v1[0] * v2[2], v1[0] * v2[1] - v1[1] * v2[0]];
    if (Math.abs(l[2]) < 1e-12) return null; l = l.map(x => x / l[2]);
    if (Math.hypot(l[0], l[1]) > 0.9) return null; // 소실선이 사진 안을 지나면 이상
    const Hp = [1, 0, 0, 0, 1, 0, l[0], l[1], 1];
    const ap3 = (H, v) => [H[0] * v[0] + H[1] * v[1] + H[2] * v[2], H[3] * v[0] + H[4] * v[1] + H[5] * v[2], H[6] * v[0] + H[7] * v[1] + H[8] * v[2]];
    let d1 = ap3(Hp, v1), d2 = ap3(Hp, v2); d1 = [d1[0], d1[1]]; d2 = [d2[0], d2[1]];
    if (Math.abs(d2[0]) / Math.hypot(d2[0], d2[1]) > Math.abs(d1[0]) / Math.hypot(d1[0], d1[1])) [d1, d2] = [d2, d1]; // 가로에 가까운 쪽 = X
    if (d1[0] < 0) d1 = [-d1[0], -d1[1]]; if (d2[1] < 0) d2 = [-d2[0], -d2[1]];
    const n1 = Math.hypot(d1[0], d1[1]), n2 = Math.hypot(d2[0], d2[1]); d1 = [d1[0] / n1, d1[1] / n1]; d2 = [d2[0] / n2, d2[1] / n2];
    const det = d1[0] * d2[1] - d2[0] * d1[1]; if (Math.abs(det) < 0.3) return null;
    const Ai = [d2[1] / det, -d2[0] / det, -d1[1] / det, d1[0] / det];
    const k = m.k, Nm = [k / sc, 0, -cx / sc, 0, k / sc, -cy / sc, 0, 0, 1];
    const mul = (A, B) => { const R = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R.push(A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]); return R; };
    const H = mul([Ai[0], Ai[1], 0, Ai[2], Ai[3], 0, 0, 0, 1], mul(Hp, Nm));
    return { H, lines: [F1.length, F2.length], angles: [a1 / 2, a2 / 2] };
  }

  const Auto = {
    run(quiet) {
      if (!S.img) return alert('먼저 그림을 여세요.');
      const R = autoRectify(S.img);
      if (!R) { if (!quiet) alert('사진에서 도면 직선을 충분히 못 찾았어요.\n「사각형 4점」으로 치수를 아는 사각형 네 모서리를 직접 눌러 주세요.'); setTool('ref4'); return false; }
      // 대략 축척: 사진 폭 ≈ 용지 긴 변 × 도면 축척
      const H = R.H, ap = p => { const w = H[6] * p[0] + H[7] * p[1] + H[8]; return [(H[0] * p[0] + H[1] * p[1] + H[2]) / w, (H[3] * p[0] + H[4] * p[1] + H[5]) / w]; };
      const W = S.img.naturalWidth, Hh = S.img.naturalHeight;
      const g = []; for (const fy of [0.2, 0.5, 0.8]) for (const fx of [0.2, 0.5, 0.8]) g.push([W * fx, Hh * fy]);
      const pl = g.map(ap), span = Math.hypot(pl[2][0] - pl[0][0], pl[2][1] - pl[0][1]) / 0.6;
      const pap = PAPER[$('#autoPaper').value] || PAPER.A3, mm = Math.max(pap[0], pap[1]) * (+$('#autoScale').value || 300);
      const f = mm / span, x0 = pl[0][0] * f, y0 = pl[0][1] * f;
      S.pairs = g.map((p, i) => ({ img: p, plan: [pl[i][0] * f - x0, pl[i][1] * f - y0] })); S.scaleRef = null; S.checks = [];
      updateTransform(); if (S.H) setView('plan');
      $('#autoMsg').innerHTML = '✓ 도면 직선 ' + (R.lines[0] + R.lines[1]) + '개로 원근을 폈어요. 크기는 <b>' + $('#autoPaper').value + ' · 1/' + $('#autoScale').value + '</b> 기준 대략값<br>→ <b>치수 확인</b>으로 가로·세로 치수 1개씩 찍고 <b>치수로 축척 맞추기</b>';
      setTool('check'); return true;
    },
    rotate() { // 펴진 도면을 90° 돌림 (글자가 옆으로 누워 있을 때)
      if (!S.pairs.length) return alert('먼저 자동 보정을 하세요.');
      const R = p => [-p[1], p[0]];
      pushUndo();
      S.pairs = S.pairs.map(p => ({ img: p.img, plan: R(p.plan) }));
      S.shapes.forEach(s => { s.pts = s.pts.map(R); });
      S.checks = S.checks.map(c => ({ ...c, a: R(c.a), b: R(c.b) }));
      updateTransform(); refresh(); if (S.H) setView('plan');
    },
    fitScale() { // 치수 확인 값으로 가로·세로 축척을 맞춤
      if (!S.checks.length) { setTool('check'); return alert('먼저 「치수 확인」으로 치수선 양 끝을 누르고 도면 길이를 넣어 주세요 (가로 1개 + 세로 1개면 가장 정확).'); }
      const hx = [], hy = [], hb = [];
      for (const c of S.checks) { const dx = Math.abs(c.b[0] - c.a[0]), dy = Math.abs(c.b[1] - c.a[1]), f = c.mm / c.meas; if (dx > dy * 3) hx.push(f); else if (dy > dx * 3) hy.push(f); else hb.push(f); }
      const avg = a => a.reduce((s, v) => s + v, 0) / a.length;
      const sx = hx.length ? avg(hx) : hb.length ? avg(hb) : avg(hy), sy = hy.length ? avg(hy) : hb.length ? avg(hb) : sx;
      const f = p => [p[0] * sx, p[1] * sy];
      pushUndo();
      S.pairs = S.pairs.map(p => ({ img: p.img, plan: f(p.plan) }));
      S.shapes.forEach(s => { s.pts = s.pts.map(f); });
      S.checks = S.checks.map(c => { const a = f(c.a), b = f(c.b); return { a, b, mm: c.mm, meas: Math.hypot(b[0] - a[0], b[1] - a[1]) }; });
      updateTransform(); refresh(); if (S.H) setView('plan');
      $('#autoMsg').innerHTML = '✓ 축척을 맞췄어요 (가로 ×' + sx.toFixed(3) + ', 세로 ×' + sy.toFixed(3) + ')' + (hx.length && hy.length ? '' : '<br><span class="small">가로·세로 치수를 하나씩 더 찍으면 더 정확해요</span>');
      setTool('poly');
    },
    autoRectify, houghLines, lineMask,
  };
  window.Auto = Auto;

  // ── 물량산출(대시보드) 안에서 쓸 때
  const EMBED = /[?&]embed=1/.test(location.search);
  Auto.embed = EMBED;
  if (EMBED) {
    document.body.classList.add('embed');
    window.addEventListener('message', (e) => {
      if (e.origin !== location.origin || !e.data) return;
      if (e.data.type === 'tk-load') loadImage(e.data.dataURL, e.data.name);
    });
    Auto.send = function () {
      const out = rows.map(r => ({ group: r.group || '', name: r.name, cat: r.cat, A: r.A, L: r.L, excluded: S.excluded.includes(r.group || '') }));
      if (!out.length) return alert('아직 그린 영역이 없어요.');
      const probs = App.gateProblems();
      if (probs.length) return alert('검증이 끝나야 보낼 수 있어요:\n\n· ' + probs.join('\n· '));
      parent.postMessage({ type: 'tk-rows', name: S.imgName, rows: out }, location.origin);
    };
    parent.postMessage({ type: 'tk-ready' }, location.origin);
  }
})();
