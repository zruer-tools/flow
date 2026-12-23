/* 流程图 · 几何：锚点、连线路由、标签尺寸、容器归属、边界计算 */
(function () {
  'use strict';
  const F = window.Flow;

  F.ANCHOR_NAMES = ['t', 'r', 'b', 'l'];

  F.anchorPoint = function (node, a) {
    switch (a) {
      case 't': return { x: node.x + node.w / 2, y: node.y, nx: 0, ny: -1 };
      case 'r': return { x: node.x + node.w, y: node.y + node.h / 2, nx: 1, ny: 0 };
      case 'b': return { x: node.x + node.w / 2, y: node.y + node.h, nx: 0, ny: 1 };
      default: return { x: node.x, y: node.y + node.h / 2, nx: -1, ny: 0 };
    }
  };

  F.centerOf = function (node) {
    return { x: node.x + node.w / 2, y: node.y + node.h / 2 };
  };

  F.resolveAnchors = function (fromNode, toNode, fromAnchor, toAnchor) {
    const a = F.centerOf(fromNode), b = F.centerOf(toNode);
    const dx = b.x - a.x, dy = b.y - a.y;
    let pair;
    if (Math.abs(dx) >= Math.abs(dy)) pair = dx >= 0 ? { from: 'r', to: 'l' } : { from: 'l', to: 'r' };
    else pair = dy >= 0 ? { from: 'b', to: 't' } : { from: 't', to: 'b' };
    return {
      from: F.ANCHOR_NAMES.indexOf(fromAnchor) >= 0 ? fromAnchor : pair.from,
      to: F.ANCHOR_NAMES.indexOf(toAnchor) >= 0 ? toAnchor : pair.to
    };
  };

  function dist(a, b) { return Math.hypot(b.x - a.x, b.y - a.y); }

  function dedupe(points) {
    const out = [];
    points.forEach(function (p) {
      const last = out[out.length - 1];
      if (!last || Math.abs(last.x - p.x) > 0.4 || Math.abs(last.y - p.y) > 0.4) out.push(p);
    });
    return out;
  }

  function roundedPolyline(points, radius) {
    if (points.length < 2) return '';
    const r = radius == null ? 10 : radius;
    let d = 'M ' + F.round2(points[0].x) + ' ' + F.round2(points[0].y);
    for (let i = 1; i < points.length - 1; i++) {
      const p0 = points[i - 1], p1 = points[i], p2 = points[i + 1];
      const v1 = { x: p0.x - p1.x, y: p0.y - p1.y };
      const v2 = { x: p2.x - p1.x, y: p2.y - p1.y };
      const l1 = Math.hypot(v1.x, v1.y), l2 = Math.hypot(v2.x, v2.y);
      if (l1 < 0.5 || l2 < 0.5) continue;
      const rr = Math.min(r, l1 / 2, l2 / 2);
      const a = { x: p1.x + (v1.x / l1) * rr, y: p1.y + (v1.y / l1) * rr };
      const b = { x: p1.x + (v2.x / l2) * rr, y: p1.y + (v2.y / l2) * rr };
      d += ' L ' + F.round2(a.x) + ' ' + F.round2(a.y);
      d += ' Q ' + F.round2(p1.x) + ' ' + F.round2(p1.y) + ' ' + F.round2(b.x) + ' ' + F.round2(b.y);
    }
    const end = points[points.length - 1];
    d += ' L ' + F.round2(end.x) + ' ' + F.round2(end.y);
    return d;
  }

  /* 折线正交路由点（含 stub 与端点） */
  function orthoPoints(p1, d1, p2, d2) {
    const STUB = 16;
    const e1 = { x: p1.x + d1.nx * STUB, y: p1.y + d1.ny * STUB };
    const e2 = { x: p2.x + d2.nx * STUB, y: p2.y + d2.ny * STUB };
    const horiz = d1.nx !== 0;
    const opposite = horiz ? (d1.nx === -d2.nx) : (d1.ny === -d2.ny);
    const same = horiz ? (d1.nx === d2.nx) : (d1.ny === d2.ny);
    let mid;
    if (opposite) {
      if (horiz) {
        const mx = (e1.x + e2.x) / 2;
        mid = [{ x: mx, y: e1.y }, { x: mx, y: e2.y }];
      } else {
        const my = (e1.y + e2.y) / 2;
        mid = [{ x: e1.x, y: my }, { x: e2.x, y: my }];
      }
    } else if (same) {
      if (d1.nx === -1) {
        const xf = Math.min(e1.x, e2.x);
        mid = [{ x: xf, y: e1.y }, { x: xf, y: e2.y }];
      } else if (d1.nx === 1) {
        const xf = Math.max(e1.x, e2.x);
        mid = [{ x: xf, y: e1.y }, { x: xf, y: e2.y }];
      } else if (d1.ny === -1) {
        const yf = Math.min(e1.y, e2.y);
        mid = [{ x: e1.x, y: yf }, { x: e2.x, y: yf }];
      } else {
        const yf = Math.max(e1.y, e2.y);
        mid = [{ x: e1.x, y: yf }, { x: e2.x, y: yf }];
      }
    } else {
      if (horiz) mid = [{ x: e2.x, y: e1.y }];
      else mid = [{ x: e1.x, y: e2.y }];
    }
    return dedupe([p1, e1].concat(mid, [e2, p2]));
  }

  function polylineMidpoint(points) {
    let total = 0;
    const lens = [];
    for (let i = 1; i < points.length; i++) {
      const l = dist(points[i - 1], points[i]);
      lens.push(l);
      total += l;
    }
    if (total < 0.001) return { x: points[0].x, y: points[0].y };
    let target = total / 2;
    for (let i = 1; i < points.length; i++) {
      const l = lens[i - 1];
      if (target <= l || i === points.length - 1) {
        const t = l < 0.001 ? 0 : Math.min(1, target / l);
        return {
          x: points[i - 1].x + (points[i].x - points[i - 1].x) * t,
          y: points[i - 1].y + (points[i].y - points[i - 1].y) * t
        };
      }
      target -= l;
    }
    return { x: points[points.length - 1].x, y: points[points.length - 1].y };
  }

  function cubicAt(p0, c1, c2, p1, t) {
    const u = 1 - t;
    return {
      x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p1.x,
      y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p1.y
    };
  }

  /* 计算一条连线的路由信息 */
  F.edgeRoute = function (edge, nodeMap) {
    const fromNode = nodeMap[edge.from.node];
    const toNode = nodeMap[edge.to.node];
    if (!fromNode || !toNode) return null;
    const anchors = F.resolveAnchors(fromNode, toNode, edge.from.anchor, edge.to.anchor);
    const a1 = F.anchorPoint(fromNode, anchors.from);
    const a2 = F.anchorPoint(toNode, anchors.to);
    const p1 = { x: a1.x, y: a1.y };
    const p2 = { x: a2.x, y: a2.y };
    const d1 = { nx: a1.nx, ny: a1.ny };
    const d2 = { nx: a2.nx, ny: a2.ny };
    const routing = edge.routing === 'straight' || edge.routing === 'curve' ? edge.routing : 'ortho';
    let d = '', points = [], labelPoint, startDir, endDir, curve = null;

    if (routing === 'straight') {
      points = [p1, p2];
      d = 'M ' + F.round2(p1.x) + ' ' + F.round2(p1.y) + ' L ' + F.round2(p2.x) + ' ' + F.round2(p2.y);
      labelPoint = polylineMidpoint(points);
      const l = dist(p1, p2) || 1;
      endDir = { x: (p2.x - p1.x) / l, y: (p2.y - p1.y) / l };
      startDir = { x: -endDir.x, y: -endDir.y };
    } else if (routing === 'curve') {
      const dd = dist(p1, p2);
      const k = F.clamp(dd * 0.42, 36, 180);
      const c1 = { x: p1.x + d1.nx * k, y: p1.y + d1.ny * k };
      const c2 = { x: p2.x + d2.nx * k, y: p2.y + d2.ny * k };
      d = 'M ' + F.round2(p1.x) + ' ' + F.round2(p1.y) +
        ' C ' + F.round2(c1.x) + ' ' + F.round2(c1.y) + ' ' + F.round2(c2.x) + ' ' + F.round2(c2.y) + ' ' + F.round2(p2.x) + ' ' + F.round2(p2.y);
      labelPoint = cubicAt(p1, c1, c2, p2, 0.5);
      curve = { c1: c1, c2: c2 };
      const l1 = dist(c1, p2) || 1;
      endDir = { x: (p2.x - c2.x) / (dist(c2, p2) || 1), y: (p2.y - c2.y) / (dist(c2, p2) || 1) };
      const l0 = dist(p1, c1) || 1;
      startDir = { x: (p1.x - c1.x) / l0, y: (p1.y - c1.y) / l0 };
      points = [p1, c1, c2, p2];
    } else {
      points = orthoPoints(p1, d1, p2, d2);
      d = roundedPolyline(points, 10);
      labelPoint = polylineMidpoint(points);
      endDir = { x: -d2.nx, y: -d2.ny };
      startDir = { x: -d1.nx, y: -d1.ny };
    }

    return {
      d: d,
      points: points,
      anchors: anchors,
      start: p1,
      end: p2,
      startDir: startDir,
      endDir: endDir,
      labelPoint: labelPoint,
      routing: routing,
      curve: curve
    };
  };

  /* 测标签胶囊尺寸（DOM 测量，缓存到 edge 运行时字段） */
  F.measureLabel = function (html) {
    const clean = F.sanitizeRichHtml(html);
    if (!clean) return { w: 0, h: 0 };
    const box = document.createElement('div');
    box.className = 'edge-label-box rich-text';
    box.style.cssText = 'position:absolute;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none;';
    box.innerHTML = clean;
    document.body.appendChild(box);
    const w = Math.ceil(box.offsetWidth), h = Math.ceil(box.offsetHeight);
    box.remove();
    return { w: w, h: h };
  };

  F.labelSizeOf = function (edge) {
    if (!edge.label) return { w: 0, h: 0 };
    if (edge._lw != null && edge._lHtml === edge.label) return { w: edge._lw, h: edge._lh };
    const s = F.measureLabel(edge.label);
    edge._lw = s.w;
    edge._lh = s.h;
    edge._lHtml = edge.label;
    return s;
  };

  F.edgeLabelRect = function (edge, nodeMap) {
    const size = F.labelSizeOf(edge);
    if (!size.w) return null;
    const route = F.edgeRoute(edge, nodeMap);
    if (!route) return null;
    return {
      x: route.labelPoint.x - size.w / 2,
      y: route.labelPoint.y - size.h / 2,
      w: size.w,
      h: size.h,
      cx: route.labelPoint.x,
      cy: route.labelPoint.y
    };
  };

  /* 容器内容区域（世界坐标） */
  F.containerRect = function (node) {
    if (node.shape === 'lane-h') {
      const head = Math.min(F.LANE_HEAD_H, node.h * 0.5);
      return { x: node.x, y: node.y + head, w: node.w, h: node.h - head };
    }
    if (node.shape === 'lane-v') {
      const bw = Math.min(F.LANE_HEAD_W, Math.max(60, node.w * 0.4));
      return { x: node.x + bw, y: node.y, w: node.w - bw, h: node.h };
    }
    return { x: node.x + 4, y: node.y + 4, w: node.w - 8, h: node.h - 8 };
  };

  /* 容器完整外框（含标题区） */
  F.containerOuterRect = function (node) {
    return { x: node.x, y: node.y, w: node.w, h: node.h };
  };

  F.depthOf = function (node, nodeMap) {
    let d = 0, cur = node, guard = 0;
    while (cur && cur.parent && nodeMap[cur.parent] && guard++ < 50) {
      d++;
      cur = nodeMap[cur.parent];
    }
    return d;
  };

  F.descendantsOf = function (doc, containerId) {
    const out = [];
    const map = {};
    doc.nodes.forEach(function (n) { map[n.id] = n; });
    let changed = true;
    const isDesc = {};
    while (changed) {
      changed = false;
      doc.nodes.forEach(function (n) {
        if (isDesc[n.id]) return;
        const pid = n.parent;
        if (pid === containerId || (pid && isDesc[pid])) {
          isDesc[n.id] = true;
          changed = true;
        }
      });
    }
    doc.nodes.forEach(function (n) {
      if (isDesc[n.id] && n.id !== containerId) out.push(n.id);
    });
    return out;
  };

  /* 取点所在的「最内层」容器（面积最小者），返回容器节点或 null */
  F.containerAt = function (doc, x, y, excludeIds) {
    const exclude = excludeIds || {};
    let best = null, bestArea = Infinity;
    doc.nodes.forEach(function (n) {
      if (!F.isContainer(n.shape) || exclude[n.id]) return;
      const r = F.containerRect(n);
      const pad = 6;
      if (x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad) {
        const area = Math.max(1, r.w * r.h);
        if (area < bestArea) { best = n; bestArea = area; }
      }
    });
    return best;
  };

  /* 让容器内容区包住指定矩形（仅扩展对应方向，不移动内部节点） */
  F.expandContainerToInclude = function (container, rect, margin) {
    const pad = margin == null ? 16 : margin;
    const want = { x: rect.x - pad, y: rect.y - pad, w: rect.w + pad * 2, h: rect.h + pad * 2 };
    if (container.shape === 'lane-h') {
      const head = Math.min(F.LANE_HEAD_H, container.h * 0.5);
      const c = { x: container.x, y: container.y + head, w: container.w, h: container.h - head };
      const nx = Math.min(c.x, want.x), ny = Math.min(c.y, want.y);
      const nr = Math.max(c.x + c.w, want.x + want.w), nb = Math.max(c.y + c.h, want.y + want.h);
      if (nx < c.x - 0.5) {
        const dx = c.x - nx;
        container.x -= dx;
        container.w += dx;
      }
      if (nr > container.x + container.w + 0.5) container.w = nr - container.x;
      if (nitTop(c, ny)) {
        const dy = c.y - ny;
        container.y -= dy;
        container.h += dy;
      }
      if (nb > container.y + container.h + 0.5) container.h = nb - container.y;
    } else if (container.shape === 'lane-v') {
      const bw = Math.min(F.LANE_HEAD_W, Math.max(60, container.w * 0.4));
      const c = { x: container.x + bw, y: container.y, w: container.w - bw, h: container.h };
      const nx = Math.min(c.x, want.x), ny = Math.min(c.y, want.y);
      const nr = Math.max(c.x + c.w, want.x + want.w), nb = Math.max(c.y + c.h, want.y + want.h);
      if (nx < c.x - 0.5) container.x -= (c.x - nx);
      if (nr > container.x + container.w + 0.5) container.w = nr - container.x;
      if (ny < c.y - 0.5) {
        const dy = c.y - ny;
        container.y -= dy;
        container.h += dy;
      }
      if (nb > container.y + container.h + 0.5) container.h = nb - container.y;
    } else {
      const c = { x: container.x + 4, y: container.y + 4, w: container.w - 8, h: container.h - 8 };
      const nx = Math.min(c.x, want.x), ny = Math.min(c.y, want.y);
      const nr = Math.max(c.x + c.w, want.x + want.w), nb = Math.max(c.y + c.h, want.y + want.h);
      if (nx < c.x - 0.5) { container.x -= (c.x - nx); container.w += (c.x - nx); }
      if (nr > container.x + container.w + 0.5) container.w = nr - container.x;
      if (ny < c.y - 0.5) { container.y -= (c.y - ny); container.h += (c.y - ny); }
      if (nb > container.y + container.h + 0.5) container.h = nb - container.y;
    }
  };
  function nitTop(c, ny) { return ny < c.y - 0.5; }

  F.expandAncestors = function (doc, node, margin) {
    const map = {};
    doc.nodes.forEach(function (n) { map[n.id] = n; });
    let cur = node;
    let guard = 0;
    while (cur && cur.parent && map[cur.parent] && guard++ < 50) {
      const p = map[cur.parent];
      F.expandContainerToInclude(p, { x: cur.x, y: cur.y, w: cur.w, h: cur.h }, margin);
      cur = p;
    }
  };

  /* 内容边界（世界坐标） */
  F.contentBounds = function (doc) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    function add(x, y) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    if (!doc.nodes.length) return { x: 0, y: 0, w: 0, h: 0 };
    const nodeMap = {};
    doc.nodes.forEach(function (n) {
      nodeMap[n.id] = n;
      add(n.x, n.y);
      add(n.x + n.w, n.y + n.h);
    });
    doc.edges.forEach(function (e) {
      const r = F.edgeRoute(e, nodeMap);
      if (!r) return;
      if (r.routing === 'curve' && r.curve) {
        for (let i = 0; i <= 16; i++) {
          const p = cubicAt(r.start, r.curve.c1, r.curve.c2, r.end, i / 16);
          add(p.x, p.y);
        }
      } else {
        r.points.forEach(function (p) { add(p.x, p.y); });
      }
      const lr = F.edgeLabelRect(e, nodeMap);
      if (lr) {
        add(lr.x, lr.y);
        add(lr.x + lr.w, lr.y + lr.h);
      }
    });
    if (!isFinite(minX)) return { x: 0, y: 0, w: 0, h: 0 };
    return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
  };

  /* 测节点文字排版尺寸（DOM 测量；返回给定宽度下的内容高度） */
  F.measureNodeText = function (html, fontSize, maxWidth) {
    const box = document.createElement('div');
    box.className = 'node-text rich-text';
    box.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;pointer-events:none;display:block;height:auto;font-size:' + (fontSize || 14) + 'px;line-height:1.45;width:' + (maxWidth || 180) + 'px;';
    box.innerHTML = html;
    document.body.appendChild(box);
    const h = Math.ceil(box.scrollHeight);
    box.remove();
    return { w: maxWidth || 180, h: h };
  };

  F.snapValue = function (v, grid) {
    const g = grid || F.SNAP;
    return Math.round(v / g) * g;
  };

  F.rectsOverlap = function (a, b, pad) {
    const p = pad == null ? 0 : pad;
    return !(a.x + a.w + p <= b.x || b.x + b.w + p <= a.x || a.y + a.h + p <= b.y || b.y + b.h + p <= a.y);
  };

  F.clampZoom = function (z) {
    return F.clamp(z, 0.1, 4);
  };
})();
