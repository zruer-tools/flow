/* 流程图 · 数据模型 / 色板 / 文本清理 / 文档校验 / 示例数据 */
(function () {
  'use strict';
  const F = (window.Flow = window.Flow || {});

  F.APP = 'flowchart';
  F.VERSION = 1;
  F.GRID = 24;
  F.SNAP = 8;
  F.HIGHLIGHT = '#ffe58a';
  F.DEFAULT_EDGE_COLOR = '#9a90ad';
  F.APP_NAME = '流程图';
  F.SAMPLE_NAME = '请假审批流程';

  /* 节点 8 色（与 PRD §6 一致） */
  F.PALETTE = [
    { name: '薰衣草', fill: '#e6dcfb', stroke: '#8a72cf', text: '#352d4a' },
    { name: '草莓粉', fill: '#ffdce2', stroke: '#d67a8c', text: '#4a2b33' },
    { name: '蜜桃橙', fill: '#ffe5d0', stroke: '#d9945a', text: '#4a3320' },
    { name: '奶油黄', fill: '#fff2c6', stroke: '#c9a23f', text: '#463a12' },
    { name: '薄荷绿', fill: '#d6f3e5', stroke: '#4f9e7f', text: '#1f3d31' },
    { name: '天青蓝', fill: '#d8eafa', stroke: '#5b8fc9', text: '#1f3448' },
    { name: '雾灰白', fill: '#ffffff', stroke: '#b3aac6', text: '#3a3348' },
    { name: '深莓紫', fill: '#6d5bc7', stroke: '#5a49b5', text: '#ffffff' }
  ];

  /* 容器 6 色：浅底 / 标题条 / 描边 / 文字 */
  F.CONTAINER_PALETTE = [
    { name: '浅薰衣草', fill: '#f8f5ff', band: '#ece5fb', stroke: '#c7b9e4', text: '#3a3152' },
    { name: '浅薄荷', fill: '#f4fbf7', band: '#dff3e9', stroke: '#a5d3bf', text: '#274438' },
    { name: '浅蜜桃', fill: '#fff8f2', band: '#ffe9d8', stroke: '#e2bfa1', text: '#543a26' },
    { name: '浅天青', fill: '#f3f9fe', band: '#dcecf9', stroke: '#a9c8e2', text: '#2a3f52' },
    { name: '浅奶油', fill: '#fffdf3', band: '#f9efc9', stroke: '#d9c98f', text: '#4c421f' },
    { name: '雾灰', fill: '#fbfafc', band: '#efeaf4', stroke: '#c4b9d1', text: '#3d3649' }
  ];

  /* 连线 6 色 */
  F.EDGE_PALETTE = [
    { name: '水墨灰', color: '#9a90ad' },
    { name: '海盐蓝', color: '#5b8fc9' },
    { name: '薄荷绿', color: '#4f9e7f' },
    { name: '蜜桃橙', color: '#d9945a' },
    { name: '草莓红', color: '#d16060' },
    { name: '薰衣草', color: '#8a72cf' }
  ];

  /* 形状元数据 */
  F.SHAPES = {
    start: { label: '开始/结束', w: 120, h: 48, palette: 4, px: 20, py: 6, minW: 56, minH: 40, text: '开始' },
    process: { label: '处理', w: 140, h: 56, palette: 0, px: 14, py: 8, minW: 56, minH: 36, text: '处理' },
    decision: { label: '判断', w: 156, h: 80, palette: 3, px: 28, py: 18, minW: 80, minH: 56, text: '判断' },
    io: { label: '输入/输出', w: 152, h: 56, palette: 2, px: 26, py: 8, minW: 72, minH: 36, text: '输入 / 输出' },
    document: { label: '文档', w: 152, h: 64, palette: 5, px: 14, py: 10, minW: 72, minH: 44, text: '文档' },
    database: { label: '数据库', w: 122, h: 72, palette: 5, px: 16, py: 18, minW: 68, minH: 52, text: '数据库' },
    subprocess: { label: '子流程', w: 152, h: 56, palette: 6, px: 28, py: 8, minW: 76, minH: 36, text: '子流程' },
    delay: { label: '延时', w: 140, h: 56, palette: 2, px: 20, py: 8, minW: 64, minH: 36, text: '延时' },
    manual: { label: '人工', w: 140, h: 56, palette: 1, px: 22, py: 8, minW: 64, minH: 36, text: '人工操作' },
    note: { label: '便签', w: 152, h: 64, palette: 3, px: 14, py: 10, minW: 72, minH: 40, text: '便签' },
    circle: { label: '圆形', w: 88, h: 88, palette: 0, px: 14, py: 14, minW: 44, minH: 44, text: '圆形' },
    text: { label: '文本', w: 140, h: 36, palette: 6, px: 4, py: 4, minW: 40, minH: 28, text: '文本' },
    group: { label: '分组', w: 360, h: 220, palette: 0, px: 14, py: 12, minW: 160, minH: 90, text: '分组' },
    'lane-h': { label: '横向泳道', w: 660, h: 180, palette: 3, px: 16, py: 14, minW: 200, minH: 100, text: '泳道' },
    'lane-v': { label: '纵向泳道', w: 220, h: 440, palette: 1, px: 16, py: 14, minW: 130, minH: 200, text: '泳道' }
  };

  F.NODE_SHAPES = ['start', 'process', 'decision', 'io', 'document', 'database', 'subprocess', 'delay', 'manual', 'note', 'circle', 'text'];
  F.CONTAINER_SHAPES = ['group', 'lane-h', 'lane-v'];
  F.LANE_HEAD_H = 40;
  F.LANE_HEAD_W = 116;
  F.GROUP_HEAD_H = 30;
  F.isContainer = function (shape) {
    return F.CONTAINER_SHAPES.indexOf(shape) >= 0;
  };
  F.isLane = function (shape) {
    return shape === 'lane-h' || shape === 'lane-v';
  };

  /* ---------- 工具函数 ---------- */
  F.uid = function (prefix) {
    return (prefix || 'n') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  };
  F.clamp = function (v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  };
  F.round2 = function (v) {
    return Math.round(v * 100) / 100;
  };
  F.escapeHtml = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  };

  F.hashString = function (str) {
    let h1 = 0xdeadbeef ^ 0, h2 = 0x41c6ce57 ^ 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  };

  F.clone = function (obj) {
    return JSON.parse(JSON.stringify(obj));
  };

  F.validColor = function (c, fallback) {
    if (typeof c === 'string') {
      const s = c.trim();
      if (/^#[0-9a-fA-F]{3}$/.test(s) || /^#[0-9a-fA-F]{6}$/.test(s) || /^#[0-9a-fA-F]{8}$/.test(s)) return s;
      if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/.test(s)) return s;
      if (s === 'none' || s === 'transparent') return s;
    }
    return fallback;
  };

  function sanitizeInlineStyle(style) {
    const out = [];
    String(style || '').split(';').forEach(function (decl) {
      const i = decl.indexOf(':');
      if (i < 0) return;
      const k = decl.slice(0, i).trim().toLowerCase();
      const v = decl.slice(i + 1).trim().toLowerCase();
      if (!v) return;
      if (k === 'background-color' || k === 'background') {
        const c = F.validColor(v.replace(/^background(-color)?\s*:\s*/, ''), null);
        if (c && c !== 'none' && c !== 'transparent') out.push('background-color:' + c);
      } else if (k === 'color') {
        const c = F.validColor(v, null);
        if (c && c !== 'none' && c !== 'transparent') out.push('color:' + c);
      } else if (k === 'font-weight') {
        if (/^(normal|bold|bolder|[1-9]00)$/.test(v)) out.push('font-weight:' + v);
      } else if (k === 'font-style') {
        if (/^(normal|italic|oblique)$/.test(v)) out.push('font-style:' + v);
      } else if (k === 'text-decoration' || k === 'text-decoration-line') {
        const parts = v.split(/\s+/).filter(function (p) {
          return p === 'underline' || p === 'line-through' || p === 'none';
        });
        if (parts.length) out.push('text-decoration:' + parts.join(' '));
      }
    });
    return out.join(';');
  }

  /* 富文本白名单清理：只保留安全标签与行内样式，返回 <p> 段落形式 */
  F.sanitizeRichHtml = function (html) {
    if (html == null) return '';
    const src = String(html);
    if (!src.trim()) return '';
    let doc;
    try {
      doc = new DOMParser().parseFromString('<div id="__rich_root">' + src + '</div>', 'text/html');
    } catch (e) {
      return F.escapeHtml(src.replace(/<[^>]*>/g, ''));
    }
    const root = doc.getElementById('__rich_root');
    if (!root) return '';
    const ALLOWED = { P: 1, BR: 1, B: 1, STRONG: 1, I: 1, EM: 1, U: 1, S: 1, STRIKE: 1, SPAN: 1, DIV: 1 };
    const DROP = { SCRIPT: 1, STYLE: 1, IFRAME: 1, OBJECT: 1, EMBED: 1, NOSCRIPT: 1, TEMPLATE: 1 };

    function walk(node) {
      let out = '';
      const kids = node.childNodes;
      for (let i = 0; i < kids.length; i++) {
        const c = kids[i];
        if (c.nodeType === 3) {
          out += F.escapeHtml(c.nodeValue);
        } else if (c.nodeType === 1) {
          const tag = c.tagName.toUpperCase();
          if (DROP[tag]) continue;
          if (tag === 'BR') {
            out += '<br>';
            continue;
          }
          const inner = walk(c);
          if (!ALLOWED[tag]) {
            out += inner;
            continue;
          }
          if (tag === 'SPAN') {
            const st = sanitizeInlineStyle(c.getAttribute('style'));
            out += st ? '<span style="' + st + '">' + inner + '</span>' : inner;
          } else if (tag === 'P' || tag === 'DIV') {
            if (!inner || !inner.replace(/<br>/g, '').trim()) {
              if (inner) out += '';
              else continue;
            }
            out += '<p>' + inner + '</p>';
          } else {
            out += '<' + tag.toLowerCase() + '>' + inner + '</' + tag.toLowerCase() + '>';
          }
        }
      }
      return out;
    }

    let res = walk(root);
    if (!res.replace(/<[^>]*>/g, '').trim() && res.indexOf('<br>') < 0) return '';
    if (!/<p[ >]/.test(res)) res = '<p>' + res + '</p>';
    // 清理末尾空段与空段中的多余 <br>
    res = res.replace(/<p>(?:\s|<br>)*<\/p>/g, '');
    if (!res.replace(/<[^>]*>/g, '').trim()) return '';
    return res;
  };

  /* 富文本转纯文本（<p> 段落换行） */
  F.plainTextOf = function (html) {
    const s = F.sanitizeRichHtml(html);
    if (!s) return '';
    let doc;
    try {
      doc = new DOMParser().parseFromString('<div id="__plain_root">' + s + '</div>', 'text/html');
    } catch (e) {
      return s.replace(/<[^>]*>/g, '');
    }
    const root = doc.getElementById('__plain_root');
    function textOf(n) {
      if (n.nodeType === 3) return n.nodeValue;
      if (n.nodeType !== 1) return '';
      const t = n.tagName.toUpperCase();
      if (t === 'BR') return '\n';
      let inner = '';
      for (let i = 0; i < n.childNodes.length; i++) inner += textOf(n.childNodes[i]);
      if (t === 'P' || t === 'DIV') return inner + '\n';
      return inner;
    }
    let raw = textOf(root);
    return raw
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map(function (l) { return l.replace(/[ \t]+$/g, ''); })
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^\n+|\n+$/g, '');
  };

  /* ---------- 默认样式 ---------- */
  F.defaultStyleFor = function (shape) {
    const meta = F.SHAPES[shape] || F.SHAPES.process;
    if (F.isContainer(shape)) {
      const p = F.CONTAINER_PALETTE[meta.palette] || F.CONTAINER_PALETTE[0];
      return {
        fill: p.fill,
        band: p.band,
        stroke: p.stroke,
        strokeWidth: 1.4,
        dash: shape === 'group' ? 'dashed' : 'solid',
        textColor: p.text,
        fontSize: 13,
        align: shape === 'group' ? 'left' : 'center'
      };
    }
    const p = F.PALETTE[meta.palette] || F.PALETTE[0];
    if (shape === 'text') {
      return {
        fill: 'none', stroke: 'none', strokeWidth: 1,
        dash: 'solid', textColor: '#3a3348', fontSize: 14, align: 'center'
      };
    }
    return {
      fill: p.fill,
      stroke: p.stroke,
      strokeWidth: 1.5,
      dash: 'solid',
      textColor: p.text,
      fontSize: 14,
      align: 'center'
    };
  };

  F.defaultEdgeStyle = function () {
    return {
      stroke: F.DEFAULT_EDGE_COLOR,
      strokeWidth: 1.5,
      dash: 'solid',
      arrowStart: 'none',
      arrowEnd: 'arrow'
    };
  };

  F.defaultView = function () {
    return { x: 0, y: 0, zoom: 1 };
  };

  F.styleForShape = function (shape, existing) {
    const def = F.defaultStyleFor(shape);
    if (!existing) return def;
    const out = Object.assign({}, def);
    const src = existing;
    if (F.isContainer(shape)) {
      out.fill = F.validColor(src.fill, def.fill);
      out.band = F.validColor(src.band, def.band);
      out.stroke = F.validColor(src.stroke, def.stroke);
      out.strokeWidth = F.clamp(Number(src.strokeWidth) || def.strokeWidth, 0.5, 6);
      out.dash = src.dash === 'dashed' || src.dash === 'solid' ? src.dash : def.dash;
      out.textColor = F.validColor(src.textColor, def.textColor);
      out.fontSize = F.clamp(Number(src.fontSize) || def.fontSize, 9, 40);
      out.align = ['left', 'center', 'right'].indexOf(src.align) >= 0 ? src.align : def.align;
      return out;
    }
    out.fill = F.validColor(src.fill, def.fill);
    out.stroke = F.validColor(src.stroke, def.stroke);
    out.strokeWidth = F.clamp(Number(src.strokeWidth) || def.strokeWidth, 0.5, 6);
    out.dash = src.dash === 'dashed' || src.dash === 'solid' ? src.dash : 'solid';
    out.textColor = F.validColor(src.textColor, def.textColor);
    out.fontSize = F.clamp(Number(src.fontSize) || def.fontSize, 9, 48);
    out.align = ['left', 'center', 'right'].indexOf(src.align) >= 0 ? src.align : 'center';
    return out;
  };

  /* ---------- 节点 / 连线创建 ---------- */
  F.createNode = function (shape, opts) {
    const o = opts || {};
    const shp = F.SHAPES[shape] ? shape : 'process';
    const meta = F.SHAPES[shp];
    const w = o.w != null ? Math.max(meta.minW, Number(o.w) || meta.w) : meta.w;
    const h = o.h != null ? Math.max(meta.minH, Number(o.h) || meta.h) : meta.h;
    const node = {
      id: o.id || F.uid('n'),
      shape: shp,
      x: Math.round((Number(o.x) || 0) * 100) / 100,
      y: Math.round((Number(o.y) || 0) * 100) / 100,
      w: Math.round(w * 100) / 100,
      h: Math.round(h * 100) / 100,
      parent: o.parent || null,
      text: o.text != null ? F.sanitizeRichHtml(o.text) : '',
      style: F.styleForShape(shp, o.style)
    };
    return node;
  };

  F.createEdge = function (from, to, opts) {
    const o = opts || {};
    const VALID_ANCHOR = ['auto', 't', 'r', 'b', 'l'];
    const fromNode = typeof from === 'string' ? from : from && from.node;
    const toNode = typeof to === 'string' ? to : to && to.node;
    const fromAnchor = from && from.anchor && VALID_ANCHOR.indexOf(from.anchor) >= 0 ? from.anchor : 'auto';
    const toAnchor = to && to.anchor && VALID_ANCHOR.indexOf(to.anchor) >= 0 ? to.anchor : 'auto';
    const style = Object.assign(F.defaultEdgeStyle(), {}, o.style || {});
    style.stroke = F.validColor(style.stroke, F.DEFAULT_EDGE_COLOR);
    style.strokeWidth = F.clamp(Number(style.strokeWidth) || 1.5, 0.5, 6);
    style.dash = style.dash === 'dashed' ? 'dashed' : 'solid';
    style.arrowStart = ['none', 'arrow', 'open'].indexOf(style.arrowStart) >= 0 ? style.arrowStart : 'none';
    style.arrowEnd = ['none', 'arrow', 'open'].indexOf(style.arrowEnd) >= 0 ? style.arrowEnd : 'arrow';
    return {
      id: o.id || F.uid('e'),
      from: { node: fromNode, anchor: fromAnchor },
      to: { node: toNode, anchor: toAnchor },
      routing: ['ortho', 'straight', 'curve'].indexOf(o.routing) >= 0 ? o.routing : 'ortho',
      label: o.label != null ? F.sanitizeRichHtml(o.label) : '',
      style: style
    };
  };

  /* ---------- 文档校验 ---------- */
  F.sanitizeDoc = function (raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const nodes = [];
    const usedNodeIds = {};
    const rawNodes = Array.isArray(src.nodes) ? src.nodes : [];
    rawNodes.forEach(function (item) {
      if (!item || typeof item !== 'object') return;
      const shape = F.SHAPES[item.shape] ? item.shape : 'process';
      const meta = F.SHAPES[shape];
      let id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : F.uid('n');
      if (usedNodeIds[id]) id = F.uid('n');
      usedNodeIds[id] = true;
      const x = Number.isFinite(Number(item.x)) ? Number(item.x) : 0;
      const y = Number.isFinite(Number(item.y)) ? Number(item.y) : 0;
      const w = F.clamp(Number.isFinite(Number(item.w)) ? Number(item.w) : meta.w, meta.minW, 100000);
      const h = F.clamp(Number.isFinite(Number(item.h)) ? Number(item.h) : meta.h, meta.minH, 100000);
      const node = {
        id: id,
        shape: shape,
        x: Math.round(x * 100) / 100,
        y: Math.round(y * 100) / 100,
        w: Math.round(w * 100) / 100,
        h: Math.round(h * 100) / 100,
        parent: typeof item.parent === 'string' && item.parent !== id ? item.parent : null,
        text: F.sanitizeRichHtml(item.text),
        style: F.styleForShape(shape, item.style)
      };
      nodes.push(node);
    });
    const nodeMap = {};
    nodes.forEach(function (n) { nodeMap[n.id] = n; });

    /* parent 必须为容器且不形成环 */
    nodes.forEach(function (n) {
      if (!n.parent) return;
      const p = nodeMap[n.parent];
      if (!p || !F.isContainer(p.shape)) {
        n.parent = null;
        return;
      }
      let cur = p;
      let guard = 0;
      while (cur && guard++ < 50) {
        if (cur.id === n.id) { n.parent = null; break; }
        cur = cur.parent ? nodeMap[cur.parent] : null;
      }
    });

    const edges = [];
    const usedEdgeIds = {};
    const rawEdges = Array.isArray(src.edges) ? src.edges : [];
    rawEdges.forEach(function (item) {
      if (!item || typeof item !== 'object') return;
      const fromId = item.from && typeof item.from.node === 'string' ? item.from.node : null;
      const toId = item.to && typeof item.to.node === 'string' ? item.to.node : null;
      const fromNode = fromId ? nodeMap[fromId] : null;
      const toNode = toId ? nodeMap[toId] : null;
      if (!fromNode || !toNode || fromId === toId) return;
      if (F.isContainer(fromNode.shape) || F.isContainer(toNode.shape)) return;
      let eid = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : F.uid('e');
      if (usedEdgeIds[eid]) eid = F.uid('e');
      usedEdgeIds[eid] = true;
      edges.push(F.createEdge(item.from, item.to, {
        id: eid,
        routing: item.routing,
        label: item.label,
        style: item.style
      }));
    });

    const v = src.view && typeof src.view === 'object' ? src.view : {};
    const view = {
      x: Number.isFinite(Number(v.x)) ? Number(v.x) : 0,
      y: Number.isFinite(Number(v.y)) ? Number(v.y) : 0,
      zoom: F.clamp(Number(v.zoom) || 1, 0.1, 4)
    };

    return {
      app: F.APP,
      version: F.VERSION,
      savedAt: Number(src.savedAt) || 0,
      nodes: nodes,
      edges: edges,
      view: view
    };
  };

  /* 去掉运行时字段，输出可写入文件 / 快照的文档 */
  F.serializableDoc = function (doc) {
    return {
      app: F.APP,
      version: F.VERSION,
      savedAt: doc.savedAt || 0,
      nodes: doc.nodes.map(function (n) {
        return {
          id: n.id,
          shape: n.shape,
          x: n.x,
          y: n.y,
          w: n.w,
          h: n.h,
          parent: n.parent || null,
          text: n.text || '',
          style: Object.assign({}, n.style)
        };
      }),
      edges: doc.edges.map(function (e) {
        return {
          id: e.id,
          from: { node: e.from.node, anchor: e.from.anchor || 'auto' },
          to: { node: e.to.node, anchor: e.to.anchor || 'auto' },
          routing: e.routing || 'ortho',
          label: e.label || '',
          style: Object.assign({}, e.style)
        };
      }),
      view: doc.view ? { x: doc.view.x, y: doc.view.y, zoom: doc.view.zoom } : F.defaultView()
    };
  };

  /* 内容快照（不含 view，用于脏判定与历史） */
  F.contentSnapshot = function (doc) {
    return JSON.stringify({
      nodes: doc.nodes.map(function (n) {
        return {
          id: n.id, shape: n.shape, x: n.x, y: n.y, w: n.w, h: n.h,
          parent: n.parent || null, text: n.text || '', style: n.style
        };
      }),
      edges: doc.edges.map(function (e) {
        return {
          id: e.id,
          from: { node: e.from.node, anchor: e.from.anchor || 'auto' },
          to: { node: e.to.node, anchor: e.to.anchor || 'auto' },
          routing: e.routing || 'ortho',
          label: e.label || '',
          style: e.style
        };
      })
    });
  };

  F.docDigest = function (doc) {
    return 'h:' + F.hashString(F.contentSnapshot(doc)).toString(36);
  };

  /* ---------- 时间格式 ---------- */
  F.formatTime = function (date) {
    const d = date instanceof Date ? date : new Date(date);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return hh + ':' + mm;
  };
  F.formatSavedAt = function (ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    const hm = F.formatTime(d);
    if (sameDay) return '最近保存 ' + hm;
    return '最近保存 ' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + hm;
  };

  /* ---------- 示例：请假审批流程 ---------- */
  F.createBlankDoc = function () {
    const doc = {
      app: F.APP, version: F.VERSION, savedAt: 0,
      nodes: [], edges: [], view: F.defaultView()
    };
    const meta = F.SHAPES.start;
    const node = F.createNode('start', {
      id: 'n_start', x: -meta.w / 2, y: -meta.h / 2,
      text: '<p>开始</p>'
    });
    doc.nodes.push(node);
    return doc;
  };

  F.sampleDoc = function () {
    const doc = { app: F.APP, version: F.VERSION, savedAt: 0, nodes: [], edges: [], view: F.defaultView() };
    const N = function (o) { doc.nodes.push(F.createNode(o.shape, o)); };
    const E = function (o) { doc.edges.push(F.createEdge(o.from, o.to, o)); };
    const cstyle = function (i) {
      const p = F.CONTAINER_PALETTE[i];
      return { fill: p.fill, band: p.band, stroke: p.stroke, strokeWidth: 1.4, dash: 'solid', textColor: p.text };
    };

    /* 四条横向泳道 */
    N({ id: 'n_lane_emp', shape: 'lane-h', x: 40, y: 40, w: 1040, h: 160, text: '<p>员工</p>', style: cstyle(0) });
    N({ id: 'n_lane_mgr', shape: 'lane-h', x: 40, y: 212, w: 1040, h: 160, text: '<p>直属主管</p>', style: cstyle(4) });
    N({ id: 'n_lane_hr', shape: 'lane-h', x: 40, y: 384, w: 1040, h: 160, text: '<p>人事行政</p>', style: cstyle(3) });
    N({ id: 'n_lane_gm', shape: 'lane-h', x: 40, y: 556, w: 1040, h: 160, text: '<p>总经理</p>', style: cstyle(2) });

    /* 员工泳道 */
    N({
      id: 'n_apply', shape: 'start', x: 108, y: 116, w: 116, h: 48, parent: 'n_lane_emp',
      text: '<p>发起请假</p>'
    });
    N({
      id: 'n_fill', shape: 'process', x: 280, y: 108, w: 176, h: 64, parent: 'n_lane_emp',
      text: '<p><strong>填写请假单</strong></p><p>事由 · 时间 · 交接人</p>'
    });
    N({
      id: 'n_tip', shape: 'note', x: 620, y: 102, w: 232, h: 70, parent: 'n_lane_emp',
      text: '<p><strong>小提示</strong></p><p>请假超过 <span style="background-color:#ffe58a">3 天</span> 需总经理审批</p>',
      style: { fill: '#fff2c6', stroke: '#d9c27a' }
    });

    /* 直属主管泳道 */
    N({ id: 'n_mgr', shape: 'decision', x: 280, y: 276, w: 156, h: 80, parent: 'n_lane_mgr', text: '<p>主管审批</p>' });
    N({
      id: 'n_back', shape: 'process', x: 92, y: 290, w: 116, h: 52, parent: 'n_lane_mgr',
      text: '<p>退回修改</p>', style: { fill: '#ffdce2', stroke: '#d67a8c', textColor: '#4a2b33' }
    });

    /* 人事行政泳道 */
    N({ id: 'n_days', shape: 'decision', x: 273, y: 448, w: 170, h: 80, parent: 'n_lane_hr', text: '<p>请假超过 3 天？</p>' });
    N({
      id: 'n_record', shape: 'process', x: 560, y: 462, w: 132, h: 52, parent: 'n_lane_hr',
      text: '<p>人事备案</p>', style: { fill: '#d8eafa', stroke: '#5b8fc9', textColor: '#1f3448' }
    });
    N({ id: 'n_end', shape: 'start', x: 800, y: 464, w: 112, h: 48, parent: 'n_lane_hr', text: '<p>流程结束</p>' });

    /* 总经理泳道 */
    N({
      id: 'n_gm', shape: 'process', x: 283, y: 632, w: 150, h: 56, parent: 'n_lane_gm',
      text: '<p>总经理审批</p>', style: { fill: '#ffe5d0', stroke: '#d9945a', textColor: '#4a3320' }
    });

    /* 连线 */
    E({ id: 'e_1', from: { node: 'n_apply', anchor: 'auto' }, to: { node: 'n_fill', anchor: 'auto' } });
    E({ id: 'e_2', from: { node: 'n_fill', anchor: 'auto' }, to: { node: 'n_mgr', anchor: 'auto' }, label: '<p>提交</p>' });
    E({ id: 'e_3', from: { node: 'n_mgr', anchor: 'l' }, to: { node: 'n_back', anchor: 'r' }, label: '<p>驳回</p>' });
    E({
      id: 'e_4', from: { node: 'n_back', anchor: 'l' }, to: { node: 'n_apply', anchor: 'l' },
      label: '<p>修改重提</p>', style: { stroke: '#c07a8a', dash: 'dashed' }
    });
    E({ id: 'e_5', from: { node: 'n_mgr', anchor: 'auto' }, to: { node: 'n_days', anchor: 'auto' }, label: '<p>同意</p>' });
    E({ id: 'e_6', from: { node: 'n_days', anchor: 'auto' }, to: { node: 'n_record', anchor: 'auto' }, label: '<p>否</p>' });
    E({ id: 'e_7', from: { node: 'n_days', anchor: 'auto' }, to: { node: 'n_gm', anchor: 'auto' }, label: '<p>是</p>' });
    E({
      id: 'e_8', from: { node: 'n_gm', anchor: 'auto' }, to: { node: 'n_record', anchor: 'auto' },
      label: '<p>批准</p>', style: { stroke: '#5b8fc9' }
    });
    E({ id: 'e_9', from: { node: 'n_record', anchor: 'auto' }, to: { node: 'n_end', anchor: 'auto' } });

    return F.sanitizeDoc(doc);
  };
})();
