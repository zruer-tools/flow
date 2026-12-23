/* 流程图 · 编辑器：选择 / 拖动 / 连线 / 键盘续接 / 文字格式 / 撤销重做 / 属性面板 / 视图 */
(function () {
  'use strict';
  const F = window.Flow;
  const $ = function (id) { return document.getElementById(id); };
  const els = {};
  const state = F.state;
  let activeTouches = {};
  let rafPending = false, rafFull = false;

  /* ================= 基础工具 ================= */
  F.setStatus = function (text) {
    const el = $('status-text');
    if (el) el.textContent = text || '';
  };

  let toastTimer = null;
  F.toast = function (text) {
    const el = $('toast');
    if (!el) return;
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2600);
  };

  function view() { return state.doc.view; }
  function nodeById(id) {
    const doc = state.doc;
    if (!doc) return null;
    for (let i = 0; i < doc.nodes.length; i++) if (doc.nodes[i].id === id) return doc.nodes[i];
    return null;
  }
  function edgeById(id) {
    const doc = state.doc;
    if (!doc) return null;
    for (let i = 0; i < doc.edges.length; i++) if (doc.edges[i].id === id) return doc.edges[i];
    return null;
  }
  function nodeMapOf(doc) {
    const map = {};
    doc.nodes.forEach(function (n) { map[n.id] = n; });
    return map;
  }
  function wrapRect() { return els.wrap.getBoundingClientRect(); }
  function isFormTarget(target) {
    if (!target || !target.closest) return false;
    return !!target.closest('input, textarea, select, button, [contenteditable="true"], .modal, a');
  }

  /* ================= 渲染调度 ================= */
  F.scheduleRender = function (full) {
    rafFull = rafFull || !!full;
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(function () {
      rafPending = false;
      const f = rafFull;
      rafFull = false;
      if (f) F.renderAll();
      else F.renderScene();
    });
  };
  F.renderNow = function (full) {
    if (full === false) F.renderScene();
    else F.renderAll();
  };

  /* ================= 历史 ================= */
  F.ensureHistory = function () {
    if (!state.history) state.history = { undo: [], redo: [], mergeKey: null, mergeAt: 0 };
    return state.history;
  };
  F.snapshotNow = function () { return F.contentSnapshot(state.doc); };
  F.pushHistoryBefore = function (beforeSnap, label) {
    if (!beforeSnap) return false;
    const now = F.snapshotNow();
    if (beforeSnap === now) return false;
    const h = F.ensureHistory();
    h.undo.push({ snap: beforeSnap, label: label || '' });
    if (h.undo.length > 100) h.undo.shift();
    h.redo = [];
    h.mergeKey = null;
    h.mergeAt = 0;
    return true;
  };
  F.restoreSnapshot = function (snap) {
    const parsed = JSON.parse(snap);
    state.doc.nodes = parsed.nodes;
    state.doc.edges = parsed.edges;
  };
  F.runMutation = function (label, fn, opts) {
    const o = opts || {};
    const h = F.ensureHistory();
    const now = Date.now();
    const before = F.snapshotNow();
    fn();
    if (F.snapshotNow() === before) {
      F.notifyChange();
      return false;
    }
    if (o.mergeKey && h.mergeKey === o.mergeKey && now - h.mergeAt < 900) {
      h.mergeAt = now;
      F.notifyChange();
      return true;
    }
    h.undo.push({ snap: before, label: label || '' });
    if (h.undo.length > 100) h.undo.shift();
    h.redo = [];
    h.mergeKey = o.mergeKey || null;
    h.mergeAt = now;
    F.notifyChange();
    return true;
  };
  F.commitInteraction = function (beforeSnap, label) {
    if (beforeSnap && beforeSnap !== F.snapshotNow()) {
      const h = F.ensureHistory();
      h.undo.push({ snap: beforeSnap, label: label || '' });
      if (h.undo.length > 100) h.undo.shift();
      h.redo = [];
      h.mergeKey = null;
      h.mergeAt = 0;
    }
    F.notifyChange();
  };
  F.undo = function () {
    if (state.readOnly) return;
    if (state.editing) F.commitEditing();
    const h = F.ensureHistory();
    if (!h.undo.length) return;
    const cur = F.snapshotNow();
    const item = h.undo.pop();
    h.redo.push({ snap: cur, label: item.label });
    F.restoreSnapshot(item.snap);
    h.mergeKey = null;
    h.mergeAt = 0;
    afterExternalChange();
    F.setStatus(item.label ? '已撤销：' + item.label : '已撤销');
  };
  F.redo = function () {
    if (state.readOnly) return;
    if (state.editing) F.commitEditing();
    const h = F.ensureHistory();
    if (!h.redo.length) return;
    const cur = F.snapshotNow();
    const item = h.redo.pop();
    h.undo.push({ snap: cur, label: item.label });
    F.restoreSnapshot(item.snap);
    h.mergeKey = null;
    h.mergeAt = 0;
    afterExternalChange();
    F.setStatus(item.label ? '已重做：' + item.label : '已重做');
  };
  function afterExternalChange() {
    /* 清除已不存在的选择 */
    const doc = state.doc;
    const nset = {}, eset = {};
    doc.nodes.forEach(function (n) { nset[n.id] = true; });
    doc.edges.forEach(function (e) { eset[e.id] = true; });
    state.selection.nodes = state.selection.nodes.filter(function (id) { return nset[id]; });
    state.selection.edges = state.selection.edges.filter(function (id) { return eset[id]; });
    state.drag = null;
    if (state.editing && (state.editing.kind === 'label' ? !eset[state.editing.id] : !nset[state.editing.id])) {
      F.endEditingCleanup();
    }
    F.notifyChange();
    F.renderAll();
  }

  F.notifyChange = function () {
    F.updateToolbarState();
    if (F.refreshDirty) F.refreshDirty();
    if (F.scheduleAutosave) F.scheduleAutosave();
  };

  /* ================= 选择 ================= */
  F.setSelection = function (nodeIds, edgeIds, opts) {
    state.selection = { nodes: (nodeIds || []).slice(), edges: (edgeIds || []).slice() };
    if (!opts || !opts.silent) F.renderSelectionUi();
  };
  F.clearSelection = function (opts) {
    if (!state.selection.nodes.length && !state.selection.edges.length) return;
    state.selection = { nodes: [], edges: [] };
    if (!opts || !opts.silent) F.renderSelectionUi();
  };
  function selectedNodes() {
    return state.selection.nodes.map(nodeById).filter(Boolean);
  }
  function selectedEdges() {
    return state.selection.edges.map(edgeById).filter(Boolean);
  }
  function toggleNodeSelection(id) {
    const i = state.selection.nodes.indexOf(id);
    if (i >= 0) state.selection.nodes.splice(i, 1);
    else {
      state.selection.nodes.push(id);
      state.selection.edges = [];
    }
    F.renderSelectionUi();
  }
  function selectEdgeOnClick(eid, additive) {
    if (additive) {
      const i = state.selection.edges.indexOf(eid);
      if (i >= 0) state.selection.edges.splice(i, 1);
      else { state.selection.edges.push(eid); state.selection.nodes = []; }
    } else if (!(state.selection.edges.length === 1 && state.selection.edges[0] === eid && !state.selection.nodes.length)) {
      state.selection = { nodes: [], edges: [eid] };
    }
    F.renderSelectionUi();
  }
  function selectAll() {
    if (!state.doc) return;
    state.selection = { nodes: state.doc.nodes.map(function (n) { return n.id; }), edges: [] };
    F.renderAll();
  }

  /* ================= 子树移动 / 归属 ================= */
  function collectMoveIds(ids) {
    const doc = state.doc;
    const set = {};
    const map = nodeMapOf(doc);
    const byParent = {};
    doc.nodes.forEach(function (n) { if (n.parent) (byParent[n.parent] = byParent[n.parent] || []).push(n.id); });
    function addDesc(id) {
      (byParent[id] || []).forEach(function (cid) {
        if (!set[cid]) { set[cid] = true; addDesc(cid); }
      });
    }
    ids.forEach(function (id) {
      const n = map[id];
      if (!n) return;
      set[id] = true;
      if (F.isContainer(n.shape)) addDesc(id);
    });
    return set;
  }
  function topLevelSelected(ids) {
    const doc = state.doc;
    const map = nodeMapOf(doc);
    const selSet = {};
    ids.forEach(function (id) { selSet[id] = true; });
    return ids.filter(function (id) {
      const n = map[id];
      if (!n) return false;
      let p = n.parent, guard = 0;
      while (p && guard++ < 50) {
        if (selSet[p]) return false;
        p = map[p] ? map[p].parent : null;
      }
      return true;
    });
  }
  function moveSubtree(node, dx, dy) {
    if (!node || (!dx && !dy)) return;
    const visited = {};
    function apply(n) {
      if (!n || visited[n.id]) return;
      visited[n.id] = true;
      n.x = F.round2(n.x + dx);
      n.y = F.round2(n.y + dy);
    }
    if (F.isContainer(node.shape)) {
      F.descendantsOf(state.doc, node.id).forEach(function (id) { apply(nodeById(id)); });
    }
    apply(node);
  }
  function isNestable(shape) {
    return !F.isContainer(shape) || shape === 'group';
  }
  function containerParentFor(n) {
    const doc = state.doc;
    if (!isNestable(n.shape)) return null;
    const ex = {};
    ex[n.id] = true;
    if (F.isContainer(n.shape)) F.descendantsOf(doc, n.id).forEach(function (d) { ex[d] = true; });
    const c = F.containerAt(doc, n.x + n.w / 2, n.y + n.h / 2, ex);
    return c && c.id !== n.id ? c.id : null;
  }
  function refreshParents(nodeIds) {
    nodeIds.forEach(function (id) {
      const n = nodeById(id);
      if (!n) return;
      n.parent = containerParentFor(n);
    });
  }

  /* ================= 视图：缩放 / 适应 / 居中 ================= */
  F.setZoom = function (newZoom, anchorScreen) {
    const doc = state.doc;
    if (!doc) return;
    const z = F.clampZoom(newZoom);
    const size = F.canvasSize();
    const a = anchorScreen || { x: size.w / 2, y: size.h / 2 };
    const wpt = F.s2w(a.x, a.y);
    doc.view.zoom = z;
    doc.view.x = a.x - wpt.x * z;
    doc.view.y = a.y - wpt.y * z;
    F.updateZoomLabel();
    F.scheduleRender(false);
    if (state.editing) { F.positionEditor(); F.updateFmtBar(); }
    if (F.scheduleAutosave) F.scheduleAutosave();
  };
  F.zoomBy = function (factor, anchorScreen) {
    F.setZoom(view().zoom * factor, anchorScreen);
  };
  F.fitView = function () {
    const doc = state.doc;
    if (!doc) return;
    const size = F.canvasSize();
    const b = F.contentBounds(doc);
    const ui = state.prefs.ui || {};
    const narrow = window.innerWidth <= 1120;
    let left = 44, right = 44, top = 44, bottom = 44;
    if (!state.readOnly && !ui.shapeCollapsed) left = narrow ? 174 : 204;
    if (!state.readOnly && !ui.propCollapsed) right = narrow ? 232 : 258;
    const availW = Math.max(120, size.w - left - right);
    const availH = Math.max(120, size.h - top - bottom);
    let z = Math.min(availW / Math.max(1, b.w), availH / Math.max(1, b.h), 1);
    z = F.clampZoom(z);
    doc.view.zoom = z;
    doc.view.x = left + (availW - b.w * z) / 2 - b.x * z;
    doc.view.y = top + (availH - b.h * z) / 2 - b.y * z;
    F.updateZoomLabel();
    F.renderScene();
    if (F.scheduleAutosave) F.scheduleAutosave();
  };
  function viewCenterWorld() {
    const size = F.canvasSize();
    return F.s2w(size.w / 2, size.h / 2);
  }
  function ensureVisible(node) {
    const doc = state.doc;
    const v = doc.view;
    const size = F.canvasSize();
    const p = F.w2s(node.x, node.y);
    const w = node.w * v.zoom, h = node.h * v.zoom;
    const m = 60;
    if (p.x < m) v.x += m - p.x;
    else if (p.x + w > size.w - m) v.x -= (p.x + w) - (size.w - m);
    if (p.y < m) v.y += m - p.y;
    else if (p.y + h > size.h - m) v.y -= (p.y + h) - (size.h - m);
  }

  /* ================= 偏好设置 ================= */
  F.PREFS_KEY = 'flowchart.prefs.v1';
  F.loadPrefs = function () {
    try {
      const raw = JSON.parse(localStorage.getItem(F.PREFS_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        state.prefs.grid = raw.grid !== false;
        state.prefs.snap = raw.snap !== false;
        state.prefs.align = raw.align !== false;
        state.prefs.ui = raw.ui && typeof raw.ui === 'object' ? raw.ui : {};
        return;
      }
    } catch (err) {}
    state.prefs.grid = true; state.prefs.snap = true; state.prefs.align = true; state.prefs.ui = {};
  };
  F.savePrefs = function () {
    try {
      localStorage.setItem(F.PREFS_KEY, JSON.stringify({
        grid: state.prefs.grid, snap: state.prefs.snap, align: state.prefs.align, ui: state.prefs.ui || {}
      }));
    } catch (err) {}
  };
  function togglePref(key) {
    if (key !== 'grid' && key !== 'snap' && key !== 'align') return;
    state.prefs[key] = !state.prefs[key];
    F.savePrefs();
    F.renderAll();
    F.setStatus((key === 'grid' ? '网格显示：' : key === 'snap' ? '网格吸附：' : '对齐辅助线：') + (state.prefs[key] ? '已开启' : '已关闭'));
  }
  function applyPanelState() {
    const ui = state.prefs.ui || {};
    els.shapePanel.hidden = !!ui.shapeCollapsed;
    els.shapeFab.hidden = !ui.shapeCollapsed;
    els.propPanel.hidden = !!ui.propCollapsed;
    els.propFab.hidden = !ui.propCollapsed;
  }
  function setPanelCollapsed(which, collapsed) {
    state.prefs.ui = state.prefs.ui || {};
    state.prefs.ui[which + 'Collapsed'] = !!collapsed;
    F.savePrefs();
    applyPanelState();
  }

  /* ================= 文字编辑 ================= */
  let savedCollapsedRange = null;
  function rangeContentHeight(ed) {
    try {
      const r = document.createRange();
      r.selectNodeContents(ed);
      const rect = r.getBoundingClientRect();
      return rect ? rect.height : 0;
    } catch (err) { return 0; }
  }
  function isHighlightBg(bg) {
    if (!bg) return false;
    const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(bg);
    if (!m) return false;
    return Math.abs(+m[1] - 255) <= 6 && Math.abs(+m[2] - 229) <= 6 && Math.abs(+m[3] - 138) <= 6;
  }
  function nearestHighlightSpan(node, root) {
    let cur = node;
    while (cur && cur !== root) {
      if (cur.nodeType === 1 && cur.style && cur.style.backgroundColor && isHighlightBg(cur.style.backgroundColor)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
  function firstTextIn(node) {
    if (!node) return null;
    if (node.nodeType === 3) return node.nodeValue ? node : null;
    if (node.nodeType !== 1) return null;
    const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) { if (n.nodeValue) return n; }
    return null;
  }
  function lastTextIn(node) {
    if (!node) return null;
    if (node.nodeType === 3) return node.nodeValue ? node : null;
    if (node.nodeType !== 1) return null;
    const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let last = null, n;
    while ((n = w.nextNode())) { if (n.nodeValue) last = n; }
    return last;
  }
  function textNearPoint(anchor, offset) {
    const kids = anchor.childNodes;
    if (!kids || !kids.length) return null;
    const off = Math.max(0, Math.min(offset == null ? 0 : offset, kids.length));
    for (let i = off; i < kids.length; i++) {
      const t = firstTextIn(kids[i]);
      if (t) return t;
    }
    for (let i = off - 1; i >= 0; i--) {
      const t = lastTextIn(kids[i]);
      if (t) return t;
    }
    return null;
  }
  function selectionHasHighlight() {
    const ed = els.editor;
    if (!ed || ed.hidden) return false;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return false;
    const anchor = sel.anchorNode;
    if (!anchor) return false;
    const range = sel.getRangeAt(0);
    /* 折叠光标：看光标所在文本；若光标位于是元素内（段落等），取相邻文本判断 */
    if (range.collapsed) {
      if (anchor.nodeType === 3) {
        if (!ed.contains(anchor)) return false;
        return !!nearestHighlightSpan(anchor, ed);
      }
      if (anchor.nodeType === 1 && (anchor === ed || ed.contains(anchor))) {
        const tn = textNearPoint(anchor, anchor === ed ? range.startOffset : range.startOffset);
        return !!tn && !!nearestHighlightSpan(tn, ed);
      }
      return false;
    }
    /* 非折叠选区：选区起点在文本内时看起点；否则要求选区内全部已高亮 */
    if (anchor.nodeType === 3 && ed.contains(anchor)) return !!nearestHighlightSpan(anchor, ed);
    const slices = textSlicesInRange(ed, range);
    return slices.length > 0 && slices.every(function (sl) { return !!nearestHighlightSpan(sl.node, ed); });
  }
  function textSlicesInRange(ed, range) {
    const slices = [];
    const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (!n.nodeValue) continue;
      if (!range.intersectsNode(n)) continue;
      let s = 0, e = n.nodeValue.length;
      if (n === range.startContainer && range.startContainer.nodeType === 3) s = range.startOffset;
      if (n === range.endContainer && range.endContainer.nodeType === 3) e = range.endOffset;
      if (e > s) slices.push({ node: n, start: s, end: e });
    }
    return slices;
  }
  function isolateSlice(sl) {
    const node = sl.node;
    const len = node.nodeValue.length;
    let mid = node;
    if (sl.end < len) mid.splitText(sl.end);
    if (sl.start > 0) mid = mid.splitText(sl.start);
    return mid;
  }
  function pruneEmptyInline(ed) {
    const tags = { STRONG: 1, B: 1, EM: 1, I: 1, U: 1, S: 1, STRIKE: 1, SPAN: 1 };
    let changed = true;
    while (changed) {
      changed = false;
      Array.prototype.slice.call(ed.querySelectorAll('strong,b,em,i,u,s,strike,span')).forEach(function (el) {
        if (tags[el.tagName.toUpperCase()] && !el.textContent) { el.remove(); changed = true; }
      });
    }
  }
  function toggleHighlightInRange(ed, range) {
    const slices = textSlicesInRange(ed, range);
    if (!slices.length) return;
    const allHl = slices.every(function (sl) { return !!nearestHighlightSpan(sl.node, ed); });
    if (allHl) {
      slices.forEach(function (sl) {
        let mid = isolateSlice(sl);
        let guard = 0;
        while (guard++ < 6) {
          const span = nearestHighlightSpan(mid, ed);
          if (!span) break;
          span.parentNode.insertBefore(mid, span);
        }
      });
      pruneEmptyInline(ed);
    } else {
      slices.forEach(function (sl) {
        if (nearestHighlightSpan(sl.node, ed)) return;
        const mid = isolateSlice(sl);
        const span = document.createElement('span');
        span.style.backgroundColor = F.HIGHLIGHT;
        span.style.color = '';
        mid.parentNode.insertBefore(span, mid);
        span.appendChild(mid);
      });
    }
  }
  function clearHighlightInRange(ed, range) {
    const targets = [];
    Array.prototype.forEach.call(ed.querySelectorAll('span'), function (sp) {
      if (!sp.style.backgroundColor || !isHighlightBg(sp.style.backgroundColor)) return;
      if (!range.intersectsNode(sp)) return;
      const innerSlices = textSlicesInRange(sp, range);
      innerSlices.forEach(function (sl) { targets.push(sl); });
    });
    targets.forEach(function (sl) {
      if (!sl.node.parentNode) return;
      let mid = isolateSlice(sl);
      let guard = 0;
      while (guard++ < 6) {
        const span = nearestHighlightSpan(mid, ed);
        if (!span) break;
        span.parentNode.insertBefore(mid, span);
      }
    });
    pruneEmptyInline(ed);
  }

  F.applyTextFormat = function (kind) {
    if (!state.editing) return;
    const ed = els.editor;
    ed.focus({ preventScroll: true });
    const sel = window.getSelection();
    let range = null;
    let originRange = null;
    if (sel.rangeCount > 0 && ed.contains(sel.anchorNode)) {
      range = sel.getRangeAt(0).cloneRange();
      originRange = range.cloneRange();
    }
    savedCollapsedRange = null;
    if (!range || range.collapsed) {
      if (range) savedCollapsedRange = range.cloneRange();
      const all = document.createRange();
      all.selectNodeContents(ed);
      sel.removeAllRanges();
      sel.addRange(all);
      range = all;
    }
    if (kind === 'bold') document.execCommand('bold', false, null);
    else if (kind === 'italic') document.execCommand('italic', false, null);
    else if (kind === 'underline') document.execCommand('underline', false, null);
    else if (kind === 'strike') document.execCommand('strikeThrough', false, null);
    else if (kind === 'highlight') toggleHighlightInRange(ed, range);
    else if (kind === 'clear') {
      document.execCommand('removeFormat', false, null);
      clearHighlightInRange(ed, range);
    }
    if (savedCollapsedRange) {
      try {
        const s = window.getSelection();
        s.removeAllRanges();
        s.addRange(savedCollapsedRange);
      } catch (err) {}
      savedCollapsedRange = null;
    } else {
      /* 手动 DOM 操作后确保选区仍留在编辑器内（否则按钮状态会失准）；原选区被重置为折叠时恢复为原选区 */
      try {
        const s = window.getSelection();
        const lost = !s.rangeCount || !ed.contains(s.anchorNode);
        const collapsedReset = originRange && !originRange.collapsed && s.isCollapsed;
        if (lost || collapsedReset) {
          if (originRange && ed.contains(originRange.startContainer)) {
            s.removeAllRanges();
            s.addRange(originRange);
          } else if (lost) {
            const all = document.createRange();
            all.selectNodeContents(ed);
            s.removeAllRanges();
            s.addRange(all);
          }
        }
      } catch (err) {}
    }
    F.updateFmtBar();
  };

  F.updateFmtButtons = function () {
    if (!state.editing) return;
    let bold = false, italic = false, underline = false, strike = false;
    try {
      bold = document.queryCommandState('bold');
      italic = document.queryCommandState('italic');
      underline = document.queryCommandState('underline');
      strike = document.queryCommandState('strikeThrough');
    } catch (err) {}
    const hl = selectionHasHighlight();
    Array.prototype.forEach.call(els.fmtBar.querySelectorAll('.fmt-btn'), function (b) {
      const f = b.dataset.fmt;
      const on = f === 'bold' ? bold : f === 'italic' ? italic : f === 'underline' ? underline : f === 'strike' ? strike : f === 'highlight' ? hl : false;
      if (f !== 'clear') b.classList.toggle('is-active', !!on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  };

  F.positionEditor = function () {
    const e = state.editing;
    if (!e) return;
    const ed = els.editor;
    const doc = state.doc;
    const z = doc.view.zoom, v = doc.view;
    function toPx(wx, wy) { return { x: wx * z + v.x, y: wy * z + v.y }; }
    ed.removeAttribute('style');
    ed.className = 'rich-text text-editor';
    ed.removeAttribute('data-placeholder');
    if (e.kind === 'node' || e.kind === 'title') {
      const node = nodeById(e.id);
      if (!node) return;
      const tb = F.textBoxOf(node);
      const stl = node.style;
      if (e.kind === 'node') {
        const p = toPx(node.x, node.y);
        ed.classList.add('is-node');
        ed.style.left = p.x + 'px';
        ed.style.top = p.y + 'px';
        ed.style.width = (node.w * z) + 'px';
        ed.style.minHeight = (node.h * z) + 'px';
        ed.style.padding = (tb.y * z) + 'px ' + (tb.x * z) + 'px';
        ed.style.fontSize = ((stl.fontSize || 14) * z) + 'px';
        ed.style.color = stl.textColor;
        ed.style.background = stl.fill && stl.fill !== 'none' && stl.fill !== 'transparent' ? stl.fill : '#fffdfb';
        ed.style.textAlign = stl.align || 'center';
        ed.dataset.baseMin = String(node.h * z);
        ed.dataset.placeholder = '输入文字';
      } else {
        const p = toPx(node.x + tb.x, node.y + tb.y);
        ed.classList.add('is-title');
        ed.style.left = p.x + 'px';
        ed.style.top = p.y + 'px';
        ed.style.width = (tb.w * z) + 'px';
        ed.style.height = (tb.h * z) + 'px';
        ed.style.padding = (2 * z) + 'px ' + (6 * z) + 'px';
        ed.style.fontSize = ((stl.fontSize || 13) * z) + 'px';
        ed.style.color = stl.textColor;
        ed.style.background = node.shape === 'group' ? (stl.fill === 'none' ? '#fffdfb' : stl.fill) : stl.band;
        ed.style.textAlign = stl.align || 'center';
        ed.dataset.placeholder = '标题';
      }
    } else {
      const edge = edgeById(e.id);
      if (!edge) return;
      const map = nodeMapOf(doc);
      const route = F.edgeRoute(edge, map);
      if (!route) return;
      const p = toPx(route.labelPoint.x, route.labelPoint.y);
      ed.classList.add('is-label');
      ed.style.left = p.x + 'px';
      ed.style.top = p.y + 'px';
      ed.style.fontSize = (12 * z) + 'px';
      ed.style.maxWidth = Math.max(120, 220 * z) + 'px';
      ed.dataset.placeholder = '标签';
    }
  };

  function hideFmtBar() {
    els.fmtBar.hidden = true;
  }
  F.updateFmtBar = function () {
    if (!state.editing || els.editor.hidden) { hideFmtBar(); return; }
    const ed = els.editor;
    const bar = els.fmtBar;
    F.updateFmtButtons();
    bar.hidden = false;
    const cr = wrapRect();
    const er = ed.getBoundingClientRect();
    const bw = bar.offsetWidth, bh = bar.offsetHeight;
    let left = er.left - cr.left + er.width / 2 - bw / 2;
    let top = er.top - cr.top - bh - 9;
    if (top < 6) top = er.bottom - cr.top + 9;
    left = Math.max(6, Math.min(cr.width - bw - 6, left));
    bar.style.left = Math.round(left) + 'px';
    bar.style.top = Math.round(top) + 'px';
  };

  function autosizeEditor() {
    const e = state.editing;
    if (!e || e.kind !== 'node') return;
    const node = nodeById(e.id);
    if (!node) return;
    const ed = els.editor;
    const z = state.doc.view.zoom;
    const tb = F.textBoxOf(node);
    const ch = rangeContentHeight(ed);
    if (ch > 0) {
      const need = ch + tb.y * z * 2 + 4;
      const base = parseFloat(ed.dataset.baseMin || '0');
      if (need > base) ed.style.minHeight = Math.ceil(need) + 'px';
    }
  }

  F.startEditing = function (kind, id, opts) {
    if (state.readOnly || !state.doc) return;
    if (state.editing) F.commitEditing();
    const o = opts || {};
    const doc = state.doc;
    let html = '', node = null, edge = null;
    if (kind === 'label') {
      edge = edgeById(id);
      if (!edge) return;
      html = edge.label || '';
    } else {
      node = nodeById(id);
      if (!node) return;
      if (F.isContainer(node.shape)) kind = 'title';
      else if (kind === 'title') return;
      html = node.text || '';
    }
    state.editing = {
      kind: kind,
      id: id,
      isNew: !!o.isNew,
      beforeSnap: o.beforeSnap || F.snapshotNow(),
      historyLabel: o.historyLabel || (kind === 'label' ? '编辑标签' : kind === 'title' ? '编辑标题' : '编辑文字'),
      prevSelection: o.prevSelection ? { nodes: o.prevSelection.nodes.slice(), edges: (o.prevSelection.edges || []).slice() } : { nodes: state.selection.nodes.slice(), edges: state.selection.edges.slice() },
      originalHtml: html
    };
    const ed = els.editor;
    F.positionEditor();
    ed.innerHTML = html;
    ed.hidden = false;
    els.editorLayer.setAttribute('aria-hidden', 'false');
    if (kind === 'label') {
      /* 确保连线处于选中状态 */
      if (!(state.selection.edges.length === 1 && state.selection.edges[0] === id)) {
        state.selection = { nodes: [], edges: [id] };
      }
    } else if (!state.selection.nodes.includes(id)) {
      state.selection = { nodes: [id], edges: state.selection.edges.filter(function () { return false; }) };
    }
    try { ed.focus({ preventScroll: true }); } catch (err) {}
    try {
      const range = document.createRange();
      range.selectNodeContents(ed);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (err) {}
    F.renderScene();
    F.renderPropPanel();
    F.renderMultiBar();
    F.updateToolbarState();
    F.updateFmtBar();
  };

  F.endEditingCleanup = function () {
    state.editing = null;
    const ed = els.editor;
    ed.hidden = true;
    ed.innerHTML = '';
    ed.removeAttribute('style');
    ed.className = 'rich-text text-editor';
    els.editorLayer.setAttribute('aria-hidden', 'true');
    hideFmtBar();
  };

  F.commitEditing = function () {
    const e = state.editing;
    if (!e) return;
    const ed = els.editor;
    const html = F.sanitizeRichHtml(ed.innerHTML || '');
    const doc = state.doc;
    const z = doc.view.zoom;
    if (e.kind === 'label') {
      const edge = edgeById(e.id);
      if (edge) {
        edge.label = html;
        edge._lHtml = null;
      }
    } else {
      const node = nodeById(e.id);
      if (node) {
        node.text = html;
        if (e.kind === 'node' && !F.isContainer(node.shape)) {
          const ch = rangeContentHeight(ed);
          if (ch > 0) {
            const tb = F.textBoxOf(node);
            const need = Math.ceil(ch / z + tb.y * 2 + 2);
            if (need > node.h + 0.5) node.h = need;
          }
        }
      }
    }
    const before = e.beforeSnap;
    const label = e.historyLabel;
    F.endEditingCleanup();
    const changed = F.pushHistoryBefore(before, label);
    F.notifyChange();
    F.renderAll();
    try { els.wrap.focus({ preventScroll: true }); } catch (err) {}
    if (changed) F.setStatus(label === '新建节点' ? '已新建节点（继续按 Tab / Enter 续接下一步）' : '已更新文字');
  };

  F.cancelEditing = function () {
    const e = state.editing;
    if (!e) return;
    const doc = state.doc;
    if (e.isNew && e.beforeSnap) {
      F.restoreSnapshot(e.beforeSnap);
      const prev = (e.prevSelection && e.prevSelection.nodes) || [];
      state.selection = { nodes: prev.filter(function (id) { return !!nodeById(id); }), edges: [] };
      F.endEditingCleanup();
      F.notifyChange();
      F.renderAll();
      F.setStatus('已取消新建节点');
    } else {
      F.endEditingCleanup();
      F.renderAll();
    }
    try { els.wrap.focus({ preventScroll: true }); } catch (err) {}
  };

  /* ================= 剪贴板 ================= */
  function normalizeClip(s) {
    return String(s == null ? '' : s).replace(/\r\n?/g, '\n').trim();
  }
  F.writePlainClipboard = function (text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (err) {}
      ta.remove();
      if (ok) return true;
    } catch (err) {}
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(function () {});
        return true;
      }
    } catch (err) {}
    return false;
  };

  function stripEdgeRuntime(e) {
    return {
      id: e.id,
      from: { node: e.from.node, anchor: e.from.anchor || 'auto' },
      to: { node: e.to.node, anchor: e.to.anchor || 'auto' },
      routing: e.routing,
      label: e.label || '',
      style: Object.assign({}, e.style)
    };
  }

  F.copySelection = function (isCut) {
    if (!state.doc) return;
    if (isCut && state.readOnly) return;
    const doc = state.doc;
    const selNodeSet = {}, selEdgeSet = {};
    state.selection.nodes.forEach(function (id) { selNodeSet[id] = true; });
    state.selection.edges.forEach(function (id) { selEdgeSet[id] = true; });
    const selNodes = doc.nodes.filter(function (n) { return selNodeSet[n.id]; });
    const selEdges = doc.edges.filter(function (e) { return selEdgeSet[e.id]; });
    if (!selNodes.length && !selEdges.length) {
      F.setStatus('先选中要复制的节点或连线');
      return;
    }
    let plain = '', data = null;
    if (selNodes.length) {
      const copySet = collectMoveIds(state.selection.nodes);
      const nodes = doc.nodes.filter(function (n) { return copySet[n.id]; }).map(function (n) {
        const c = JSON.parse(JSON.stringify({
          id: n.id, shape: n.shape, x: n.x, y: n.y, w: n.w, h: n.h,
          parent: n.parent || null, text: n.text || '', style: Object.assign({}, n.style)
        }));
        return c;
      });
      const edges = doc.edges.filter(function (e) { return copySet[e.from.node] && copySet[e.to.node]; }).map(function (e) { return stripEdgeRuntime(e); });
      plain = selNodes.map(function (n) { return F.plainTextOf(n.text); }).filter(function (t) { return t !== ''; }).join('\n');
      data = { kind: 'nodes', nodes: nodes, edges: edges };
    } else {
      plain = selEdges.map(function (e) { return F.plainTextOf(e.label); }).filter(function (t) { return t !== ''; }).join('\n');
      data = { kind: 'labels' };
    }
    F.writePlainClipboard(plain);
    F.lastCopy = { plain: normalizeClip(plain), data: data, at: Date.now(), pastes: 0 };
    const count = selNodes.length || selEdges.length;
    if (isCut) {
      const label = selNodes.length ? '剪切' : '剪切';
      removeObjects(state.selection.nodes.slice(), state.selection.edges.slice(), { cascade: true, label: label });
      F.setStatus('已剪切 ' + (selNodes.length ? selNodes.length + ' 个节点' : selEdges.length + ' 条连线') + '为纯文本（应用内 Ctrl+V 可粘贴还原）');
    } else {
      F.setStatus(selNodes.length
        ? '已复制 ' + count + ' 个节点为纯文本（应用内 Ctrl+V 可粘贴节点）'
        : '已复制 ' + count + ' 条连线的标签为纯文本');
    }
  };

  function pasteNodesData(data) {
    const doc = state.doc;
    F.runMutation('粘贴', function () {
      const idMap = {};
      data.nodes.forEach(function (n) { idMap[n.id] = F.uid('n'); });
      F.lastCopy.pastes = (F.lastCopy.pastes || 0) + 1;
      const offset = 24 * F.lastCopy.pastes;
      const newNodes = data.nodes.map(function (n) {
        const c = JSON.parse(JSON.stringify(n));
        c.id = idMap[n.id];
        c.x = F.round2(n.x + offset);
        c.y = F.round2(n.y + offset);
        c.parent = n.parent && idMap[n.parent] ? idMap[n.parent] : null;
        c.text = F.sanitizeRichHtml(c.text);
        c.style = F.styleForShape(c.shape, c.style);
        return c;
      });
      const newEdges = data.edges.map(function (e) {
        const from = idMap[e.from.node], to = idMap[e.to.node];
        if (!from || !to) return null;
        return F.createEdge({ node: from, anchor: e.from.anchor }, { node: to, anchor: e.to.anchor }, { routing: e.routing, label: e.label, style: e.style });
      }).filter(Boolean);
      newNodes.forEach(function (n) { doc.nodes.push(n); });
      newEdges.forEach(function (e) { doc.edges.push(e); });
      /* 粘贴后按几何重新判定没有父容器的普通节点的归属，避免显示在泳道内却不随泳道移动 */
      newNodes.forEach(function (n) {
        if (F.isContainer(n.shape) || n.parent) return;
        const ex = {};
        ex[n.id] = true;
        const c = F.containerAt(doc, n.x + n.w / 2, n.y + n.h / 2, ex);
        n.parent = c ? c.id : null;
      });
      state.selection = { nodes: newNodes.map(function (n) { return n.id; }), edges: [] };
    });
    F.renderAll();
    F.setStatus('已粘贴 ' + data.nodes.length + ' 个节点（Ctrl+Z 可撤销）');
  }

  function pasteTextAsNode(text) {
    const doc = state.doc;
    const lines = String(text).split('\n');
    const html = F.sanitizeRichHtml(lines.map(function (l) { return '<p>' + F.escapeHtml(l) + '</p>'; }).join(''));
    if (!html) return;
    const size = F.measureNodeText(html, 14, 180);
    const w = Math.min(300, Math.max(140, size.w + 28));
    const h = Math.max(56, size.h + 22);
    let cx, cy, parentId = null;
    const sizeC = F.canvasSize();
    const center = F.s2w(sizeC.w / 2, sizeC.h / 2);
    cx = center.x; cy = center.y;
    const selNodes = selectedNodes();
    if (selNodes.length === 1 && F.isContainer(selNodes[0].shape)) {
      const r = F.containerRect(selNodes[0]);
      cx = r.x + r.w / 2; cy = r.y + r.h / 2; parentId = selNodes[0].id;
    }
    F.runMutation('粘贴文本', function () {
      const node = F.createNode('process', { x: F.round2(cx - w / 2), y: F.round2(cy - h / 2), w: w, h: h, text: html });
      if (!parentId) {
        const c = F.containerAt(doc, cx, cy, {});
        parentId = c ? c.id : null;
      }
      node.parent = parentId;
      doc.nodes.push(node);
      state.selection = { nodes: [node.id], edges: [] };
      if (parentId) F.expandAncestors(doc, node, 16);
    });
    F.renderAll();
    F.setStatus('已粘贴文本为新节点');
  }

  F.duplicateSelection = function () {
    if (state.readOnly || !state.doc) return;
    const doc = state.doc;
    const selNodeSet = {};
    state.selection.nodes.forEach(function (id) { selNodeSet[id] = true; });
    const selNodes = doc.nodes.filter(function (n) { return selNodeSet[n.id]; });
    const selEdges = doc.edges.filter(function (e) { return state.selection.edges.indexOf(e.id) >= 0; });
    if (!selNodes.length && !selEdges.length) return;
    if (!selNodes.length) return;
    const copySet = collectMoveIds(state.selection.nodes);
    const nodes = doc.nodes.filter(function (n) { return copySet[n.id]; }).map(function (n) {
      return { id: n.id, shape: n.shape, x: n.x, y: n.y, w: n.w, h: n.h, parent: n.parent || null, text: n.text || '', style: Object.assign({}, n.style) };
    });
    const edges = doc.edges.filter(function (e) { return copySet[e.from.node] && copySet[e.to.node]; }).map(stripEdgeRuntime);
    const saved = F.lastCopy;
    F.lastCopy = { plain: '', data: { kind: 'nodes', nodes: nodes, edges: edges }, at: Date.now(), pastes: 0 };
    pasteNodesData(F.lastCopy.data);
    F.lastCopy = saved;
    F.setStatus('已复制副本并偏移 24 px');
  };

  F.pasteFromClipboard = async function () {
    if (state.readOnly || !state.doc) return;
    let text = '';
    let readOk = false;
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        text = await navigator.clipboard.readText();
        readOk = true;
      }
    } catch (err) {}

    if (!readOk) {
      if (F.lastCopy) text = F.lastCopy.plain;
      else { F.setStatus('无法读取剪贴板，请使用 Ctrl+V 重试'); return; }
    }
    const norm = normalizeClip(text);
    if (F.lastCopy && Date.now() - F.lastCopy.at < 3600000 && norm === F.lastCopy.plain) {
      if (F.lastCopy.data && F.lastCopy.data.kind === 'nodes' && F.lastCopy.data.nodes.length) {
        pasteNodesData(F.lastCopy.data);
        return;
      }
      if (norm) { pasteTextAsNode(norm); return; }
      F.setStatus('剪贴板里没有可粘贴的内容');
      return;
    }
    if (!norm) {
      F.setStatus('剪贴板里没有文本内容');
      return;
    }
    pasteTextAsNode(norm);
  };

  F.handleClipboardShortcut = function (e, key) {
    const k = key.toLowerCase();
    if (k === 'c') { F.copySelection(false); return true; }
    if (k === 'x') { if (!state.readOnly) F.copySelection(true); return true; }
    if (k === 'v') { if (!state.readOnly) F.pasteFromClipboard(); return true; }
    return false;
  };

  /* ================= 删除 / 对象操作 ================= */
  function removeObjects(nodeIds, edgeIds, opts) {
    const o = opts || {};
    if (state.readOnly) return 0;
    const doc = state.doc;
    let removed = 0;
    F.runMutation(o.label || '删除', function () {
      const delSet = {};
      (nodeIds || []).forEach(function (id) { delSet[id] = true; });
      if (o.cascade) {
        (nodeIds || []).forEach(function (id) {
          const n = nodeById(id);
          if (n && F.isContainer(n.shape)) {
            F.descendantsOf(doc, id).forEach(function (d) { delSet[d] = true; });
          }
        });
      }
      const delEdges = {};
      (edgeIds || []).forEach(function (id) { delEdges[id] = true; });
      const beforeEdges = doc.edges.length;
      doc.edges = doc.edges.filter(function (e) {
        if (delEdges[e.id]) return false;
        if (delSet[e.from.node] || delSet[e.to.node]) return false;
        return true;
      });
      removed = doc.edges.length - beforeEdges;
      const beforeNodes = doc.nodes.length;
      doc.nodes = doc.nodes.filter(function (n) { return !delSet[n.id]; });
      removed += beforeNodes - doc.nodes.length;
      /* 修复 parent 归属（删除容器后内部节点/分组回到外层容器或画布） */
      doc.nodes.forEach(function (n) {
        if (n.parent && delSet[n.parent]) {
          if (!isNestable(n.shape)) { n.parent = null; return; }
          const ex = {};
          ex[n.id] = true;
          if (F.isContainer(n.shape)) F.descendantsOf(doc, n.id).forEach(function (dd) { ex[dd] = true; });
          const c = F.containerAt(doc, n.x + n.w / 2, n.y + n.h / 2, ex);
          n.parent = c && c.id !== n.id ? c.id : null;
        }
      });
    });
    state.selection.nodes = state.selection.nodes.filter(function (id) { return !!nodeById(id); });
    state.selection.edges = state.selection.edges.filter(function (id) { return !!edgeById(id); });
    F.renderAll();
    return removed;
  }

  F.deleteSelection = function () {
    if (state.readOnly) return;
    if (!state.selection.nodes.length && !state.selection.edges.length) return;
    const ids = state.selection.nodes.slice();
    const eids = state.selection.edges.slice();
    removeObjects(ids, eids, { cascade: false, label: '删除' });
    F.setStatus('已删除选中项（Ctrl+Z 可撤销）');
  };

  /* ================= 添加形状 / 键盘续接 ================= */
  F.addShapeAt = function (shape, worldCenter, opts) {
    if (state.readOnly || !state.doc) return null;
    const o = opts || {};
    if (!F.SHAPES[shape]) return null;
    const doc = state.doc;
    const meta = F.SHAPES[shape];
    const w = meta.w, h = meta.h;
    const x = Math.round((worldCenter.x - w / 2) * 100) / 100;
    const y = Math.round((worldCenter.y - h / 2) * 100) / 100;
    if (o.edit) {
      /* 双击空白新建：节点创建单独一步，随后进入编辑 */
      let created = null;
      F.runMutation('新建节点', function () {
        const node = F.createNode(shape, { x: x, y: y, w: w, h: h, text: '<p>' + F.escapeHtml(meta.text) + '</p>' });
        if (isNestable(shape)) {
          const c = F.containerAt(doc, x + w / 2, y + h / 2, {});
          node.parent = c ? c.id : null;
        }
        doc.nodes.push(node);
        state.selection = { nodes: [node.id], edges: [] };
        created = node;
      });
      F.renderAll();
      if (created) {
        F.startEditing('node', created.id, { selectAll: true });
        /* 将编辑基线设为刚创建完的状态（Esc 仅取消文字，保留节点） */
      }
      return created;
    }
    let created = null;
    F.runMutation('添加' + meta.label, function () {
      const node = F.createNode(shape, { x: x, y: y, w: w, h: h, text: '<p>' + F.escapeHtml(meta.text) + '</p>' });
      if (isNestable(shape)) {
        const c = F.containerAt(doc, x + w / 2, y + h / 2, {});
        node.parent = c ? c.id : null;
      }
      doc.nodes.push(node);
      state.selection = { nodes: [node.id], edges: [] };
      created = node;
    });
    F.renderAll();
    F.setStatus('已添加「' + meta.label + '」（双击或按 F2 编辑文字）');
    return created;
  };

  F.createFlowNode = function (dir) {
    if (state.readOnly || state.editing) return;
    const selNodes = selectedNodes();
    if (selNodes.length !== 1 || state.selection.edges.length) return;
    const cur = selNodes[0];
    if (F.isContainer(cur.shape)) return;
    const doc = state.doc;
    const w = 140, h = 56;
    const gapH = 56, gapV = 48;
    let x, y;
    if (dir === 'right') { x = cur.x + cur.w + gapH; y = cur.y + cur.h / 2 - h / 2; }
    else if (dir === 'left') { x = cur.x - gapH - w; y = cur.y + cur.h / 2 - h / 2; }
    else if (dir === 'down') { x = cur.x + cur.w / 2 - w / 2; y = cur.y + cur.h + gapV; }
    else { x = cur.x + cur.w / 2 - w / 2; y = cur.y - gapV - h; }

    const beforeSnap = F.snapshotNow();
    /* 避让已有节点（排除容器与当前节点） */
    const rects = doc.nodes.filter(function (n) { return !F.isContainer(n.shape); }).map(function (n) {
      return { x: n.x, y: n.y, w: n.w, h: n.h, id: n.id };
    });
    for (let step = 0; step < 60; step++) {
      const probe = { x: x, y: y, w: w, h: h };
      const hit = rects.some(function (r) { return r.id !== cur.id && F.rectsOverlap(probe, r, 10); });
      if (!hit) break;
      if (dir === 'right') x += w + gapH;
      else if (dir === 'left') x -= w + gapH;
      else if (dir === 'down') y += h + gapV;
      else y -= h + gapV;
    }
    let newNode = null;
    F.runMutation('新建节点', function () {
      const node = F.createNode('process', { x: F.round2(x), y: F.round2(y), w: w, h: h, text: '' });
      node.parent = cur.parent || null;
      if (!node.parent) {
        const c = F.containerAt(doc, x + w / 2, y + h / 2, {});
        node.parent = c ? c.id : null;
      }
      doc.nodes.push(node);
      if (node.parent) F.expandAncestors(doc, node, 16);
      const back = dir === 'left' || dir === 'up';
      const edge = back
        ? F.createEdge({ node: node.id, anchor: 'auto' }, { node: cur.id, anchor: 'auto' })
        : F.createEdge({ node: cur.id, anchor: 'auto' }, { node: node.id, anchor: 'auto' });
      doc.edges.push(edge);
      state.selection = { nodes: [node.id], edges: [] };
      newNode = node;
    });
    if (!newNode) return;
    ensureVisible(newNode);
    F.renderAll();
    /* 编辑基线回退到新建前：提交时把「新建 + 连线 + 文字」合成一步；Esc 撤销整步 */
    const hh = F.ensureHistory();
    /* 撤回刚才 runMutation 压入的快照，改由编辑提交时统一压入 */
    if (hh.undo.length && hh.undo[hh.undo.length - 1].snap === beforeSnap) hh.undo.pop();
    F.startEditing('node', newNode.id, {
      selectAll: true, beforeSnap: beforeSnap, isNew: true,
      historyLabel: '新建节点', prevSelection: { nodes: [cur.id], edges: [] }
    });
  };

  /* ================= 对齐 / 分布 / 层级 ================= */
  F.alignSelection = function (type) {
    if (state.readOnly || state.editing) return;
    const ids = state.selection.nodes.slice();
    if (ids.length < 2) return;
    const tops = topLevelSelected(ids);
    if (tops.length < 2) return;
    const doc = state.doc;
    F.runMutation('对齐', function () {
      const nodes = tops.map(nodeById).filter(Boolean);
      if (nodes.length < 2) return;
      let minX = Infinity, maxR = -Infinity, minY = Infinity, maxB = -Infinity;
      nodes.forEach(function (n) {
        minX = Math.min(minX, n.x);
        maxR = Math.max(maxR, n.x + n.w);
        minY = Math.min(minY, n.y);
        maxB = Math.max(maxB, n.y + n.h);
      });
      const cx = (minX + maxR) / 2, cy = (minY + maxB) / 2;
      nodes.forEach(function (n) {
        let dx = 0, dy = 0;
        if (type === 'left') dx = minX - n.x;
        else if (type === 'right') dx = maxR - (n.x + n.w);
        else if (type === 'hcenter') dx = cx - (n.x + n.w / 2);
        else if (type === 'top') dy = minY - n.y;
        else if (type === 'bottom') dy = maxB - (n.y + n.h);
        else if (type === 'vcenter') dy = cy - (n.y + n.h / 2);
        if (dx || dy) moveSubtree(n, dx, dy);
      });
      refreshParents(tops);
    });
    F.renderAll();
    const names = { left: '左对齐', right: '右对齐', hcenter: '水平居中', top: '顶对齐', bottom: '底对齐', vcenter: '垂直居中' };
    F.setStatus('已' + (names[type] || '对齐'));
  };

  F.distributeSelection = function (axis) {
    if (state.readOnly || state.editing) return;
    const ids = state.selection.nodes.slice();
    const tops = topLevelSelected(ids);
    if (tops.length < 3) { F.setStatus('等距分布需要选中至少 3 个节点'); return; }
    const doc = state.doc;
    F.runMutation('等距分布', function () {
      const nodes = tops.map(nodeById).filter(Boolean);
      if (nodes.length < 3) return;
      if (axis === 'h') {
        nodes.sort(function (a, b) { return (a.x + a.w / 2) - (b.x + b.w / 2); });
        const first = nodes[0], last = nodes[nodes.length - 1];
        let totalW = 0;
        nodes.forEach(function (n) { totalW += n.w; });
        const span = (last.x + last.w) - first.x;
        const gap = (span - totalW) / (nodes.length - 1);
        let cursor = first.x;
        nodes.forEach(function (n, i) {
          if (i === 0) { cursor = n.x + n.w + gap; return; }
          if (i === nodes.length - 1) return;
          const dx = cursor - n.x;
          if (dx) moveSubtree(n, dx, 0);
          cursor += n.w + gap;
        });
      } else {
        nodes.sort(function (a, b) { return (a.y + a.h / 2) - (b.y + b.h / 2); });
        const first = nodes[0], last = nodes[nodes.length - 1];
        let totalH = 0;
        nodes.forEach(function (n) { totalH += n.h; });
        const span = (last.y + last.h) - first.y;
        const gap = (span - totalH) / (nodes.length - 1);
        let cursor = first.y;
        nodes.forEach(function (n, i) {
          if (i === 0) { cursor = n.y + n.h + gap; return; }
          if (i === nodes.length - 1) return;
          const dy = cursor - n.y;
          if (dy) moveSubtree(n, 0, dy);
          cursor += n.h + gap;
        });
      }
    });
    F.renderAll();
    F.setStatus(axis === 'h' ? '已水平等距分布' : '已垂直等距分布');
  };

  F.changeZLevel = function (nodeIds, val) {
    if (state.readOnly || state.editing) return;
    const ids = nodeIds.slice();
    if (!ids.length) return;
    const doc = state.doc;
    const set = {};
    ids.forEach(function (id) { set[id] = true; });
    F.runMutation('调整层级', function () {
      const list = doc.nodes;
      const items = list.filter(function (n) { return set[n.id]; });
      const rest = list.filter(function (n) { return !set[n.id]; });
      if (val === 'top') doc.nodes = rest.concat(items);
      else if (val === 'bottom') doc.nodes = items.concat(rest);
      else if (val === 'up') {
        const arr = list.slice();
        for (let i = arr.length - 2; i >= 0; i--) {
          const a = arr[i], b = arr[i + 1];
          if (set[a.id] && !set[b.id] && F.isContainer(a.shape) === F.isContainer(b.shape)) { arr[i] = b; arr[i + 1] = a; }
        }
        doc.nodes = arr;
      } else if (val === 'down') {
        const arr = list.slice();
        for (let i = 1; i < arr.length; i++) {
          const a = arr[i - 1], b = arr[i];
          if (set[b.id] && !set[a.id] && F.isContainer(a.shape) === F.isContainer(b.shape)) { arr[i - 1] = b; arr[i] = a; }
        }
        doc.nodes = arr;
      }
    });
    F.renderAll();
    const names = { top: '置于顶层', bottom: '置于底层', up: '上移一层', down: '下移一层' };
    F.setStatus('已' + (names[val] || '调整层级'));
  };

  /* ================= 属性面板操作 ================= */
  function applyShapeStyle(n, style) {
    n.style = F.styleForShape(n.shape, Object.assign({}, n.style, style));
  }
  function onProp(prop, val) {
    if (state.readOnly) return;
    const doc = state.doc;
    const nodes = selectedNodes();
    const edges = selectedEdges();
    if (prop === 'delete') { F.deleteSelection(); return; }
    if (prop === 'fit') { F.fitView(); return; }
    if (prop === 'help') { F.openHelp(); return; }
    if (prop === 'edit-label') { if (edges[0]) F.startEditing('label', edges[0].id, { selectAll: true }); return; }
    if (prop === 'clear-label') {
      if (!edges[0]) return;
      F.runMutation('移除标签', function () { edges[0].label = ''; edges[0]._lHtml = null; });
      F.renderAll();
      F.setStatus('已移除连线标签');
      return;
    }
    if (prop === 'zlevel') { F.changeZLevel(state.selection.nodes, val); return; }

    if (edges.length && !nodes.length) {
      const mergeKey = (prop === 'edge-palette' || prop === 'routing' || prop === 'edge-dash' || prop === 'arrow-start' || prop === 'arrow-end' || prop === 'edge-bw' || prop === 'edge-color') ? 'edge-style:' + prop : null;
      const label = prop === 'routing' ? '连线类型' : prop === 'edge-palette' || prop === 'edge-color' ? '连线颜色' : prop === 'edge-bw' ? '连线粗细' : prop === 'edge-dash' ? '连线虚实' : '连线箭头';
      F.runMutation(label, function () {
        edges.forEach(function (e) {
          if (prop === 'routing') { e.routing = ['ortho', 'straight', 'curve'].indexOf(val) >= 0 ? val : 'ortho'; }
          else if (prop === 'arrow-start') { e.style.arrowStart = val; }
          else if (prop === 'arrow-end') { e.style.arrowEnd = val; }
          else if (prop === 'edge-palette') {
            const p = F.EDGE_PALETTE[Number(val)];
            if (p) e.style.stroke = p.color;
          } else if (prop === 'edge-color') { e.style.stroke = F.validColor(val, e.style.stroke); }
          else if (prop === 'edge-bw') { e.style.strokeWidth = F.clamp(Number(val) || 1.5, 0.5, 6); }
          else if (prop === 'edge-dash') { e.style.dash = val === 'dashed' ? 'dashed' : 'solid'; }
        });
      }, { mergeKey: mergeKey });
      F.renderAll();
      return;
    }

    if (!nodes.length) return;
    const mergeKey = prop === 'palette' || prop === 'cpalette' ? 'palette' : null;
    let label = '修改样式';
    if (prop === 'palette' || prop === 'cpalette' || prop === 'fill' || prop === 'stroke' || prop === 'band' || prop === 'text') label = '修改配色';
    else if (prop === 'shape' || prop === 'ctshape') label = '切换形状';
    else if (prop === 'bw' || prop === 'dash') label = '修改边框';
    else if (prop === 'font' || prop === 'align') label = '修改文字';
    F.runMutation(label, function () {
      nodes.forEach(function (n) {
        const isCont = F.isContainer(n.shape);
        if (prop === 'shape' && !isCont) {
          if (!F.SHAPES[val] || F.isContainer(val) || n.shape === val) return;
          const old = n.shape;
          n.shape = val;
          const meta = F.SHAPES[val];
          const def = F.defaultStyleFor(val);
          if (val === 'text') {
            n.style.fill = 'none';
            n.style.stroke = 'none';
          } else if (old === 'text') {
            n.style = def;
          } else if (n.style.fill === 'none') {
            n.style.fill = def.fill;
            n.style.stroke = def.stroke;
            n.style.textColor = def.textColor;
          }
          n.w = Math.max(n.w, meta.minW);
          n.h = Math.max(n.h, meta.minH);
        } else if (prop === 'ctshape' && isCont) {
          if (['group', 'lane-h', 'lane-v'].indexOf(val) < 0 || n.shape === val) return;
          n.shape = val;
          const meta = F.SHAPES[val];
          n.w = Math.max(n.w, meta.minW);
          n.h = Math.max(n.h, meta.minH);
          n.style = F.styleForShape(val, n.style);
          n.parent = containerParentFor(n);
        } else if (prop === 'palette') {
          if (isCont) return;
          const p = F.PALETTE[Number(val)];
          if (p) { n.style.fill = p.fill; n.style.stroke = p.stroke; n.style.textColor = p.text; }
        } else if (prop === 'cpalette') {
          if (!isCont) return;
          const p = F.CONTAINER_PALETTE[Number(val)];
          if (p) { n.style.fill = p.fill; n.style.band = p.band; n.style.stroke = p.stroke; n.style.textColor = p.text; }
        } else if (prop === 'fill') {
          n.style.fill = F.validColor(val, n.style.fill);
        } else if (prop === 'stroke') {
          n.style.stroke = F.validColor(val, n.style.stroke);
        } else if (prop === 'band') {
          n.style.band = F.validColor(val, n.style.band || n.style.fill);
        } else if (prop === 'text') {
          n.style.textColor = F.validColor(val, n.style.textColor);
        } else if (prop === 'bw') {
          n.style.strokeWidth = F.clamp(Number(val) || 1.5, 0.5, 6);
        } else if (prop === 'dash') {
          n.style.dash = val === 'dashed' ? 'dashed' : 'solid';
        } else if (prop === 'font') {
          n.style.fontSize = F.clamp(Number(val) || (isCont ? 13 : 14), 9, 48);
        } else if (prop === 'align') {
          n.style.align = ['left', 'center', 'right'].indexOf(val) >= 0 ? val : 'center';
        }
      });
    }, { mergeKey: mergeKey });
    F.renderAll();
  }

  /* ================= 指针交互 ================= */
  function nodeAtClient(clientX, clientY) {
    const el = document.elementFromPoint(clientX, clientY);
    if (!el) return null;
    if (el.closest && el.closest('.panel, .multi-bar, .fmt-bar, .toolbar, .doc-bar, .statusbar, .modal, .editor-layer')) return null;
    const g = el.closest ? el.closest('.node') : null;
    if (!g) return null;
    return nodeById(g.getAttribute('data-id'));
  }

  function onPointerDown(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('.panel, .multi-bar, .fmt-bar, .panel-fab, .editor-layer, .drop-mask, .readonly-badge')) return;
    if (!els.modal.hidden) return;
    if (state.editing) {
      F.commitEditing();
      e.preventDefault();
      return;
    }
    if (e.button === 2) return;
    const doc = state.doc;
    if (!doc) return;
    els.wrap.focus({ preventScroll: true });
    const cr = wrapRect();
    const sx = e.clientX - cr.left, sy = e.clientY - cr.top;
    const wp = F.s2w(sx, sy);
    try { e.preventDefault(); } catch (err) {}

    /* 触屏多指缩放 */
    if (e.pointerType === 'touch') {
      activeTouches[e.pointerId] = { x: e.clientX, y: e.clientY };
      const tids = Object.keys(activeTouches);
      if (tids.length >= 2) {
        if (state.drag) state.drag = null;
        els.wrap.classList.remove('is-panning');
        const a = activeTouches[tids[0]], b = activeTouches[tids[1]];
        const mx = (a.x + b.x) / 2 - cr.left, my = (a.y + b.y) / 2 - cr.top;
        state.drag = {
          type: 'pinch',
          startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
          startZoom: doc.view.zoom,
          anchorWorld: F.s2w(mx, my)
        };
        return;
      }
    } else if (e.button === 1) {
      startPan(sx, sy);
      return;
    }

    /* 连接桩：拖出连线 */
    const portEl = t.closest('.port');
    if (portEl && !state.readOnly) {
      const nid = portEl.getAttribute('data-node');
      const anchor = portEl.getAttribute('data-port');
      const n = nodeById(nid);
      if (!n) return;
      const ap = F.anchorPoint(n, anchor);
      state.drag = {
        type: 'edge-create', fromNodeId: nid, fromAnchor: anchor,
        startWorld: { x: ap.x, y: ap.y }, startScreen: { x: sx, y: sy },
        cursorScreen: { x: sx, y: sy }, cursorWorld: wp,
        targetNodeId: null, blankNew: null,
        beforeSnap: F.snapshotNow(),
        prevSelection: { nodes: state.selection.nodes.slice(), edges: [] }
      };
      return;
    }
    /* 缩放手柄 */
    const handleEl = t.closest('.handle');
    if (handleEl && !state.readOnly) {
      const nid = handleEl.getAttribute('data-node');
      const n = nodeById(nid);
      if (!n) return;
      state.drag = {
        type: 'resize', nodeId: nid, handle: handleEl.getAttribute('data-handle'),
        rect0: { x: n.x, y: n.y, w: n.w, h: n.h },
        startWorld: wp, beforeSnap: F.snapshotNow(), changed: false
      };
      return;
    }
    /* 连线端点重连 */
    const endEl = t.closest('.edge-end');
    if (endEl && !state.readOnly) {
      const edge = edgeById(state.selection.edges[0]);
      if (!edge) return;
      const end = endEl.getAttribute('data-end');
      const fixed = end === 'from' ? edge.to : edge.from;
      const fn = nodeById(fixed.node);
      if (!fn) return;
      const map = nodeMapOf(doc);
      const route = F.edgeRoute(edge, map);
      const fp = F.anchorPoint(fn, route ? (end === 'from' ? route.anchors.to : route.anchors.from) : 'auto');
      state.drag = {
        type: 'edge-reconnect', edgeId: edge.id, end: end,
        fixedNodeId: fn.id, fixedAnchor: route ? (end === 'from' ? route.anchors.to : route.anchors.from) : 'auto',
        fixedWorld: { x: fp.x, y: fp.y },
        startScreen: (function () { const p = F.w2s(fp.x, fp.y); return { x: p.x, y: p.y }; })(),
        cursorScreen: { x: sx, y: sy }, cursorWorld: wp,
        targetNodeId: null, targetAnchor: 'auto',
        beforeSnap: F.snapshotNow()
      };
      return;
    }
    /* 连线标签 / 连线命中 */
    const labelEl = t.closest('.edge-label-fo');
    if (labelEl) {
      selectEdgeOnClick(labelEl.getAttribute('data-edge'), !!(e.shiftKey || e.metaKey || e.ctrlKey));
      return;
    }
    const hitEl = t.closest('.edge-hit');
    if (hitEl) {
      selectEdgeOnClick(hitEl.getAttribute('data-edge'), !!(e.shiftKey || e.metaKey || e.ctrlKey));
      return;
    }
    /* 节点 */
    const nodeEl = t.closest('.node');
    if (nodeEl) {
      const id = nodeEl.getAttribute('data-id');
      const node = nodeById(id);
      if (!node) return;
      const multi = e.shiftKey || e.metaKey || e.ctrlKey;
      if (multi) { toggleNodeSelection(id); return; }
      let selChanged = false;
      if (!state.selection.nodes.includes(id)) {
        state.selection = { nodes: [id], edges: [] };
        selChanged = true;
      } else if (state.selection.edges.length) {
        state.selection.edges = [];
        selChanged = true;
      }
      if (selChanged) F.renderSelectionUi();
      if (state.readOnly) return;
      startMoveDrag(sx, sy, wp, id);
      return;
    }
    /* 空白 */
    if (state.readOnly) { startPan(sx, sy); return; }
    if (e.shiftKey) { startMarquee(sx, sy); return; }
    startPan(sx, sy);
  }

  function startPan(sx, sy) {
    state.drag = {
      type: 'pan', startSx: sx, startSy: sy,
      startView: { x: view().x, y: view().y }, moved: false
    };
    els.wrap.classList.add('is-panning');
  }

  function startMoveDrag(sx, sy, wp, clickId) {
    const doc = state.doc;
    const roots = state.selection.nodes.slice();
    if (!roots.length) return;
    const moveSet = collectMoveIds(roots);
    const orig = {};
    let bx = Infinity, by = Infinity, br = -Infinity, bb = -Infinity;
    Object.keys(moveSet).forEach(function (id) {
      const n = nodeById(id);
      if (!n) return;
      orig[id] = { x: n.x, y: n.y };
    });
    roots.forEach(function (id) {
      const n = nodeById(id);
      if (!n) return;
      bx = Math.min(bx, n.x); by = Math.min(by, n.y);
      br = Math.max(br, n.x + n.w); bb = Math.max(bb, n.y + n.h);
    });
    if (!isFinite(bx)) return;
    state.drag = {
      type: 'move', startSx: sx, startSy: sy, startWorld: wp,
      roots: roots, clickId: clickId, moveSet: moveSet, orig: orig,
      bounds: { x: bx, y: by, w: br - bx, h: bb - by },
      beforeSnap: F.snapshotNow(), moved: false, alignLines: []
    };
  }

  function startMarquee(sx, sy) {
    state.drag = {
      type: 'marquee', startSx: sx, startSy: sy,
      rect: { x: sx, y: sy, w: 0, h: 0 }
    };
    if (state.selection.nodes.length || state.selection.edges.length) {
      state.selection = { nodes: [], edges: [] };
      F.scheduleRender(false);
    }
  }

  function onPointerMove(e) {
    if (e.pointerType === 'touch' && activeTouches[e.pointerId]) {
      activeTouches[e.pointerId] = { x: e.clientX, y: e.clientY };
    }
    const d = state.drag;
    if (!d) return;
    const doc = state.doc;
    const cr = wrapRect();
    const sx = e.clientX - cr.left, sy = e.clientY - cr.top;

    if (d.type === 'pinch') {
      const tids = Object.keys(activeTouches);
      if (tids.length < 2) return;
      const a = activeTouches[tids[0]], b = activeTouches[tids[1]];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mx = (a.x + b.x) / 2 - cr.left, my = (a.y + b.y) / 2 - cr.top;
      const z = F.clampZoom(d.startZoom * dist / d.startDist);
      doc.view.zoom = z;
      doc.view.x = mx - d.anchorWorld.x * z;
      doc.view.y = my - d.anchorWorld.y * z;
      F.updateZoomLabel();
      F.scheduleRender(false);
      return;
    }
    const wp = F.s2w(sx, sy);
    if (d.type === 'pan') {
      const dx = sx - d.startSx, dy = sy - d.startSy;
      if (!d.moved && Math.hypot(dx, dy) > 2) d.moved = true;
      doc.view.x = d.startView.x + dx;
      doc.view.y = d.startView.y + dy;
      F.scheduleRender(false);
      return;
    }
    if (d.type === 'move') {
      if (!d.moved) {
        if (Math.hypot(sx - d.startSx, sy - d.startSy) < 3) return;
        d.moved = true;
      }
      let dx = wp.x - d.startWorld.x, dy = wp.y - d.startWorld.y;
      const alt = e.altKey;
      /* 网格吸附 */
      if (state.prefs.snap && !alt) {
        const tx = F.snapValue(d.bounds.x + dx), ty = F.snapValue(d.bounds.y + dy);
        dx += tx - (d.bounds.x + dx);
        dy += ty - (d.bounds.y + dy);
      }
      /* 对齐辅助线 */
      d.alignLines = [];
      if (state.prefs.align && !alt) {
        const tol = 6 / doc.view.zoom;
        const mv = {
          l: d.bounds.x + dx, c: d.bounds.x + dx + d.bounds.w / 2, r: d.bounds.x + dx + d.bounds.w,
          t: d.bounds.y + dy, m: d.bounds.y + dy + d.bounds.h / 2, b: d.bounds.y + dy + d.bounds.h
        };
        let bestX = null, bestY = null;
        doc.nodes.forEach(function (n) {
          if (d.moveSet[n.id]) return;
          const rx = n.x, ry = n.y, rw = n.w, rh = n.h;
          const refX = { l: rx, c: rx + rw / 2, r: rx + rw };
          const refY = { t: ry, m: ry + rh / 2, b: ry + rh };
          ['l', 'c', 'r'].forEach(function (mk) {
            ['l', 'c', 'r'].forEach(function (rk) {
              const delta = refX[rk] - mv[mk];
              if (Math.abs(delta) <= tol && (!bestX || Math.abs(delta) < Math.abs(bestX.delta))) {
                bestX = { delta: delta, line: refX[rk], refTop: ry, refBottom: ry + rh };
              }
            });
          });
          ['t', 'm', 'b'].forEach(function (mk) {
            ['t', 'm', 'b'].forEach(function (rk) {
              const delta = refY[rk] - mv[mk];
              if (Math.abs(delta) <= tol && (!bestY || Math.abs(delta) < Math.abs(bestY.delta))) {
                bestY = { delta: delta, line: refY[rk], refLeft: rx, refRight: rx + rw };
              }
            });
          });
        });
        if (bestX) {
          dx += bestX.delta;
          d.alignLines.push({ x1: bestX.line, y1: Math.min(d.bounds.y + dy, bestX.refTop) - 14, x2: bestX.line, y2: Math.max(d.bounds.y + dy + d.bounds.h, bestX.refBottom) + 14 });
        }
        if (bestY) {
          dy += bestY.delta;
          d.alignLines.push({ x1: Math.min(d.bounds.x + dx, bestY.refLeft) - 14, y1: bestY.line, x2: Math.max(d.bounds.x + dx + d.bounds.w, bestY.refRight) + 14, y2: bestY.line });
        }
      }
      Object.keys(d.orig).forEach(function (id) {
        const n = nodeById(id);
        if (!n) return;
        n.x = F.round2(d.orig[id].x + dx);
        n.y = F.round2(d.orig[id].y + dy);
      });
      F.scheduleRender(false);
      return;
    }
    if (d.type === 'resize') {
      const n = nodeById(d.nodeId);
      if (!n) return;
      const meta = F.SHAPES[n.shape] || F.SHAPES.process;
      const alt = e.altKey;
      let dx = wp.x - d.startWorld.x, dy = wp.y - d.startWorld.y;
      const hd = d.handle;
      let x = d.rect0.x, y = d.rect0.y, w = d.rect0.w, h = d.rect0.h;
      if (hd.indexOf('e') >= 0) w = Math.max(meta.minW, d.rect0.w + dx);
      if (hd.indexOf('s') >= 0) h = Math.max(meta.minH, d.rect0.h + dy);
      if (hd.indexOf('w') >= 0) {
        const right = d.rect0.x + d.rect0.w;
        x = Math.min(right - meta.minW, d.rect0.x + dx);
        w = right - x;
      }
      if (hd.indexOf('n') >= 0) {
        const bottom = d.rect0.y + d.rect0.h;
        y = Math.min(bottom - meta.minH, d.rect0.y + dy);
        h = bottom - y;
      }
      if (state.prefs.snap && !alt) {
        if (hd.indexOf('e') >= 0) w = Math.max(meta.minW, F.snapValue(x + w) - x);
        if (hd.indexOf('s') >= 0) h = Math.max(meta.minH, F.snapValue(y + h) - y);
        if (hd.indexOf('w') >= 0) {
          const right = d.rect0.x + d.rect0.w;
          x = Math.min(right - meta.minW, F.snapValue(x));
          w = right - x;
        }
        if (hd.indexOf('n') >= 0) {
          const bottom = d.rect0.y + d.rect0.h;
          y = Math.min(bottom - meta.minH, F.snapValue(y));
          h = bottom - y;
        }
      }
      n.x = F.round2(x); n.y = F.round2(y); n.w = F.round2(w); n.h = F.round2(h);
      d.changed = true;
      F.scheduleRender(false);
      return;
    }
    if (d.type === 'edge-create') {
      d.cursorScreen = { x: sx, y: sy };
      d.cursorWorld = wp;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      let inChrome = !!(el && el.closest && el.closest('.panel, .multi-bar, .fmt-bar, .toolbar, .doc-bar, .statusbar, .modal, .editor-layer'));
      const targetNode = inChrome ? null : nodeAtClient(e.clientX, e.clientY);
      if (targetNode && targetNode.id !== d.fromNodeId && !F.isContainer(targetNode.shape)) {
        d.targetNodeId = targetNode.id;
        d.blankNew = null;
      } else {
        d.targetNodeId = null;
        d.blankNew = null;
        const distS = Math.hypot(sx - d.startScreen.x, sy - d.startScreen.y);
        if (!inChrome && targetNode !== undefined && distS > 36 && !(targetNode && targetNode.id === d.fromNodeId)) {
          const bw = 140, bh = 56;
          d.blankNew = { x: wp.x - bw / 2, y: wp.y - bh / 2, w: bw, h: bh };
        }
      }
      F.scheduleRender(false);
      return;
    }
    if (d.type === 'edge-reconnect') {
      d.cursorScreen = { x: sx, y: sy };
      d.cursorWorld = wp;
      const targetNode = nodeAtClient(e.clientX, e.clientY);
      if (targetNode && targetNode.id !== d.fixedNodeId && !F.isContainer(targetNode.shape)) {
        d.targetNodeId = targetNode.id;
        const relX = (wp.x - targetNode.x) / Math.max(1, targetNode.w);
        const relY = (wp.y - targetNode.y) / Math.max(1, targetNode.h);
        let anchor = 'auto';
        if (relX <= 0.22) anchor = 'l';
        else if (relX >= 0.78) anchor = 'r';
        else if (relY <= 0.22) anchor = 't';
        else if (relY >= 0.78) anchor = 'b';
        d.targetAnchor = anchor;
      } else {
        d.targetNodeId = null;
        d.targetAnchor = 'auto';
      }
      F.scheduleRender(false);
      return;
    }
    if (d.type === 'marquee') {
      const x = Math.min(d.startSx, sx), y = Math.min(d.startSy, sy);
      const w = Math.abs(sx - d.startSx), h = Math.abs(sy - d.startSy);
      d.rect = { x: x, y: y, w: w, h: h };
      const fx = (x - doc.view.x) / doc.view.zoom, fy = (y - doc.view.y) / doc.view.zoom;
      const fw = w / doc.view.zoom, fh = h / doc.view.zoom;
      const picked = [];
      doc.nodes.forEach(function (n) {
        if (F.isContainer(n.shape)) {
          if (n.x >= fx && n.y >= fy && n.x + n.w <= fx + fw && n.y + n.h <= fy + fh) picked.push(n.id);
        } else {
          if (n.x >= fx && n.y >= fy && n.x + n.w <= fx + fw && n.y + n.h <= fy + fh) picked.push(n.id);
        }
      });
      state.selection = { nodes: picked, edges: [] };
      F.scheduleRender(false);
      return;
    }
  }

  function onPointerUp(e) {
    if (e.pointerType === 'touch' && activeTouches[e.pointerId]) delete activeTouches[e.pointerId];
    const d = state.drag;
    if (!d) return;
    if (d.type === 'pinch') {
      if (Object.keys(activeTouches).length < 2) state.drag = null;
      return;
    }
    state.drag = null;
    const doc = state.doc;
    const cr = wrapRect();
    const sx = e.clientX - cr.left, sy = e.clientY - cr.top;
    els.wrap.classList.remove('is-panning');

    if (d.type === 'pan') {
      if (!d.moved) {
        if (state.selection.nodes.length || state.selection.edges.length) {
          state.selection = { nodes: [], edges: [] };
          F.renderSelectionUi();
        }
      }
      if (F.scheduleAutosave) F.scheduleAutosave();
      return;
    }
    if (d.type === 'move') {
      if (d.moved) {
        refreshParents(Object.keys(d.moveSet));
        F.commitInteraction(d.beforeSnap, '移动');
        F.setStatus('已移动选中项（Ctrl+Z 可撤销）');
        F.renderAll();
      } else if (d.roots.length > 1 && d.roots.indexOf(d.clickId) >= 0) {
        state.selection = { nodes: [d.clickId], edges: [] };
        F.renderSelectionUi();
      } else {
        F.renderOverlay();
      }
      return;
    }
    if (d.type === 'resize') {
      if (d.changed) {
        refreshParents(state.selection.nodes.slice());
        F.commitInteraction(d.beforeSnap, '调整大小');
        F.renderAll();
      } else {
        F.renderOverlay();
      }
      return;
    }
    if (d.type === 'edge-create') {
      if (d.targetNodeId) {
        const from = nodeById(d.fromNodeId), to = nodeById(d.targetNodeId);
        if (from && to) {
          let newEdge = null;
          F.runMutation('连线', function () {
            newEdge = F.createEdge({ node: d.fromNodeId, anchor: d.fromAnchor }, { node: d.targetNodeId, anchor: 'auto' });
            doc.edges.push(newEdge);
            state.selection = { nodes: [], edges: [newEdge.id] };
          });
          F.renderAll();
          F.setStatus('已创建连线（双击连线可添加标签）');
        }
        return;
      }
      if (d.blankNew) {
        const bw = 140, bh = 56;
        const world = d.cursorWorld || { x: d.blankNew.x + bw / 2, y: d.blankNew.y + bh / 2 };
        const x = Math.round(world.x - bw / 2), y = Math.round(world.y - bh / 2);
        const beforeSnap = d.beforeSnap;
        let newNode = null;
        F.runMutation('新建节点', function () {
          const node = F.createNode('process', { x: x, y: y, w: bw, h: bh, text: '' });
          const c = F.containerAt(doc, x + bw / 2, y + bh / 2, {});
          node.parent = c ? c.id : null;
          doc.nodes.push(node);
          const edge = F.createEdge({ node: d.fromNodeId, anchor: d.fromAnchor }, { node: node.id, anchor: 'auto' });
          doc.edges.push(edge);
          state.selection = { nodes: [node.id], edges: [] };
          newNode = node;
        });
        if (newNode) {
          const hh = F.ensureHistory();
          if (hh.undo.length && hh.undo[hh.undo.length - 1].snap === beforeSnap) hh.undo.pop();
          F.renderAll();
          F.startEditing('node', newNode.id, {
            selectAll: true, beforeSnap: beforeSnap, isNew: true,
            historyLabel: '新建节点', prevSelection: d.prevSelection || { nodes: [], edges: [] }
          });
        }
        return;
      }
      F.renderOverlay();
      return;
    }
    if (d.type === 'edge-reconnect') {
      if (d.targetNodeId) {
        const edge = edgeById(d.edgeId);
        if (edge) {
          const endKey = d.end;
          const curEnd = edge[endKey];
          if (curEnd.node !== d.targetNodeId || curEnd.anchor !== d.targetAnchor) {
            F.runMutation('重连连线', function () {
              edge[endKey] = { node: d.targetNodeId, anchor: d.targetAnchor };
            });
            F.setStatus('已重新连接连线端点');
          }
        }
        F.renderAll();
      } else {
        F.renderOverlay();
      }
      return;
    }
    if (d.type === 'marquee') {
      F.renderAll();
      if (state.selection.nodes.length) F.setStatus('已选中 ' + state.selection.nodes.length + ' 个节点/容器');
      return;
    }
  }

  function onWheel(e) {
    const doc = state.doc;
    if (!doc) return;
    if (state.editing) F.commitEditing();
    const cr = wrapRect();
    const sx = e.clientX - cr.left, sy = e.clientY - cr.top;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.0016);
      F.setZoom(doc.view.zoom * factor, { x: sx, y: sy });
    } else {
      e.preventDefault();
      if (e.shiftKey && !e.deltaX) {
        doc.view.x -= e.deltaY;
      } else {
        doc.view.x -= e.deltaX;
        doc.view.y -= e.deltaY;
      }
      F.scheduleRender(false);
      if (F.scheduleAutosave) F.scheduleAutosave();
    }
  }

  function onDblClick(e) {
    if (state.readOnly || state.editing) return;
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('.panel, .multi-bar, .fmt-bar, .editor-layer, .panel-fab, .modal')) return;
    const nodeEl = t.closest('.node');
    if (nodeEl) {
      const n = nodeById(nodeEl.getAttribute('data-id'));
      if (!n) return;
      F.startEditing(F.isContainer(n.shape) ? 'title' : 'node', n.id, { selectAll: true });
      return;
    }
    const edgeEl = t.closest('.edge-label-fo') || t.closest('.edge-hit');
    if (edgeEl) {
      const eid = edgeEl.getAttribute('data-edge');
      state.selection = { nodes: [], edges: [eid] };
      F.startEditing('label', eid, { selectAll: true });
      return;
    }
    if (t.closest('.port, .handle, .edge-end')) return;
    const cr = wrapRect();
    const wp = F.s2w(e.clientX - cr.left, e.clientY - cr.top);
    F.addShapeAt('process', wp, { edit: true });
  }

  /* ================= 键盘 ================= */
  function nudgeSelection(dx, dy) {
    if (state.readOnly || state.editing) return;
    const ids = state.selection.nodes.slice();
    if (!ids.length) return;
    F.runMutation('微移', function () {
      const moved = collectMoveIds(ids);
      Object.keys(moved).forEach(function (id) {
        const n = nodeById(id);
        if (n) { n.x = F.round2(n.x + dx); n.y = F.round2(n.y + dy); }
      });
      refreshParents(ids);
    }, { mergeKey: 'nudge' });
    F.renderAll();
  }

  function startEditSelection(kind) {
    const nodes = selectedNodes();
    const edges = selectedEdges();
    if (edges.length === 1 && !nodes.length) {
      F.startEditing('label', edges[0].id, { selectAll: true });
      return true;
    }
    if (nodes.length === 1 && !edges.length) {
      const n = nodes[0];
      F.startEditing(F.isContainer(n.shape) ? 'title' : 'node', n.id, { selectAll: true });
      return true;
    }
    return false;
  }

  function onKeyDown(e) {
    if (e.isComposing || e.keyCode === 229) return;
    const st = state;
    if (!st.doc) return;

    /* 编辑态 */
    if (st.editing) {
      if (e.key === 'Escape') { e.preventDefault(); F.cancelEditing(); return; }
      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        F.commitEditing();
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase();
        if (e.shiftKey && !e.altKey) {
          if (k === 'x') { e.preventDefault(); F.applyTextFormat('strike'); return; }
          if (k === 'h') { e.preventDefault(); F.applyTextFormat('highlight'); return; }
          return;
        }
        if (!e.altKey) {
          if (k === 'b') { e.preventDefault(); F.applyTextFormat('bold'); return; }
          if (k === 'i') { e.preventDefault(); F.applyTextFormat('italic'); return; }
          if (k === 'u') { e.preventDefault(); F.applyTextFormat('underline'); return; }
        }
      }
      return;
    }
    if (!els.modal.hidden) {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (F.closeModal) F.closeModal();
        return;
      }
      return;
    }
    if (isFormTarget(e.target)) return;

    const mod = e.ctrlKey || e.metaKey;
    const key = e.key;
    const k = key.length === 1 ? key.toLowerCase() : key;

    if (mod && !e.altKey) {
      if (k === 's') { e.preventDefault(); if (F.saveNow) F.saveNow(); return; }
      if (k === 'o') { e.preventDefault(); if (F.openFileDialog) F.openFileDialog(); return; }
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) F.redo(); else F.undo(); return; }
      if (k === 'y') { e.preventDefault(); F.redo(); return; }
      if (k === 'a') { e.preventDefault(); selectAll(); return; }
      if (k === 'd') { e.preventDefault(); F.duplicateSelection(); return; }
      if (k === 'c' || k === 'x' || k === 'v') {
        e.preventDefault();
        F.handleClipboardShortcut(e, k);
        return;
      }
      if (k === '0') { e.preventDefault(); F.setZoom(1); return; }
      if (k === '1') { e.preventDefault(); F.fitView(); return; }
      return;
    }

    if (key === 'F1' || key === '?') {
      e.preventDefault();
      if (F.openHelp) F.openHelp();
      return;
    }
    if (st.readOnly) {
      if (key === 'Escape') F.clearSelection();
      return;
    }

    if (key === 'Tab') {
      e.preventDefault();
      F.createFlowNode(e.shiftKey ? 'left' : 'right');
      return;
    }
    if (key === 'Enter') {
      e.preventDefault();
      F.createFlowNode(e.shiftKey ? 'up' : 'down');
      return;
    }
    if (key === ' ' || key === 'Spacebar') {
      if (startEditSelection()) e.preventDefault();
      return;
    }
    if (key === 'F2') {
      if (startEditSelection()) e.preventDefault();
      return;
    }
    if (key === 'Delete' || key === 'Backspace') {
      e.preventDefault();
      F.deleteSelection();
      return;
    }
    if (key === 'Escape') {
      if (state.selection.nodes.length || state.selection.edges.length) F.clearSelection();
      return;
    }
    if (key.indexOf('Arrow') === 0) {
      if (!state.selection.nodes.length) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const d = key === 'ArrowLeft' ? [-step, 0] : key === 'ArrowRight' ? [step, 0] : key === 'ArrowUp' ? [0, -step] : [0, step];
      nudgeSelection(d[0], d[1]);
      return;
    }
  }

  /* ================= 面板 / 拖放 / 绑定 ================= */
  function bindShapeTrack(chip) {
    const shape = chip.getAttribute('data-shape');
    chip.addEventListener('click', function () {
      if (state.readOnly) return;
      const c = viewCenterWorld();
      F.addShapeAt(shape, c);
      try { els.wrap.focus({ preventScroll: true }); } catch (err) {}
    });
    chip.addEventListener('dragstart', function (ev) {
      if (state.readOnly) { ev.preventDefault(); return; }
      try {
        ev.dataTransfer.setData('application/x-flow-shape', shape);
        ev.dataTransfer.effectAllowed = 'copy';
      } catch (err) {}
    });
  }

  function bindPanelDrag() {
    els.wrap.addEventListener('dragover', function (e) {
      const dt = e.dataTransfer;
      if (!dt || !dt.types) return;
      const types = Array.prototype.slice.call(dt.types);
      if (types.indexOf('Files') >= 0) {
        e.preventDefault();
        dt.dropEffect = 'copy';
        els.dropMask.hidden = false;
      } else if (types.indexOf('application/x-flow-shape') >= 0) {
        e.preventDefault();
        dt.dropEffect = 'copy';
        els.dropMask.hidden = true;
      }
    });
    els.wrap.addEventListener('dragleave', function (e) {
      if (!e.relatedTarget || !els.wrap.contains(e.relatedTarget)) els.dropMask.hidden = true;
    });
    els.wrap.addEventListener('drop', function (e) {
      const dt = e.dataTransfer;
      els.dropMask.hidden = true;
      if (!dt) return;
      const files = dt.files ? Array.prototype.slice.call(dt.files) : [];
      if (files.length) {
        e.preventDefault();
        if (F.openFilesFromDrop) F.openFilesFromDrop(files);
        return;
      }
      const shape = dt.getData('application/x-flow-shape');
      if (shape && F.SHAPES[shape] && !state.readOnly) {
        e.preventDefault();
        const t = e.target;
        if (t && t.closest && t.closest('.panel, .multi-bar, .fmt-bar')) return;
        const cr = wrapRect();
        const wp = F.s2w(e.clientX - cr.left, e.clientY - cr.top);
        F.addShapeAt(shape, wp);
      }
    });
  }

  function bindEditorElement() {
    const ed = els.editor;
    ed.addEventListener('input', function () {
      autosizeEditor();
      F.updateFmtBar();
    });
    ed.addEventListener('blur', function () {
      /* 延迟检查：如果焦点还停留在编辑器内（例如点击浮条，且被 preventDefault）则不提交 */
      setTimeout(function () {
        if (!state.editing) return;
        const active = document.activeElement;
        if (active === ed) return;
        /* 点击浮条/面板时浮条 mousedown 已 preventDefault，不会触发 blur */
        F.commitEditing();
      }, 0);
    });
    ed.addEventListener('paste', function (e) {
      /* 保留默认富文本粘贴，提交时白名单清理；换行会转成段落 */
    });
  }

  function bindUi() {
    /* 浮动格式条 */
    els.fmtBar.addEventListener('mousedown', function (e) { e.preventDefault(); e.stopPropagation(); });
    els.fmtBar.addEventListener('click', function (e) {
      const b = e.target.closest('.fmt-btn');
      if (!b) return;
      e.preventDefault();
      F.applyTextFormat(b.dataset.fmt);
    });

    /* 选中文本变化 → 刷新格式条 */
    document.addEventListener('selectionchange', function () {
      if (!state.editing) return;
      const sel = window.getSelection();
      if (sel && sel.rangeCount && els.editor.contains(sel.anchorNode)) F.updateFmtBar();
    });

    /* 属性面板 */
    els.propBody.addEventListener('click', function (e) {
      const sw = e.target.closest('.swatch');
      if (sw) { onProp(sw.dataset.prop, sw.dataset.idx); return; }
      const seg = e.target.closest('.seg-btn');
      if (seg) { onProp(seg.dataset.prop, seg.dataset.val); return; }
      const tg = e.target.closest('.toggle');
      if (tg) { togglePref(tg.dataset.toggle); return; }
      const btn = e.target.closest('[data-prop]');
      if (!btn) return;
      const prop = btn.dataset.prop;
      if (prop === 'zlevel') { onProp('zlevel', btn.dataset.val); return; }
      onProp(prop);
    });
    els.propBody.addEventListener('change', function (e) {
      const t = e.target;
      if (!t || !t.dataset) return;
      if (t.matches('select[data-prop]')) onProp(t.dataset.prop, t.value);
      else if (t.matches('input[type="color"][data-prop]')) onProp(t.dataset.prop, t.value);
    });

    /* 多选工具条 */
    els.multiBar.addEventListener('click', function (e) {
      const b = e.target.closest('.mb-btn');
      if (!b) return;
      const act = b.dataset.act || '';
      if (act.indexOf('align:') === 0) F.alignSelection(act.slice(6));
      else if (act.indexOf('dist:') === 0) F.distributeSelection(act.slice(5));
      else if (act.indexOf('z:') === 0) F.changeZLevel(state.selection.nodes, act.slice(2));
      else if (act === 'del') F.deleteSelection();
      try { els.wrap.focus({ preventScroll: true }); } catch (err) {}
    });

    /* 形状面板 */
    Array.prototype.forEach.call(els.shapePanel.querySelectorAll('.shape-item'), bindShapeTrack);
    els.shapeCollapse.addEventListener('click', function () { setPanelCollapsed('shape', true); });
    els.shapeFab.addEventListener('click', function () { setPanelCollapsed('shape', false); });
    els.propCollapse.addEventListener('click', function () { setPanelCollapsed('prop', true); });
    els.propFab.addEventListener('click', function () { setPanelCollapsed('prop', false); });

    /* 缩放控件 */
    $('zoom-in').addEventListener('click', function () { F.zoomBy(1.2); });
    $('zoom-out').addEventListener('click', function () { F.zoomBy(1 / 1.2); });
    $('zoom-label').addEventListener('click', function () { F.setZoom(1); });
    $('zoom-in-v').addEventListener('click', function () { F.zoomBy(1.2); });
    $('zoom-out-v').addEventListener('click', function () { F.zoomBy(1 / 1.2); });
    $('zoom-label-v').addEventListener('click', function () { F.fitView(); });

    /* 帮助按钮 */
    $('btn-help').addEventListener('click', function () { if (F.openHelp) F.openHelp(); });
  }

  F.initEditor = function () {
    ['shape-panel', 'prop-panel', 'prop-body', 'prop-title', 'shape-fab', 'prop-fab', 'shape-collapse', 'prop-collapse', 'shape-list',
      'multi-bar', 'fmt-bar', 'editor-layer', 'text-editor', 'canvas-wrap', 'drop-mask', 'status-text', 'toast', 'modal', 'canvas-svg', 'viewport', 'overlay', 'grid-bg'
    ].forEach(function (id) { els[id.replace(/-([a-z])/g, function (m, c) { return c.toUpperCase(); })] = $(id); });
    els.shapePanel = $('shape-panel');
    els.propPanel = $('prop-panel');
    els.propFab = $('prop-fab');
    els.shapeFab = $('shape-fab');
    els.multiBar = $('multi-bar');
    els.fmtBar = $('fmt-bar');
    els.editor = $('text-editor');
    els.editorLayer = $('editor-layer');
    els.wrap = $('canvas-wrap');
    els.dropMask = $('drop-mask');
    els.modal = $('modal');

    state.readOnly = document.documentElement.classList.contains('is-view-only');
    F.loadPrefs();
    state.history = { undo: [], redo: [], mergeKey: null, mergeAt: 0 };

    F.initShapePanel();
    bindUi();
    bindEditorElement();
    bindPanelDrag();
    applyPanelState();

    /* 窄屏默认收起面板 */
    if (!state.readOnly && window.innerWidth < 900) {
      state.prefs.ui = state.prefs.ui || {};
      if (state.prefs.ui.shapeCollapsed == null) state.prefs.ui.shapeCollapsed = true;
      if (state.prefs.ui.propCollapsed == null) state.prefs.ui.propCollapsed = true;
      applyPanelState();
    }

    els.wrap.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    els.wrap.addEventListener('wheel', onWheel, { passive: false });
    els.wrap.addEventListener('dblclick', onDblClick);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', function () {
      if (state.editing) { F.positionEditor(); F.updateFmtBar(); }
    });
    window.addEventListener('blur', function () {
      if (state.drag && state.drag.type !== 'pinch') { state.drag = null; els.wrap.classList.remove('is-panning'); if (state.doc) F.renderScene(); }
    });
    try { document.execCommand('styleWithCSS', false, false); } catch (err) {}
  };

  F.isEditing = function () { return !!state.editing; };
  F.canvasWrap = function () { return els.wrap; };
})();
