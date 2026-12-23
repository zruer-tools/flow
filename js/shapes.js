/* 流程图 · 手绘形状几何（原生 SVG 路径，确定性轻微抖动） */
(function () {
  'use strict';
  const F = window.Flow;
  const f = function (n) { return Math.round(n * 10) / 10; };

  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return function () {
      s ^= s << 13; s >>>= 0;
      s ^= s >> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  }

  /* 手绘圆角矩形：四边轻微外凸，圆角用小二次曲线 */
  function roughRoundRect(w, h, r, seed, amp) {
    const rnd = rng(seed);
    const a = amp == null ? 1.6 : amp;
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    const j = function () { return (rnd() * 2 - 1) * a * 0.45; };
    function edge(px, py, qx, qy, nx, ny) {
      const len = Math.hypot(qx - px, qy - py);
      if (len < 1) return 'L ' + f(qx) + ' ' + f(qy);
      const off = (0.35 + rnd() * 0.65) * a;
      const mx = (px + qx) / 2 + nx * off;
      const my = (py + qy) / 2 + ny * off;
      const cx = 2 * mx - (px + qx) / 2;
      const cy = 2 * my - (py + qy) / 2;
      return 'Q ' + f(cx) + ' ' + f(cy) + ' ' + f(qx) + ' ' + f(qy);
    }
    let d = 'M ' + f(rr) + ' 0';
    d += ' ' + edge(rr, 0, w - rr, 0, 0, -1);
    d += ' Q ' + f(w + j() * 0.25) + ' ' + f(0 + j() * 0.25) + ' ' + f(w) + ' ' + f(rr);
    d += ' ' + edge(w, rr, w, h - rr, 1, 0);
    d += ' Q ' + f(w + j() * 0.25) + ' ' + f(h + j() * 0.25) + ' ' + f(w - rr) + ' ' + f(h);
    d += ' ' + edge(w - rr, h, rr, h, 0, 1);
    d += ' Q ' + f(0 + j() * 0.25) + ' ' + f(h + j() * 0.25) + ' ' + f(0) + ' ' + f(h - rr);
    d += ' ' + edge(0, h - rr, 0, rr, -1, 0);
    d += ' Q ' + f(0 + j() * 0.25) + ' ' + f(0 + j() * 0.25) + ' ' + f(rr) + ' 0 Z';
    return d;
  }

  /* 手绘圆角矩形（顶部或左侧单侧圆角的标题条） */
  function bandPath(w, h, r, side) {
    if (side === 'top') {
      return 'M 0 ' + f(h) + ' L 0 ' + f(r) +
        ' Q 0 0 ' + f(r) + ' 0 L ' + f(w - r) + ' 0 Q ' + f(w) + ' 0 ' + f(w) + ' ' + f(r) +
        ' L ' + f(w) + ' ' + f(h) + ' Z';
    }
    if (side === 'left') {
      return 'M ' + f(r) + ' 0 L ' + f(w) + ' 0 L ' + f(w) + ' ' + f(h) + ' L ' + f(r) + ' ' + f(h) +
        ' Q 0 ' + f(h) + ' 0 ' + f(h - r) + ' L 0 ' + f(r) + ' Q 0 0 ' + f(r) + ' 0 Z';
    }
    return '';
  }

  function roughDiamond(w, h, seed, amp) {
    const rnd = rng(seed);
    const a = amp == null ? 1.7 : amp;
    const j = function () { return (rnd() * 2 - 1) * a * 0.5; };
    const top = [w / 2 + j(), j() * 0.6];
    const right = [w + j() * 0.3, h / 2 + j()];
    const bottom = [w / 2 + j(), h + j() * 0.6];
    const left = [j() * 0.3, h / 2 + j()];
    function side(pa, pb, nx, ny) {
      const off = (0.4 + rnd() * 0.7) * a;
      const mx = (pa[0] + pb[0]) / 2 + nx * off;
      const my = (pa[1] + pb[1]) / 2 + ny * off;
      const cx = 2 * mx - (pa[0] + pb[0]) / 2;
      const cy = 2 * my - (pa[1] + pb[1]) / 2;
      return 'Q ' + f(cx) + ' ' + f(cy) + ' ' + f(pb[0]) + ' ' + f(pb[1]);
    }
    return 'M ' + f(top[0]) + ' ' + f(top[1]) +
      ' ' + side(top, right, 0.62, -0.62) +
      ' ' + side(right, bottom, 0.62, 0.62) +
      ' ' + side(bottom, left, -0.62, 0.62) +
      ' ' + side(left, top, -0.62, -0.62) + ' Z';
  }

  function roughParallelogram(w, h, s, seed, amp) {
    const rnd = rng(seed);
    const a = amp == null ? 1.4 : amp;
    const sk = Math.min(s, w * 0.3);
    function line(px, py, qx, qy, nx, ny) {
      const off = (0.3 + rnd() * 0.7) * a;
      const mx = (px + qx) / 2 + nx * off;
      const my = (py + qy) / 2 + ny * off;
      const cx = 2 * mx - (px + qx) / 2;
      const cy = 2 * my - (py + qy) / 2;
      return 'Q ' + f(cx) + ' ' + f(cy) + ' ' + f(qx) + ' ' + f(qy);
    }
    return 'M ' + f(sk) + ' 0 ' +
      line(sk, 0, w, 0, 0, -1) +
      line(w, 0, w - sk, h, 1, 0.2) +
      line(w - sk, h, 0, h, 0, 1) +
      line(0, h, sk, 0, -1, -0.2) + ' Z';
  }

  function roughDoc(w, h, seed) {
    const rnd = rng(seed);
    const j = function () { return (rnd() * 2 - 1) * 1.2; };
    const r = 10;
    const waveY = h - 12;
    return 'M 0 ' + f(r) +
      ' Q 0 0 ' + f(r) + ' 0 L ' + f(w - r) + ' 0 Q ' + f(w) + ' 0 ' + f(w) + ' ' + f(r) +
      ' Q ' + f(w + 1) + ' ' + f(waveY / 2) + ' ' + f(w) + ' ' + f(waveY) +
      ' C ' + f(w * 0.78) + ' ' + f(h + 4 + j()) + ' ' + f(w * 0.63) + ' ' + f(h - 16 + j()) + ' ' + f(w * 0.5) + ' ' + f(h - 7 + j()) +
      ' C ' + f(w * 0.37) + ' ' + f(h + 3 + j()) + ' ' + f(w * 0.22) + ' ' + f(h - 15 + j()) + ' 0 ' + f(h - 9 + j()) +
      ' Q -1 ' + f(waveY / 2) + ' 0 ' + f(r) + ' Z';
  }

  function roughCylinder(w, h, seed) {
    const rnd = rng(seed);
    const ry = Math.min(Math.max(8, h * 0.17), 15);
    const j = function () { return (rnd() * 2 - 1) * 1.1; };
    const body = 'M 0 ' + f(ry) +
      ' C 0 ' + f(ry - ry * 1.05) + ' ' + f(w) + ' ' + f(ry - ry * 1.05) + ' ' + f(w) + ' ' + f(ry) +
      ' Q ' + f(w + 1) + ' ' + f(h / 2) + ' ' + f(w) + ' ' + f(h - ry) +
      ' C ' + f(w) + ' ' + f(h - ry + ry * 1.05) + ' 0 ' + f(h - ry + ry * 1.05) + ' 0 ' + f(h - ry) +
      ' Q -1 ' + f(h / 2) + ' 0 ' + f(ry) + ' Z';
    const topArc = 'M 0 ' + f(ry) +
      ' C ' + f(j() * 0.3) + ' ' + f(ry + ry * 1.02) + ' ' + f(w + j() * 0.3) + ' ' + f(ry + ry * 1.02) + ' ' + f(w) + ' ' + f(ry);
    return { body: body, deco: [topArc] };
  }

  function roughSubprocess(w, h, seed) {
    const body = roughRoundRect(w, h, 10, seed, 1.4);
    const inset = Math.min(10, w * 0.12);
    const x1 = inset, x2 = w - inset;
    return {
      body: body,
      deco: [
        'M ' + f(x1) + ' 3 L ' + f(x1 + 0.6) + ' ' + f(h - 3),
        'M ' + f(x2) + ' 3 L ' + f(x2 - 0.6) + ' ' + f(h - 3)
      ]
    };
  }

  function roughDelay(w, h, seed) {
    const rnd = rng(seed);
    const r = h / 2;
    const straight = Math.max(4, w - r * 1.05);
    const j = function () { return (rnd() * 2 - 1) * 1.2; };
    return 'M 4 0 L ' + f(straight) + ' ' + f(j() * 0.4) +
      ' C ' + f(straight + r * 0.62) + ' 0 ' + f(w) + ' ' + f(h * 0.22) + ' ' + f(w) + ' ' + f(h / 2) +
      ' C ' + f(w) + ' ' + f(h * 0.78) + ' ' + f(straight + r * 0.62) + ' ' + f(h) + ' ' + f(straight) + ' ' + f(h) +
      ' L 4 ' + f(h) + ' Q 0 ' + f(h) + ' 0 ' + f(h - 4) + ' L 0 4 Q 0 0 4 0 Z';
  }

  function roughManual(w, h, seed) {
    const rnd = rng(seed);
    const a = 1.4;
    const topL = w * 0.13, topR = w * 0.87;
    function line(px, py, qx, qy, nx, ny) {
      const off = (0.3 + rnd() * 0.7) * a;
      const mx = (px + qx) / 2 + nx * off;
      const my = (py + qy) / 2 + ny * off;
      return 'Q ' + f(2 * mx - (px + qx) / 2) + ' ' + f(2 * my - (py + qy) / 2) + ' ' + f(qx) + ' ' + f(qy);
    }
    return 'M ' + f(topL) + ' 0 ' +
      line(topL, 0, topR, 0, 0, -1) +
      line(topR, 0, w, h, 1, 0.2) +
      line(w, h, 0, h, 0, 1) +
      line(0, h, topL, 0, -1, -0.2) + ' Z';
  }

  function roughEllipse(w, h, seed) {
    const rnd = rng(seed);
    const j = function () { return (rnd() * 2 - 1) * 1.5; };
    const cx = w / 2, cy = h / 2, rx = w / 2, ry = h / 2;
    const k = 0.5523;
    return 'M ' + f(cx) + ' ' + f(j() * 0.4) +
      ' C ' + f(cx + rx * k) + ' ' + f(0 + j() * 0.4) + ' ' + f(w + j() * 0.4) + ' ' + f(cy - ry * k) + ' ' + f(w + j() * 0.4) + ' ' + f(cy) +
      ' C ' + f(w + j() * 0.4) + ' ' + f(cy + ry * k) + ' ' + f(cx + rx * k) + ' ' + f(h + j() * 0.4) + ' ' + f(cx) + ' ' + f(h + j() * 0.4) +
      ' C ' + f(cx - rx * k) + ' ' + f(h + j() * 0.4) + ' ' + f(0 + j() * 0.4) + ' ' + f(cy + ry * k) + ' ' + f(0 + j() * 0.4) + ' ' + f(cy) +
      ' C ' + f(0 + j() * 0.4) + ' ' + f(cy - ry * k) + ' ' + f(cx - rx * k) + ' ' + f(0 + j() * 0.4) + ' ' + f(cx) + ' ' + f(0 + j() * 0.4) + ' Z';
  }

  function roughNote(w, h, seed) {
    const rnd = rng(seed);
    const a = 1.3;
    const c = Math.min(20, w * 0.18, h * 0.3);
    const r = 8;
    const j = function () { return (rnd() * 2 - 1) * a * 0.4; };
    function line(px, py, qx, qy, nx, ny) {
      const off = (0.3 + rnd() * 0.7) * a;
      const mx = (px + qx) / 2 + nx * off;
      const my = (py + qy) / 2 + ny * off;
      return 'Q ' + f(2 * mx - (px + qx) / 2) + ' ' + f(2 * my - (py + qy) / 2) + ' ' + f(qx) + ' ' + f(qy);
    }
    const body = 'M ' + f(r) + ' 0' +
      line(r, 0, w - c, 0, 0, -1) +
      ' L ' + f(w) + ' ' + f(c) +
      line(w, c, w, h - r, 1, 0) +
      ' Q ' + f(w + j() * 0.3) + ' ' + f(h) + ' ' + f(w - r) + ' ' + f(h) +
      line(w - r, h, r, h, 0, 1) +
      ' Q ' + f(0) + ' ' + f(h + j() * 0.3) + ' 0 ' + f(h - r) +
      line(0, h - r, 0, r, -1, 0) +
      ' Q 0 0 ' + f(r) + ' 0 Z';
    const fold = 'M ' + f(w - c) + ' 0 L ' + f(w - c) + ' ' + f(c) + ' L ' + f(w) + ' ' + f(c);
    return { body: body, deco: [fold] };
  }

  /* 形状到路径集合（节点局部坐标 0..w, 0..h） */
  function buildGeometry(shape, w, h, seed) {
    const paths = [];
    let deco = [];
    switch (shape) {
      case 'start': {
        const r = Math.min(h / 2, w / 2);
        paths.push({ d: roughRoundRect(w, h, r, seed, 1.5), role: 'body' });
        break;
      }
      case 'process':
        paths.push({ d: roughRoundRect(w, h, 12, seed, 1.5), role: 'body' });
        break;
      case 'decision':
        paths.push({ d: roughDiamond(w, h, seed, 1.8), role: 'body' });
        break;
      case 'io':
        paths.push({ d: roughParallelogram(w, h, Math.min(18, w * 0.18), seed, 1.5), role: 'body' });
        break;
      case 'document':
        paths.push({ d: roughDoc(w, h, seed), role: 'body' });
        break;
      case 'database': {
        const g = roughCylinder(w, h, seed);
        paths.push({ d: g.body, role: 'body' });
        deco = g.deco;
        break;
      }
      case 'subprocess': {
        const g = roughSubprocess(w, h, seed);
        paths.push({ d: g.body, role: 'body' });
        deco = g.deco;
        break;
      }
      case 'delay':
        paths.push({ d: roughDelay(w, h, seed), role: 'body' });
        break;
      case 'manual':
        paths.push({ d: roughManual(w, h, seed), role: 'body' });
        break;
      case 'note': {
        const g = roughNote(w, h, seed);
        paths.push({ d: g.body, role: 'body' });
        deco = g.deco;
        break;
      }
      case 'circle':
        paths.push({ d: roughEllipse(w, h, seed), role: 'body' });
        break;
      case 'text':
        break;
      case 'group':
        paths.push({ d: roughRoundRect(w, h, 14, seed, 1.6), role: 'frame' });
        break;
      case 'lane-h': {
        const head = Math.min(F.LANE_HEAD_H, h * 0.5);
        paths.push({ d: roughRoundRect(w, h, 14, seed, 1.5), role: 'frame' });
        paths.push({ d: bandPath(w, head, 14, 'top'), role: 'band' });
        deco = ['M 1 ' + f(head) + ' L ' + f(w - 1) + ' ' + f(head)];
        break;
      }
      case 'lane-v': {
        const bw = Math.min(F.LANE_HEAD_W, Math.max(60, w * 0.4));
        paths.push({ d: roughRoundRect(w, h, 14, seed, 1.5), role: 'frame' });
        paths.push({ d: bandPath(bw, h, 14, 'left'), role: 'band' });
        deco = ['M ' + f(bw) + ' 1 L ' + f(bw) + ' ' + f(h - 1)];
        break;
      }
      default:
        paths.push({ d: roughRoundRect(w, h, 12, seed, 1.5), role: 'body' });
    }
    return { paths: paths, deco: deco };
  }

  F.seedOfNode = function (node) {
    return F.hashString(String(node.id) + '|' + String(node.shape));
  };

  F.geometryOf = function (node) {
    const seed = F.seedOfNode(node);
    const g = buildGeometry(node.shape, node.w, node.h, seed);
    return { paths: g.paths, deco: g.deco, textBox: F.textBoxOf(node) };
  };

  /* 文字区域（节点局部坐标） */
  F.textBoxOf = function (node) {
    const w = node.w, h = node.h, s = node.shape;
    const meta = F.SHAPES[s] || F.SHAPES.process;
    if (s === 'group') {
      return { x: 14, y: 7, w: Math.max(20, w - 28), h: Math.min(26, Math.max(18, h - 14)) };
    }
    if (s === 'lane-h') {
      const head = Math.min(F.LANE_HEAD_H, h * 0.5);
      return { x: 14, y: 0, w: Math.max(20, w - 28), h: head };
    }
    if (s === 'lane-v') {
      const bw = Math.min(F.LANE_HEAD_W, Math.max(60, w * 0.4));
      return { x: 8, y: 10, w: Math.max(20, bw - 16), h: Math.max(20, h - 20) };
    }
    if (s === 'decision') {
      return { x: w * 0.19, y: h * 0.19, w: Math.max(16, w * 0.62), h: Math.max(16, h * 0.62) };
    }
    if (s === 'database') {
      const ry = Math.min(Math.max(8, h * 0.17), 15);
      return { x: 10, y: ry * 1.45, w: Math.max(16, w - 20), h: Math.max(16, h - ry * 2.35) };
    }
    if (s === 'document') {
      return { x: 10, y: 8, w: Math.max(16, w - 20), h: Math.max(16, h - 22) };
    }
    if (s === 'io') {
      const sk = Math.min(18, w * 0.18);
      return { x: sk + 6, y: 7, w: Math.max(16, w - (sk + 6) * 2), h: Math.max(16, h - 14) };
    }
    if (s === 'subprocess') {
      return { x: 22, y: 7, w: Math.max(16, w - 44), h: Math.max(16, h - 14) };
    }
    if (s === 'start') {
      return { x: 14, y: 3, w: Math.max(16, w - 28), h: Math.max(16, h - 6) };
    }
    if (s === 'delay') {
      return { x: 12, y: 7, w: Math.max(16, w - Math.min(h / 2, w * 0.45) - 12), h: Math.max(16, h - 14) };
    }
    if (s === 'circle') {
      return { x: w * 0.14, y: h * 0.14, w: Math.max(16, w * 0.72), h: Math.max(16, h * 0.72) };
    }
    if (s === 'text') {
      return { x: 2, y: 2, w: Math.max(16, w - 4), h: Math.max(16, h - 4) };
    }
    return { x: meta.px, y: meta.py, w: Math.max(16, w - meta.px * 2), h: Math.max(16, h - meta.py * 2) };
  };

  /* 形状面板小图标（46x30，使用同一手绘路径风格） */
  F.shapeIconSvg = function (shape, seedBase) {
    const seed = F.hashString('icon|' + shape + '|' + (seedBase || 7));
    if (F.isContainer(shape)) {
      let inner = '';
      if (shape === 'group') {
        inner = '<rect x="4" y="5" width="38" height="21" rx="5" fill="#f6f2fd" stroke="#a996d6" stroke-width="1.4" stroke-dasharray="3.5 2.5"/>' +
          '<path d="M9 11h12" stroke="#8a72cf" stroke-width="2" stroke-linecap="round"/>';
      } else if (shape === 'lane-h') {
        inner = '<rect x="4" y="5" width="38" height="21" rx="5" fill="#f3f9fe" stroke="#8fb3d6" stroke-width="1.4"/>' +
          '<path d="M4.5 11.6a5 5 0 0 1 5-5.6h27a5 5 0 0 1 5 5.6V12h-37Z" fill="#dcecf9"/>' +
          '<path d="M4 12h38" stroke="#8fb3d6" stroke-width="1.2"/><path d="M16 8.5h14" stroke="#5b8fc9" stroke-width="2" stroke-linecap="round"/>';
      } else {
        inner = '<rect x="7" y="5" width="32" height="21" rx="5" fill="#f4fbf7" stroke="#8fc3ac" stroke-width="1.4"/>' +
          '<path d="M12.5 5.5h-0.5a5 5 0 0 0-5 5v11a5 5 0 0 0 5 5h0.5V5.5Z" fill="#dff3e9"/>' +
          '<path d="M12.5 5v21" stroke="#8fc3ac" stroke-width="1.2"/>' +
          '<path d="M13.5 11h8M13.5 15h8M13.5 19h5" stroke="#4f9e7f" stroke-width="1.6" stroke-linecap="round"/>';
      }
      return '<svg viewBox="0 0 46 30" aria-hidden="true">' + inner + '</svg>';
    }
    const meta = F.SHAPES[shape] || F.SHAPES.process;
    const maxW = 40, maxH = 24;
    const sc = Math.min(maxW / meta.w, maxH / meta.h);
    const dw = meta.w * sc, dh = meta.h * sc;
    const ox = (46 - dw) / 2, oy = (30 - dh) / 2;
    const st = F.defaultStyleFor(shape);
    const g = buildGeometry(shape, dw, dh, seed);
    let svg = '<svg viewBox="0 0 46 30" aria-hidden="true">';
    svg += '<g transform="translate(' + f(ox) + ',' + f(oy) + ')">';
    g.paths.forEach(function (p) {
      if (shape === 'text') return;
      svg += '<path d="' + p.d + '" fill="' + (st.fill === 'none' ? 'none' : st.fill) + '" stroke="' + (st.stroke === 'none' ? 'none' : st.stroke) + '" stroke-width="1.35" stroke-linejoin="round" stroke-linecap="round"/>';
    });
    g.deco.forEach(function (d) {
      if (shape === 'text') return;
      svg += '<path d="' + d + '" fill="none" stroke="' + st.stroke + '" stroke-width="1.2" stroke-linecap="round"/>';
    });
    if (shape === 'text') {
      svg += '<path d="M 4 8h30M 4 15h24M 4 22h28" stroke="#6f6779" stroke-width="2" stroke-linecap="round"/>';
    }
    svg += '</g></svg>';
    return svg;
  };
})();
