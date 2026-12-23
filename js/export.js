/* 流程图 · 导出：纯矢量 SVG 构建（文本转为 <text>/<tspan> 排版，避免 foreignObject 导致 PNG/PDF 导出受限） */
(function () {
  'use strict';
  const F = window.Flow;
  const FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif";
  const FONT_ATTR = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif";
  const LINE_HEIGHT = 1.45;
  let measureCtx = null;

  function getCtx() {
    if (!measureCtx) {
      const c = document.createElement('canvas');
      measureCtx = c.getContext('2d');
    }
    return measureCtx;
  }
  function r2(n) { return Math.round(n * 100) / 100; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function measureText(text, fontSize, bold, italic) {
    const ctx = getCtx();
    ctx.font = (italic ? 'italic ' : '') + (bold ? '700 ' : '400 ') + fontSize + 'px ' + FONT_FAMILY;
    return ctx.measureText(text).width;
  }
  function isHl(bg) {
    const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(String(bg || ''));
    if (!m) return false;
    return Math.abs(+m[1] - 255) <= 6 && Math.abs(+m[2] - 229) <= 6 && Math.abs(+m[3] - 138) <= 6;
  }

  /* HTML 富文本 → 段落数组，每段为若干 run（保留行内格式） */
  function parseRichRuns(html) {
    const clean = F.sanitizeRichHtml(html);
    if (!clean) return [];
    const doc = new DOMParser().parseFromString('<div id="__exp_root">' + clean + '</div>', 'text/html');
    const root = doc.getElementById('__exp_root');
    if (!root) return [];
    const paras = [];
    let cur = [];
    function pushText(t, st) {
      if (!t) return;
      cur.push({ text: t, bold: !!st.bold, italic: !!st.italic, underline: !!st.underline, strike: !!st.strike, highlight: !!st.highlight, color: st.color || null });
    }
    function walk(node, st) {
      const kids = node.childNodes;
      for (let i = 0; i < kids.length; i++) {
        const c = kids[i];
        if (c.nodeType === 3) { pushText(c.nodeValue, st); continue; }
        if (c.nodeType !== 1) continue;
        const tag = c.tagName.toUpperCase();
        if (tag === 'BR') { cur.push({ br: true }); continue; }
        const ns = Object.assign({}, st);
        if (tag === 'B' || tag === 'STRONG') ns.bold = true;
        else if (tag === 'I' || tag === 'EM') ns.italic = true;
        else if (tag === 'U') ns.underline = true;
        else if (tag === 'S' || tag === 'STRIKE') ns.strike = true;
        else if (tag === 'SPAN') {
          const sty = c.style || {};
          if (sty.backgroundColor && isHl(sty.backgroundColor)) ns.highlight = true;
          if (sty.color) ns.color = sty.color;
          if (sty.fontWeight && (sty.fontWeight === 'bold' || +sty.fontWeight >= 600)) ns.bold = true;
          if (sty.fontStyle === 'italic') ns.italic = true;
          const td = String(sty.textDecorationLine || sty.textDecoration || '');
          if (td.indexOf('underline') >= 0) ns.underline = true;
          if (td.indexOf('line-through') >= 0) ns.strike = true;
        }
        if (tag === 'P' || tag === 'DIV') {
          if (cur.length) { paras.push(cur); cur = []; }
          walk(c, ns);
          if (cur.length) { paras.push(cur); cur = []; }
        } else {
          walk(c, ns);
        }
      }
    }
    walk(root, { bold: false, italic: false, underline: false, strike: false, highlight: false, color: null });
    if (cur.length) paras.push(cur);
    return paras.filter(function (p) { return p.length > 0; });
  }

  function tokenize(text) {
    const chars = Array.from(text);
    const tokens = [];
    let word = '';
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (/[A-Za-z0-9_@#$%&+\-./\\:]/.test(ch)) { word += ch; continue; }
      if (word) { tokens.push(word); word = ''; }
      tokens.push(ch);
    }
    if (word) tokens.push(word);
    return tokens;
  }

  function makeToken(text, st, fontSize) {
    return {
      text: text,
      width: measureText(text, fontSize, st.bold, st.italic),
      bold: st.bold, italic: st.italic, underline: st.underline, strike: st.strike,
      highlight: st.highlight, color: st.color
    };
  }

  function layoutLines(paras, fontSize, maxWidth, forceBold) {
    const lines = [];
    let line = { tokens: [], width: 0 };
    const maxW = Math.max(8, maxWidth);
    function commit() { lines.push(line); line = { tokens: [], width: 0 }; }
    function addToken(tok, isSpace) {
      if (isSpace && !line.tokens.length) return;
      if (line.tokens.length && line.width + tok.width > maxW + 0.01) commit();
      if (tok.width > maxW + 0.01 && tok.text.length > 1) {
        /* 超长单词按字符拆开 */
        let chunk = '';
        const chars = Array.from(tok.text);
        for (let i = 0; i < chars.length; i++) {
          const test = chunk + chars[i];
          if (chunk && measureText(test, fontSize, tok.bold, tok.italic) > maxW) {
            line.tokens.push(makeToken(chunk, tok, fontSize));
            line.width += measureText(chunk, fontSize, tok.bold, tok.italic);
            commit();
            chunk = chars[i];
          } else {
            chunk = test;
          }
        }
        if (chunk) {
          const t = makeToken(chunk, tok, fontSize);
          if (line.tokens.length && line.width + t.width > maxW + 0.01) commit();
          line.tokens.push(t);
          line.width += t.width;
        }
        return;
      }
      line.tokens.push(tok);
      line.width += tok.width;
    }
    for (let pi = 0; pi < paras.length; pi++) {
      if (pi > 0) commit();
      const para = paras[pi];
      for (let ri = 0; ri < para.length; ri++) {
        const run = para[ri];
        if (run.br) {
          if (line.tokens.length) commit();
          continue;
        }
        const st = {
          bold: run.bold || !!forceBold, italic: run.italic, underline: run.underline,
          strike: run.strike, highlight: run.highlight, color: run.color
        };
        const toks = tokenize(run.text);
        for (let ti = 0; ti < toks.length; ti++) {
          const t = toks[ti];
          const tok = makeToken(t, st, fontSize);
          addToken(tok, /^\s+$/.test(t));
        }
      }
    }
    if (line.tokens.length || !lines.length) commit();
    return lines;
  }

  /* 生成 SVG 文本（无 foreignObject），坐标为世界坐标 */
  function textSvgFor(html, opts) {
    const paras = parseRichRuns(html);
    if (!paras.length) return '';
    const fontSize = opts.fontSize || 14;
    const lines = layoutLines(paras, fontSize, opts.w, opts.forceBold);
    const lineH = fontSize * LINE_HEIGHT;
    const totalH = lines.length * lineH;
    const top = opts.y + (opts.h - totalH) / 2;
    let out = '';
    lines.forEach(function (ln, i) {
      if (!ln.tokens.length) return;
      const cy = top + lineH * i + lineH / 2;
      let startX;
      if (opts.align === 'left') startX = opts.x;
      else if (opts.align === 'right') startX = opts.x + opts.w - ln.width;
      else startX = opts.x + (opts.w - ln.width) / 2;
      /* 合并相邻同样式 token，保证 <text> 中文字连贯可读 */
      const groups = [];
      ln.tokens.forEach(function (tok) {
        const last = groups[groups.length - 1];
        const same = last && last.bold === tok.bold && last.italic === tok.italic && last.underline === tok.underline &&
          last.strike === tok.strike && last.highlight === tok.highlight && last.color === tok.color;
        if (same) {
          last.text += tok.text;
          last.width += tok.width;
        } else {
          groups.push({
            text: tok.text, width: tok.width, bold: tok.bold, italic: tok.italic,
            underline: tok.underline, strike: tok.strike, highlight: tok.highlight, color: tok.color
          });
        }
      });
      let x = startX;
      groups.forEach(function (tok) {
        const color = tok.color || opts.color;
        if (tok.highlight) {
          out += '<rect x="' + r2(x - 1) + '" y="' + r2(cy - fontSize * 0.7) + '" width="' + r2(tok.width + 2) + '" height="' + r2(fontSize * 1.34) + '" rx="3" fill="' + F.HIGHLIGHT + '"/>';
        }
        const attrs = 'x="' + r2(x) + '" y="' + r2(cy) + '" dominant-baseline="central" font-size="' + fontSize + '" fill="' + color + '"' +
          (tok.bold ? ' font-weight="700"' : '') + (tok.italic ? ' font-style="italic"' : '');
        out += '<text ' + attrs + ' xml:space="preserve">' + esc(tok.text) + '</text>';
        if (tok.underline) {
          out += '<line x1="' + r2(x) + '" y1="' + r2(cy + fontSize * 0.5) + '" x2="' + r2(x + tok.width) + '" y2="' + r2(cy + fontSize * 0.5) + '" stroke="' + color + '" stroke-width="' + Math.max(1, fontSize / 14) + '"/>';
        }
        if (tok.strike) {
          out += '<line x1="' + r2(x) + '" y1="' + r2(cy) + '" x2="' + r2(x + tok.width) + '" y2="' + r2(cy) + '" stroke="' + color + '" stroke-width="' + Math.max(1, fontSize / 15) + '"/>';
        }
        x += tok.width;
      });
    });
    return out;
  }

  function exportArrows(route, edge) {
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
      const d = 'M ' + r2(point.x) + ' ' + r2(point.y) + ' L ' + r2(p1.x) + ' ' + r2(p1.y) + ' L ' + r2(p2.x) + ' ' + r2(p2.y) + ' Z';
      if (kind === 'open') return '<path d="' + d + '" fill="#ffffff" stroke="' + color + '" stroke-width="1.4" stroke-linejoin="round"/>';
      return '<path d="' + d + '" fill="' + color + '" stroke="' + color + '" stroke-width="1" stroke-linejoin="round"/>';
    }
    out += build(route.start, route.startDir, edge.style.arrowStart);
    out += build(route.end, route.endDir, edge.style.arrowEnd);
    return out;
  }

  function exportNode(n) {
    const st = n.style;
    const geo = F.geometryOf(n);
    const isCont = F.isContainer(n.shape);
    let out = '<g transform="translate(' + r2(n.x) + ',' + r2(n.y) + ')">';
    const dashAttr = st.dash === 'dashed' ? ' stroke-dasharray="6 5"' : '';
    if (n.shape !== 'text') {
      if (isCont) {
        geo.paths.forEach(function (p) {
          if (p.role === 'frame') {
            out += '<path d="' + p.d + '" fill="' + st.fill + '" stroke="' + st.stroke + '" stroke-width="' + st.strokeWidth + '"' + dashAttr + ' stroke-linejoin="round" stroke-linecap="round"/>';
          } else if (p.role === 'band') {
            out += '<path d="' + p.d + '" fill="' + st.band + '" stroke="none"/>';
          }
        });
        geo.deco.forEach(function (d) {
          out += '<path d="' + d + '" fill="none" stroke="' + st.stroke + '" stroke-width="' + Math.max(1, st.strokeWidth * 0.8) + '" stroke-linecap="round" opacity="0.55"/>';
        });
      } else {
        geo.paths.forEach(function (p) {
          out += '<path d="' + p.d + '" fill="' + st.fill + '" stroke="' + st.stroke + '" stroke-width="' + st.strokeWidth + '"' + dashAttr + ' stroke-linejoin="round" stroke-linecap="round"/>';
        });
        geo.deco.forEach(function (d) {
          out += '<path d="' + d + '" fill="none" stroke="' + st.stroke + '" stroke-width="' + Math.max(1, st.strokeWidth * 0.85) + '" stroke-linecap="round" stroke-linejoin="round" opacity="0.85"/>';
        });
      }
    }
    if (n.text) {
      const tb = geo.textBox;
      out += textSvgFor(n.text, {
        x: tb.x, y: tb.y, w: tb.w, h: tb.h,
        fontSize: st.fontSize || (isCont ? 13 : 14),
        color: st.textColor || '#332d3b',
        align: st.align || 'center',
        forceBold: isCont
      });
    }
    return out + '</g>';
  }

  F.buildExportSvg = function () {
    const doc = F.state.doc;
    const bounds = F.contentBounds(doc);
    const pad = 24;
    const x0 = Math.round(bounds.x - pad), y0 = Math.round(bounds.y - pad);
    const W = Math.max(1, Math.ceil(bounds.w + pad * 2));
    const H = Math.max(1, Math.ceil(bounds.h + pad * 2));
    const nodeMap = {};
    doc.nodes.forEach(function (n) { nodeMap[n.id] = n; });
    let body = '';

    /* 容器层（外层先画） */
    const containers = doc.nodes.filter(function (n) { return F.isContainer(n.shape); });
    containers.sort(function (a, b) { return F.depthOf(a, nodeMap) - F.depthOf(b, nodeMap); });
    containers.forEach(function (n) { body += exportNode(n); });

    /* 连线层 */
    doc.edges.forEach(function (e) {
      const r = F.edgeRoute(e, nodeMap);
      if (!r) return;
      body += '<path d="' + r.d + '" fill="none" stroke="' + e.style.stroke + '" stroke-width="' + e.style.strokeWidth + '"' +
        (e.style.dash === 'dashed' ? ' stroke-dasharray="6 5"' : '') + ' stroke-linecap="round" stroke-linejoin="round"/>';
      body += exportArrows(r, e);
    });

    /* 普通节点层 */
    doc.nodes.forEach(function (n) { if (!F.isContainer(n.shape)) body += exportNode(n); });

    /* 连线标签层 */
    doc.edges.forEach(function (e) {
      if (!e.label) return;
      const r = F.edgeRoute(e, nodeMap);
      if (!r) return;
      const size = F.labelSizeOf(e);
      if (!size.w) return;
      const lx = r.labelPoint.x - size.w / 2, ly = r.labelPoint.y - size.h / 2;
      body += '<rect x="' + r2(lx) + '" y="' + r2(ly) + '" width="' + size.w + '" height="' + size.h + '" rx="8" fill="#ffffff" stroke="#e3dbee" stroke-width="1"/>';
      body += textSvgFor(e.label, { x: lx + 8, y: ly + 3, w: size.w - 16, h: size.h - 6, fontSize: 12, color: '#4a4358', align: 'center' });
    });

    const svg = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" font-family="' + FONT_ATTR + '">' +
      '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#ffffff"/>' +
      '<g transform="translate(' + (-x0) + ',' + (-y0) + ')">' + body + '</g>' +
      '</svg>';
    return { svg: svg, W: W, H: H };
  };
  F.textSvgFor = textSvgFor; /* 供测试/调试 */
})();
