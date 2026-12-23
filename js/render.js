/* 流程图 · 渲染：SVG 画布 / 辅助层 / 属性面板 / 多选工具条 / 形状面板 */
(function () {
  'use strict';
  const F = window.Flow;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const XHTML_NS = 'http://www.w3.org/1999/xhtml';

  const $ = function (id) { return document.getElementById(id); };

  F.state = {
    doc: null,
    tabs: [],
    activeTabId: null,
    selection: { nodes: [], edges: [] },
    editing: null,
    drag: null,
    hover: null,
    prefs: { grid: true, snap: true, align: true },
    readOnly: false,
    zoomLabel: '100%'
  };

  /* ---------- 坐标换算 ---------- */
  F.w2s = function (x, y) {
    const v = F.state.doc.view;
    return { x: x * v.zoom + v.x, y: y * v.zoom + v.y };
  };
  F.s2w = function (x, y) {
    const v = F.state.doc.view;
    return { x: (x - v.x) / v.zoom, y: (y - v.y) / v.zoom };
  };
  F.canvasSize = function () {
    const el = $('canvas-wrap');
    return { w: el.clientWidth, h: el.clientHeight };
  };

  /* ---------- 节点渲染 ---------- */
  function dashArray(style, isoContainer) {
    if (style.dash !== 'dashed') return '';
    return isoContainer ? '6 5' : '6 5';
  }

  function nodeInnerSvg(node) {
    const st = node.style;
    const geo = F.geometryOf(node);
    let out = '';
    const sw = st.strokeWidth;
    const isCont = F.isContainer(node.shape);
    const dash = dashArray(st, isCont);
    const dashAttr = dash ? ' stroke-dasharray="' + dash + '"' : '';

    if (node.shape === 'text') {
      /* 纯文本：无边框无填充 */
    } else if (isCont) {
      geo.paths.forEach(function (p) {
        if (p.role === 'frame') {
          out += '<path class="node-shape" pointer-events="stroke" d="' + p.d + '" fill="' + st.fill + '" stroke="' + st.stroke + '" stroke-width="' + sw + '"' + dashAttr + ' stroke-linejoin="round" stroke-linecap="round"/>';
        } else if (p.role === 'band') {
          out += '<path class="node-extra" pointer-events="all" d="' + p.d + '" fill="' + st.band + '" stroke="none"/>';
        }
      });
      geo.deco.forEach(function (d) {
        out += '<path class="node-extra" pointer-events="none" d="' + d + '" fill="none" stroke="' + st.stroke + '" stroke-width="' + Math.max(1, sw * 0.8) + '" stroke-linecap="round" opacity="0.55"/>';
      });
      if (node.shape === 'group') {
        out += '<rect class="container-grip" x="0" y="0" width="' + F.round2(Math.min(node.w, 200)) + '" height="' + F.round2(Math.min(32, node.h)) + '" fill="transparent" pointer-events="all"/>';
      }
    } else {
      geo.paths.forEach(function (p) {
        out += '<path class="node-shape" d="' + p.d + '" fill="' + st.fill + '" stroke="' + st.stroke + '" stroke-width="' + sw + '"' + dashAttr + ' stroke-linejoin="round" stroke-linecap="round"/>';
      });
      geo.deco.forEach(function (d) {
        out += '<path class="node-extra" d="' + d + '" fill="none" stroke="' + st.stroke + '" stroke-width="' + Math.max(1, sw * 0.85) + '" stroke-linecap="round" stroke-linejoin="round" opacity="0.85"/>';
      });
    }

    const tb = geo.textBox;
    const alignCls = st.align === 'left' ? ' align-left' : st.align === 'right' ? ' align-right' : '';
    const titleCls = isCont ? ' container-title' : '';
    const fs = st.fontSize || (isCont ? 13 : 14);
    const styleStr = 'padding:0;font-size:' + fs + 'px;color:' + st.textColor + ';';
    const html = node.text || '';
    out += '<foreignObject class="node-fo" x="' + F.round2(tb.x) + '" y="' + F.round2(tb.y) + '" width="' + F.round2(tb.w) + '" height="' + F.round2(tb.h) + '">' +
      '<div xmlns="' + XHTML_NS + '" class="node-text rich-text' + alignCls + titleCls + '" style="' + styleStr + '">' + html + '</div>' +
      '</foreignObject>';
    return out;
  }

  /* ---------- 连线箭头 ---------- */
  function arrowMarkup(route, edge) {
    const sw = edge.style.strokeWidth || 1.5;
    const color = edge.style.stroke;
    const size = 7 + sw * 2;
    const half = size * 0.44;
    let out = '';
    function build(point, dir, kind) {
      if (!kind || kind === 'none') return '';
      if (!dir || (!dir.x && !dir.y)) return '';
      const l = Math.hypot(dir.x, dir.y) || 1;
      const ux = dir.x / l, uy = dir.y / l;
      const bx = point.x - ux * size, by = point.y - uy * size;
      const px = -uy, py = ux;
      const p1 = { x: bx + px * half, y: by + py * half };
      const p2 = { x: bx - px * half, y: by - py * half };
      const d = 'M ' + F.round2(point.x) + ' ' + F.round2(point.y) + ' L ' + F.round2(p1.x) + ' ' + F.round2(p1.y) + ' L ' + F.round2(p2.x) + ' ' + F.round2(p2.y) + ' Z';
      if (kind === 'open') {
        return '<path class="edge-arrow" d="' + d + '" fill="#ffffff" stroke="' + color + '" stroke-width="1.4" stroke-linejoin="round"/>';
      }
      return '<path class="edge-arrow" d="' + d + '" fill="' + color + '" stroke="' + color + '" stroke-width="1" stroke-linejoin="round"/>';
    }
    out += build(route.start, route.startDir, edge.style.arrowStart);
    out += build(route.end, route.endDir, edge.style.arrowEnd);
    return out;
  }

  /* ---------- 画布 SVG ---------- */
  F.renderCanvas = function () {
    const doc = F.state.doc;
    if (!doc) return;
    const viewport = $('viewport');
    const view = doc.view;
    viewport.setAttribute('transform', 'translate(' + F.round2(view.x) + ',' + F.round2(view.y) + ') scale(' + F.round2(view.zoom) + ')');

    const nodeMap = {};
    doc.nodes.forEach(function (n) { nodeMap[n.id] = n; });
    const selNodes = F.state.selection.nodes;
    const selEdges = F.state.selection.edges;
    const selNodeSet = {};
    selNodes.forEach(function (id) { selNodeSet[id] = true; });
    const selEdgeSet = {};
    selEdges.forEach(function (id) { selEdgeSet[id] = true; });

    let svg = '';

    /* 1. 容器层（外层先画） */
    const containers = doc.nodes.filter(function (n) { return F.isContainer(n.shape); });
    containers.sort(function (a, b) {
      const da = F.depthOf(a, nodeMap), db = F.depthOf(b, nodeMap);
      return da - db;
    });
    svg += '<g class="layer-containers">';
    containers.forEach(function (n) {
      svg += '<g class="node container-node" data-id="' + n.id + '" transform="translate(' + F.round2(n.x) + ',' + F.round2(n.y) + ')">' + nodeInnerSvg(n) + '</g>';
    });
    svg += '</g>';

    /* 2. 连线层 */
    svg += '<g class="layer-edges">';
    const routes = {};
    doc.edges.forEach(function (e) {
      const r = F.edgeRoute(e, nodeMap);
      if (!r) return;
      routes[e.id] = r;
      svg += '<g class="edge" data-edge="' + e.id + '">';
      svg += '<path class="edge-sel" d="' + r.d + '" fill="none" stroke="rgba(63,127,181,0.32)" stroke-width="' + (e.style.strokeWidth + 5) + '" stroke-linecap="round" stroke-linejoin="round"/>';
      svg += '<path class="edge-path" data-edge="' + e.id + '" d="' + r.d + '" stroke="' + e.style.stroke + '" stroke-width="' + e.style.strokeWidth + '"' + (e.style.dash === 'dashed' ? ' stroke-dasharray="6 5"' : '') + '/>';
      svg += arrowMarkup(r, e);
      svg += '<path class="edge-hit" data-edge="' + e.id + '" d="' + r.d + '"/>';
      svg += '</g>';
    });
    svg += '</g>';

    /* 3. 普通节点层 */
    svg += '<g class="layer-nodes">';
    doc.nodes.forEach(function (n) {
      if (F.isContainer(n.shape)) return;
      svg += '<g class="node" data-id="' + n.id + '" transform="translate(' + F.round2(n.x) + ',' + F.round2(n.y) + ')">' + nodeInnerSvg(n) + '</g>';
    });
    svg += '</g>';

    /* 4. 连线标签层（在节点之上，保证可点击） */
    svg += '<g class="layer-edge-labels">';
    doc.edges.forEach(function (e) {
      if (!e.label) return;
      const r = routes[e.id];
      if (!r) return;
      const size = F.labelSizeOf(e);
      if (!size.w) return;
      const lw = size.w + 2, lh = size.h + 2;
      const x = r.labelPoint.x - lw / 2;
      const y = r.labelPoint.y - lh / 2;
      svg += '<foreignObject class="edge-label-fo' + (selEdgeSet[e.id] ? ' is-selected' : '') + '" data-edge="' + e.id + '" x="' + F.round2(x) + '" y="' + F.round2(y) + '" width="' + lw + '" height="' + lh + '">' +
        '<div xmlns="' + XHTML_NS + '" class="edge-label-wrap"><div class="edge-label-box rich-text">' + e.label + '</div></div>' +
        '</foreignObject>';
    });
    svg += '</g>';

    viewport.innerHTML = svg;
    F.syncViewportSelection();

    /* 网格背景 */
    const grid = $('grid-bg');
    grid.classList.toggle('is-off', !F.state.prefs.grid);
    const gs = F.GRID * view.zoom;
    grid.style.backgroundSize = gs + 'px ' + gs + 'px';
    grid.style.backgroundPosition = (view.x % gs) + 'px ' + (view.y % gs) + 'px';
  };

  /* ---------- 辅助层（屏幕坐标） ---------- */
  F.renderOverlay = function () {
    const doc = F.state.doc;
    if (!doc) return;
    const overlay = $('overlay');
    const sel = F.state.selection;
    const nodeMap = {};
    doc.nodes.forEach(function (n) { nodeMap[n.id] = n; });
    const readOnly = F.state.readOnly;
    const editing = F.state.editing;
    const drag = F.state.drag;
    let svg = '';

    /* 拖动时的对齐线 */
    if (drag && drag.alignLines) {
      drag.alignLines.forEach(function (l) {
        const a = F.w2s(l.x1, l.y1), b = F.w2s(l.x2, l.y2);
        svg += '<line class="align-line" x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '"/>';
      });
    }

    /* 选中框 */
    sel.nodes.forEach(function (id) {
      const n = nodeMap[id];
      if (!n) return;
      const p = F.w2s(n.x, n.y);
      const w = n.w * doc.view.zoom, h = n.h * doc.view.zoom;
      const single = sel.nodes.length === 1 && sel.edges.length === 0;
      if (editing && editing.kind === 'node' && editing.id === id) return;
      svg += '<rect class="sel-box' + (single ? ' is-single' : '') + '" x="' + (p.x - 3) + '" y="' + (p.y - 3) + '" width="' + (w + 6) + '" height="' + (h + 6) + '" rx="6"/>';
    });

    /* 选中连线端点手柄 */
    if (!readOnly && !editing && sel.edges.length === 1 && sel.nodes.length === 0) {
      const e = doc.edges.find(function (x) { return x.id === sel.edges[0]; });
      if (e) {
        const r = F.edgeRoute(e, nodeMap);
        if (r) {
          const s = F.w2s(r.start.x, r.start.y), t = F.w2s(r.end.x, r.end.y);
          svg += '<circle class="edge-end" data-end="from" cx="' + s.x + '" cy="' + s.y + '" r="5.5"/>';
          svg += '<circle class="edge-end" data-end="to" cx="' + t.x + '" cy="' + t.y + '" r="5.5"/>';
        }
      }
    }

    /* 连接桩 + 缩放手柄（单选且非只读、非编辑） */
    if (!readOnly && !editing && sel.nodes.length === 1 && sel.edges.length === 0) {
      const n = nodeMap[sel.nodes[0]];
      if (n) {
        const z = doc.view.zoom;
        const isCont = F.isContainer(n.shape);
        if (!isCont) {
          ['t', 'r', 'b', 'l'].forEach(function (a) {
            const ap = F.anchorPoint(n, a);
            const p = F.w2s(ap.x, ap.y);
            svg += '<circle class="port" data-port="' + a + '" data-node="' + n.id + '" cx="' + p.x + '" cy="' + p.y + '" r="5"/>';
          });
        }
        /* 只保留 4 个角控制点，把四边中点留给连接桩，避免重叠 */
        const handles = [
          ['nw', 0, 0, 'nwse-resize'], ['ne', 1, 0, 'nesw-resize'],
          ['se', 1, 1, 'nwse-resize'], ['sw', 0, 1, 'nesw-resize']
        ];
        handles.forEach(function (hd) {
          const p = F.w2s(n.x + n.w * hd[1], n.y + n.h * hd[2]);
          svg += '<rect class="handle" data-handle="' + hd[0] + '" data-node="' + n.id + '" x="' + (p.x - 4) + '" y="' + (p.y - 4) + '" width="8" height="8" rx="2" style="cursor:' + hd[3] + '"/>';
        });
      }
    }

    /* 交互中的临时态 */
    if (drag) {
      if (drag.type === 'marquee' && drag.rect) {
        svg += '<rect class="marquee" x="' + drag.rect.x + '" y="' + drag.rect.y + '" width="' + drag.rect.w + '" height="' + drag.rect.h + '"/>';
      }
      if (drag.type === 'edge-create' || drag.type === 'edge-reconnect') {
        const a = drag.startScreen, b = drag.cursorScreen;
        if (a && b) {
          svg += '<path class="temp-edge" d="M ' + a.x + ' ' + a.y + ' L ' + b.x + ' ' + b.y + '"/>';
        }
        let target = null;
        if (drag.targetNodeId && nodeMap[drag.targetNodeId]) target = nodeMap[drag.targetNodeId];
        if (target) {
          const p = F.w2s(target.x - 4, target.y - 4);
          svg += '<rect class="drop-hint" x="' + p.x + '" y="' + p.y + '" width="' + (target.w * doc.view.zoom + 8) + '" height="' + (target.h * doc.view.zoom + 8) + '" rx="10"/>';
        }
      }
      if (drag.type === 'edge-create' && drag.blankNew) {
        const nb = drag.blankNew;
        const p = F.w2s(nb.x, nb.y);
        svg += '<rect class="temp-node" x="' + p.x + '" y="' + p.y + '" width="' + (nb.w * doc.view.zoom) + '" height="' + (nb.h * doc.view.zoom) + '" rx="10"/>';
      }
    }

    overlay.innerHTML = svg;
  };

  /* ---------- 形状面板 ---------- */
  F.initShapePanel = function () {
    const list = $('shape-list');
    const cats = [
      { title: '基础', shapes: ['start', 'process', 'decision', 'io', 'document', 'database'] },
      { title: '更多', shapes: ['subprocess', 'delay', 'manual', 'note', 'circle', 'text'] },
      { title: '容器', shapes: ['group', 'lane-h', 'lane-v'] }
    ];
    let html = '';
    cats.forEach(function (cat) {
      html += '<div class="shape-cat">' + cat.title + '</div><div class="shape-grid">';
      cat.shapes.forEach(function (s) {
        const meta = F.SHAPES[s];
        const cont = F.isContainer(s);
        html += '<button class="shape-item' + (cont ? ' is-container' : '') + '" data-shape="' + s + '" draggable="true" title="点击添加「' + meta.label + '」，或拖到画布">' +
          F.shapeIconSvg(s, 3) + '<span>' + meta.label + '</span></button>';
      });
      html += '</div>';
    });
    list.innerHTML = html;
  };

  /* ---------- 属性面板 ---------- */
  function toHex(c, fallback) {
    if (typeof c === 'string') {
      const s = c.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
      if (/^#[0-9a-fA-F]{3}$/.test(s)) {
        return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
      }
    }
    return fallback;
  }

  function selectHtml(prop, options, value) {
    let h = '<select class="prop-select" data-prop="' + prop + '">';
    options.forEach(function (o) {
      h += '<option value="' + o[0] + '"' + (String(o[0]) === String(value) ? ' selected' : '') + '>' + o[1] + '</option>';
    });
    return h + '</select>';
  }

  function segHtml(prop, options, value, cls) {
    let h = '<div class="seg' + (cls ? ' ' + cls : '') + '">';
    options.forEach(function (o) {
      h += '<button type="button" class="seg-btn' + (String(o[0]) === String(value) ? ' is-active' : '') + '" data-prop="' + prop + '" data-val="' + o[0] + '" title="' + (o[2] || o[1]) + '">' + (o[2] || o[1]) + '</button>';
    });
    return h + '</div>';
  }

  function swatchesHtml(prop, palette, fill, stroke) {
    let h = '<div class="swatches">';
    palette.forEach(function (p, i) {
      const active = fill && stroke && p.fill && (fill.toLowerCase() === p.fill.toLowerCase()) && (stroke.toLowerCase() === p.stroke.toLowerCase());
      const bg = p.fill === 'none' ? '#ffffff' : p.fill;
      h += '<button type="button" class="swatch' + (active ? ' is-active' : '') + '" data-prop="' + prop + '" data-idx="' + i + '" title="' + p.name + '" style="background:' + bg + '"></button>';
    });
    return h + '</div>';
  }

  function toggleRow(label, key, on) {
    return '<div class="switch-row"><span>' + label + '</span><button type="button" class="toggle' + (on ? ' is-on' : '') + '" data-toggle="' + key + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="' + label + '"></button></div>';
  }

  function canvasPanelHtml() {
    const p = F.state.prefs;
    return '<div class="prop-group">' +
      toggleRow('显示网格', 'grid', p.grid) +
      toggleRow('吸附到网格', 'snap', p.snap) +
      toggleRow('对齐辅助线', 'align', p.align) +
      '</div><div class="prop-hr"></div>' +
      '<div class="prop-group"><button type="button" class="prop-btn" data-prop="fit">适应画布</button>' +
      '<div class="prop-btn-row"><button type="button" class="prop-btn" data-prop="help">快捷键与帮助</button></div>' +
      '<p class="prop-note">拖动空白平移画布，Ctrl + 滚轮缩放；从节点边上的圆点拖出连线；选中节点后按 Tab / Enter 快速续接下一步。</p></div>';
  }

  function nodePanelHtml(n) {
    const st = n.style;
    const isCont = F.isContainer(n.shape);
    const isText = n.shape === 'text';
    let h = '';
    if (isCont) {
      h += '<div class="prop-group"><div class="prop-label">容器类型</div>' +
        selectHtml('ctshape', [['group', '分组'], ['lane-h', '横向泳道'], ['lane-v', '纵向泳道']], n.shape) + '</div>';
      h += '<div class="prop-group"><div class="prop-label">配色</div>' +
        swatchesHtml('cpalette', F.CONTAINER_PALETTE, st.fill, st.stroke) +
        '<div class="color-row">' +
        '<label class="color-field">底色<input type="color" data-prop="fill" value="' + toHex(st.fill, '#f8f5ff') + '"></label>' +
        '<label class="color-field">标题条<input type="color" data-prop="band" value="' + toHex(st.band, '#ece5fb') + '"></label>' +
        '<label class="color-field">文字<input type="color" data-prop="text" value="' + toHex(st.textColor, '#3a3152') + '"></label>' +
        '</div></div>';
    } else {
      h += '<div class="prop-group"><div class="prop-label">形状</div>' +
        selectHtml('shape', F.NODE_SHAPES.map(function (s) { return [s, F.SHAPES[s].label]; }), n.shape) + '</div>';
      h += '<div class="prop-group"><div class="prop-label">配色</div>' +
        swatchesHtml('palette', F.PALETTE, isText ? '' : st.fill, isText ? '' : st.stroke) +
        (isText ? '' : '<div class="color-row">' +
          '<label class="color-field">填充<input type="color" data-prop="fill" value="' + toHex(st.fill, '#e6dcfb') + '"></label>' +
          '<label class="color-field">边框<input type="color" data-prop="stroke" value="' + toHex(st.stroke, '#8a72cf') + '"></label>' +
          '</div>') +
        '<div class="color-row"><label class="color-field">文字<input type="color" data-prop="text" value="' + toHex(st.textColor, '#352d4a') + '"></label></div>' +
        '</div>';
      if (!isText) {
        h += '<div class="prop-group"><div class="prop-label">边框</div>' +
          selectHtml('bw', [['1', '细 1 px'], ['1.5', '常规 1.5 px'], ['2', '中 2 px'], ['3', '粗 3 px']], String(st.strokeWidth)) +
          '<div style="height:6px"></div>' +
          segHtml('dash', [['solid', '实线'], ['dashed', '虚线']], st.dash) + '</div>';
      }
    }
    h += '<div class="prop-group"><div class="prop-label">文字</div>' +
      selectHtml('font', [['12', '12 px'], ['13', '13 px'], ['14', '14 px'], ['16', '16 px'], ['18', '18 px'], ['20', '20 px'], ['24', '24 px'], ['28', '28 px']], String(st.fontSize)) +
      '<div style="height:6px"></div>' +
      segHtml('align', [['left', '左'], ['center', '中'], ['right', '右']], st.align) + '</div>';
    h += '<div class="prop-hr"></div><div class="prop-group"><div class="prop-label">层级</div><div class="prop-btn-row">' +
      '<button type="button" class="prop-btn" data-prop="zlevel" data-val="top" title="置于顶层">置顶</button>' +
      '<button type="button" class="prop-btn" data-prop="zlevel" data-val="up" title="上移一层">上移</button>' +
      '<button type="button" class="prop-btn" data-prop="zlevel" data-val="down" title="下移一层">下移</button>' +
      '<button type="button" class="prop-btn" data-prop="zlevel" data-val="bottom" title="置于底层">置底</button>' +
      '</div>' +
      '<div class="prop-btn-row" style="margin-top:6px"><button type="button" class="prop-btn is-danger" data-prop="delete">' + (isCont ? '删除容器（保留内部节点）' : '删除节点') + '</button></div></div>';
    return h;
  }

  function edgePanelHtml(e) {
    const st = e.style;
    const hasLabel = !!e.label;
    return '<div class="prop-group"><div class="prop-label">连线类型</div>' +
      segHtml('routing', [['ortho', '折线'], ['straight', '直线'], ['curve', '曲线']], e.routing) + '</div>' +
      '<div class="prop-group"><div class="prop-label">箭头</div>' +
      '<div class="prop-label" style="margin-bottom:3px"><small>起点</small></div>' +
      selectHtml('arrow-start', [['none', '无'], ['arrow', '实心箭头'], ['open', '空心箭头']], st.arrowStart) +
      '<div class="prop-label" style="margin:6px 0 3px"><small>终点</small></div>' +
      selectHtml('arrow-end', [['none', '无'], ['arrow', '实心箭头'], ['open', '空心箭头']], st.arrowEnd) + '</div>' +
      '<div class="prop-group"><div class="prop-label">线条</div>' +
      swatchesHtml('edge-palette', F.EDGE_PALETTE.map(function (p) { return { name: p.name, fill: p.color, stroke: p.color }; }), st.stroke, st.stroke) +
      '<div class="color-row"><label class="color-field">颜色<input type="color" data-prop="edge-color" value="' + toHex(st.stroke, '#9a90ad') + '"></label></div>' +
      '<div style="height:6px"></div>' +
      selectHtml('edge-bw', [['1', '细 1 px'], ['1.5', '常规 1.5 px'], ['2', '中 2 px'], ['3', '粗 3 px']], String(st.strokeWidth)) +
      '<div style="height:6px"></div>' +
      segHtml('edge-dash', [['solid', '实线'], ['dashed', '虚线']], st.dash) + '</div>' +
      '<div class="prop-group"><div class="prop-label">标签</div>' +
      '<button type="button" class="prop-btn" data-prop="edit-label">' + (hasLabel ? '编辑标签' : '添加标签') + '</button>' +
      (hasLabel ? '<div class="prop-btn-row" style="margin-top:6px"><button type="button" class="prop-btn" data-prop="clear-label">移除标签</button></div>' : '') +
      '</div>' +
      '<div class="prop-hr"></div><div class="prop-group"><button type="button" class="prop-btn is-danger" data-prop="delete">删除连线</button></div>';
  }

  function multiNodesPanelHtml(nodes) {
    const allCont = nodes.every(function (n) { return F.isContainer(n.shape); });
    const noneCont = nodes.every(function (n) { return !F.isContainer(n.shape); });
    let h = '<div class="prop-group"><div class="prop-label">已选 ' + nodes.length + ' 个' + (allCont ? '容器' : '节点') + '</div>';
    if (allCont || noneCont) {
      const pal = allCont ? F.CONTAINER_PALETTE : F.PALETTE;
      const prop = allCont ? 'cpalette' : 'palette';
      h += '<div class="prop-label" style="margin-top:6px">批量配色</div>' + swatchesHtml(prop, pal, '', '') + '</div>';
    }
    h += '<p class="prop-note">对齐、等距分布与层级在画布上方工具条操作。</p>';
    h += '<div class="prop-hr"></div><div class="prop-group"><button type="button" class="prop-btn is-danger" data-prop="delete">删除选中项</button></div>';
    return h;
  }

  function multiEdgesPanelHtml(edges) {
    return '<div class="prop-group"><div class="prop-label">已选 ' + edges.length + ' 条连线</div>' +
      '<div class="prop-label" style="margin-top:6px">线条颜色</div>' +
      swatchesHtml('edge-palette', F.EDGE_PALETTE.map(function (p) { return { name: p.name, fill: p.color, stroke: p.color }; }), '', '') +
      '<div style="height:8px"></div>' +
      segHtml('edge-dash', [['solid', '实线'], ['dashed', '虚线']], '') + '</div>' +
      '<div class="prop-hr"></div><div class="prop-group"><button type="button" class="prop-btn is-danger" data-prop="delete">删除选中连线</button></div>';
  }

  F.renderPropPanel = function () {
    const body = $('prop-body');
    const titleEl = $('prop-title');
    const doc = F.state.doc;
    if (!doc) return;
    const nodeMap = {};
    doc.nodes.forEach(function (n) { nodeMap[n.id] = n; });
    const nodes = F.state.selection.nodes.map(function (id) { return nodeMap[id]; }).filter(Boolean);
    const edges = F.state.selection.edges.map(function (id) { return doc.edges.find(function (e) { return e.id === id; }); }).filter(Boolean);
    let title = '画布', html = '';
    if (nodes.length === 1 && edges.length === 0) {
      title = F.isContainer(nodes[0].shape) ? '容器' : '节点';
      html = nodePanelHtml(nodes[0]);
    } else if (nodes.length > 1 && edges.length === 0) {
      title = '多选';
      html = multiNodesPanelHtml(nodes);
    } else if (edges.length === 1 && nodes.length === 0) {
      title = '连线';
      html = edgePanelHtml(edges[0]);
    } else if (edges.length > 1 && nodes.length === 0) {
      title = '多选';
      html = multiEdgesPanelHtml(edges);
    } else if (nodes.length || edges.length) {
      title = '多选';
      html = '<div class="prop-group"><div class="prop-label">已选 ' + (nodes.length + edges.length) + ' 项</div>' +
        '<p class="prop-note">同时选中了节点与连线，可拖动整体移动，或删除选中项。</p></div>' +
        '<div class="prop-hr"></div><div class="prop-group"><button type="button" class="prop-btn is-danger" data-prop="delete">删除选中项</button></div>';
    } else {
      html = canvasPanelHtml();
    }
    if (titleEl.textContent !== title) titleEl.textContent = title;
    body.innerHTML = html;
  };

  /* ---------- 多选工具条 ---------- */
  const MB_ICONS = {
    left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 3v18"/><rect x="7" y="6" width="12" height="4.2" rx="1.2" fill="currentColor" stroke="none"/><rect x="7" y="13.8" width="8" height="4.2" rx="1.2" fill="currentColor" stroke="none"/></svg>',
    hcenter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v18"/><rect x="6" y="6" width="12" height="4.2" rx="1.2" fill="currentColor" stroke="none"/><rect x="8" y="13.8" width="8" height="4.2" rx="1.2" fill="currentColor" stroke="none"/></svg>',
    right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20 3v18"/><rect x="5" y="6" width="12" height="4.2" rx="1.2" fill="currentColor" stroke="none"/><rect x="9" y="13.8" width="8" height="4.2" rx="1.2" fill="currentColor" stroke="none"/></svg>',
    top: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 4h18"/><rect x="6" y="7" width="4.2" height="12" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.8" y="7" width="4.2" height="8" rx="1.2" fill="currentColor" stroke="none"/></svg>',
    vcenter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12h18"/><rect x="6" y="6" width="4.2" height="12" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.8" y="8" width="4.2" height="8" rx="1.2" fill="currentColor" stroke="none"/></svg>',
    bottom: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 20h18"/><rect x="6" y="5" width="4.2" height="12" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.8" y="9" width="4.2" height="8" rx="1.2" fill="currentColor" stroke="none"/></svg>',
    disth: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4v16M20 4v16"/><rect x="10" y="7" width="4" height="10" rx="1.2" fill="currentColor" stroke="none"/></svg>',
    distv: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4h16M4 20h16"/><rect x="7" y="10" width="10" height="4" rx="1.2" fill="currentColor" stroke="none"/></svg>',
    ztop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V6"/><path d="m6 12 6-6 6 6"/><path d="M5 21h14"/></svg>',
    zbottom: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v13"/><path d="m6 12 6 6 6-6"/><path d="M5 3h14"/></svg>',
    zup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 14 6-6 6 6"/></svg>',
    zdown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 10 6 6 6-6"/></svg>',
    del: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6.5 7l1 12.5h9L17.5 7"/><path d="M10 11v5M14 11v5"/></svg>'
  };

  F.renderMultiBar = function () {
    const bar = $('multi-bar');
    const doc = F.state.doc;
    if (!doc) return;
    const total = F.state.selection.nodes.length + F.state.selection.edges.length;
    if (F.state.readOnly || F.state.editing || total < 2 || F.state.selection.nodes.length < 2) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    const btn = function (act, icon, title, extra) {
      return '<button type="button" class="mb-btn' + (extra || '') + '" data-act="' + act + '" title="' + title + '" aria-label="' + title + '">' + MB_ICONS[icon] + '</button>';
    };
    bar.innerHTML = '<span class="mb-count">已选 ' + F.state.selection.nodes.length + ' 项</span>' +
      btn('align:left', 'left', '左对齐') + btn('align:hcenter', 'hcenter', '水平居中') + btn('align:right', 'right', '右对齐') +
      btn('align:top', 'top', '顶对齐') + btn('align:vcenter', 'vcenter', '垂直居中') + btn('align:bottom', 'bottom', '底对齐') +
      '<span class="mb-sep"></span>' +
      btn('dist:h', 'disth', '水平等距（至少 3 个）') + btn('dist:v', 'distv', '垂直等距（至少 3 个）') +
      '<span class="mb-sep"></span>' +
      btn('z:top', 'ztop', '置于顶层') + btn('z:up', 'zup', '上移一层') + btn('z:down', 'zdown', '下移一层') + btn('z:bottom', 'zbottom', '置于底层') +
      '<span class="mb-sep"></span>' +
      btn('del', 'del', '删除选中项', ' is-danger');
  };

  /* ---------- 工具栏与状态 ---------- */
  F.updateZoomLabel = function () {
    const doc = F.state.doc;
    if (!doc) return;
    const z = doc.view.zoom;
    const label = Math.round(z * 100) + '%';
    const el = $('zoom-label');
    if (el) el.textContent = label;
    F.state.zoomLabel = label;
  };

  F.updateToolbarState = function () {
    const st = F.state;
    const undo = $('btn-undo'), redo = $('btn-redo');
    if (undo) undo.disabled = F.state.readOnly || !F.history || !F.history.canUndo();
    if (redo) redo.disabled = F.state.readOnly || !F.history || !F.history.canRedo();
    const ro = $('readonly-badge');
    if (ro) ro.hidden = !st.readOnly;
    document.documentElement.classList.toggle('is-view-only', !!st.readOnly);
  };

  /* 只切换选中相关 class（不重建节点/标签 DOM，保证双击等交互不受影响） */
  F.syncViewportSelection = function () {
    const vp = $('viewport');
    if (!vp) return;
    const eSet = {};
    F.state.selection.edges.forEach(function (id) { eSet[id] = true; });
    Array.prototype.forEach.call(vp.querySelectorAll('.edge'), function (g) {
      g.classList.toggle('is-selected', !!eSet[g.getAttribute('data-edge')]);
    });
    Array.prototype.forEach.call(vp.querySelectorAll('.edge-label-fo'), function (g) {
      g.classList.toggle('is-selected', !!eSet[g.getAttribute('data-edge')]);
    });
  };

  /* 仅选择变化时使用：不重建 viewport（节点、连线、标签元素保持不变） */
  F.renderSelectionUi = function () {
    if (!F.state.doc) return;
    F.syncViewportSelection();
    F.renderOverlay();
    F.renderPropPanel();
    F.renderMultiBar();
    F.updateToolbarState();
  };

  F.renderAll = function () {
    if (!F.state.doc) return;
    F.renderCanvas();
    F.renderOverlay();
    F.renderPropPanel();
    F.renderMultiBar();
    F.updateZoomLabel();
    F.updateToolbarState();
    if (F.updateLastSaved) F.updateLastSaved();
    if (F.updateAutoSaveUi) F.updateAutoSaveUi();
  };

  /* 纯画布重绘（拖动等高频操作） */
  F.renderScene = function () {
    F.renderCanvas();
    F.renderOverlay();
  };

  /* 选中框 DOM 移除（拖动时如需要） —— 未使用，保留接口 */
  F.SVG_NS = SVG_NS;
})();
