/* 流程图 · 文件管理：多标签页 / 本地句柄 / 自动备份 / 自动保存 / 导出 / 帮助弹窗 */
(function () {
  'use strict';
  const F = window.Flow;
  const $ = function (id) { return document.getElementById(id); };
  const state = F.state;

  const DEFAULT_FILE_NAME = '未命名流程图.json';
  const WORKSPACE_PREFIX = 'flowchart.workspace.v2.';
  const WINDOW_ID_KEY = 'flowchart.windowId';
  const HANDLE_DB_NAME = 'flowchart.handles.v1';
  const HANDLE_STORE = 'handles';
  const AUTO_SAVE_PREF_KEY = 'flowchart.autosavePref.v1';
  const AUTO_SAVE_INTERVAL_MS = 30000;
  const MAX_WORKSPACES = 10;
  const DIGEST_PREFIX = 'h:';

  let workspace = { tabs: [], activeId: null };
  let windowId = '';
  let tabSeq = 0;
  let autosaveTimer = 0;
  let autoSaveEnabled = false;
  let autoSaveTimer = 0;
  let autoSaveBusy = false;
  let autoSaveWarnedTabId = '';
  let exportBusy = false;
  let allowUnload = false;
  let modalMode = null;
  let ioBound = false;

  function els(id) { return $(id); }
  function inViewOnly() { return !!state.readOnly; }
  function displayName(name) {
    return String(name || '').replace(/\.json$/i, '') || '未命名流程图';
  }
  function baseName(name) {
    return String(name || '').replace(/\.[^./\\]+$/, '') || '流程图';
  }

  /* ================= 标签页 ================= */
  function makeTab(opts) {
    const o = opts || {};
    let doc = o.doc;
    if (!doc) doc = F.createBlankDoc();
    tabSeq += 1;
    const tab = {
      id: o.id || ('t' + Date.now().toString(36) + tabSeq.toString(36) + Math.random().toString(36).slice(2, 6)),
      name: o.name || DEFAULT_FILE_NAME,
      doc: doc,
      baseline: o.baseline !== undefined ? o.baseline : F.docDigest(doc),
      lastSavedAt: o.lastSavedAt || null,
      dirty: false,
      fileHandle: o.fileHandle || null,
      dirHandle: null,
      skipBackup: false,
      needsOverwriteConfirm: !!o.needsOverwriteConfirm,
      history: { undo: [], redo: [], mergeKey: null, mergeAt: 0 }
    };
    tab.dirty = isTabDirty(tab);
    return tab;
  }
  function isTabDirty(tab) {
    if (!tab) return false;
    if (!tab.baseline) return true;
    return F.docDigest(tab.doc) !== tab.baseline;
  }
  function tabById(id) {
    for (let i = 0; i < workspace.tabs.length; i++) if (workspace.tabs[i].id === id) return workspace.tabs[i];
    return null;
  }
  function activeTab() {
    return tabById(workspace.activeId) || workspace.tabs[0] || null;
  }
  function hasUnsavedChanges() {
    const tab = activeTab();
    return !!tab && isTabDirty(tab);
  }
  function anyUnsavedTabs() {
    try {
      for (let i = 0; i < workspace.tabs.length; i++) {
        if (isTabDirty(workspace.tabs[i])) return true;
      }
      return false;
    } catch (err) { return true; }
  }
  function isReusableBlankTab() {
    const tab = activeTab();
    if (!tab) return false;
    if (inViewOnly()) return false;
    return tab.name === DEFAULT_FILE_NAME && !tab.fileHandle && !isTabDirty(tab) && tab.doc.nodes.length <= 1 && tab.doc.edges.length === 0;
  }
  function commitPendingEdit() {
    if (F.isEditing && F.isEditing()) F.commitEditing();
  }

  F.refreshDirty = function () {
    let changed = false;
    workspace.tabs.forEach(function (tab) {
      const d = isTabDirty(tab);
      if (tab.dirty !== d) { tab.dirty = d; changed = true; }
    });
    if (changed) renderTabs();
  };

  function renderTabs() {
    const bar = els('doc-tabs');
    if (!bar) return;
    const ro = inViewOnly();
    let html = '';
    workspace.tabs.forEach(function (tab) {
      const active = tab.id === workspace.activeId;
      const dirty = isTabDirty(tab);
      html += '<div class="doc-tab' + (active ? ' is-active' : '') + '" data-id="' + tab.id + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" tabindex="' + (active ? '0' : '-1') + '" title="' + F.escapeHtml(tab.name) + '">' +
        '<span class="doc-name">' + F.escapeHtml(displayName(tab.name)) + '</span>' +
        (dirty ? '<span class="doc-dot" aria-hidden="true"></span>' : '') +
        (ro ? '' : '<button class="doc-close" type="button" data-close="' + tab.id + '" title="关闭" aria-label="关闭 ' + F.escapeHtml(displayName(tab.name)) + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>') +
        '</div>';
    });
    if (!ro) {
      html += '<button class="doc-add" id="doc-add" type="button" title="新建流程图" aria-label="新建流程图"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>';
    }
    bar.innerHTML = html;
    const cur = bar.querySelector('.doc-tab.is-active');
    if (cur) {
      const left = cur.offsetLeft, right = left + cur.offsetWidth;
      if (left < bar.scrollLeft) bar.scrollLeft = Math.max(0, left - 8);
      else if (right > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = right - bar.clientWidth + 8;
    }
  }

  function updateLastSaved() {
    const el = els('last-saved');
    if (!el) return;
    const tab = activeTab();
    el.textContent = tab && tab.lastSavedAt ? F.formatSavedAt(tab.lastSavedAt) : '';
  }
  F.updateLastSaved = updateLastSaved;

  function activateTab(tab, opts) {
    if (!tab) return;
    if (F.isEditing && F.isEditing()) F.endEditingCleanup();
    workspace.activeId = tab.id;
    state.tabs = workspace.tabs;
    state.activeTabId = tab.id;
    state.doc = tab.doc;
    if (!tab.history) tab.history = { undo: [], redo: [], mergeKey: null, mergeAt: 0 };
    state.history = tab.history;
    state.selection = { nodes: [], edges: [] };
    state.drag = null;
    state.hover = null;
    F.renderAll();
    renderTabs();
    updateLastSaved();
    F.updateAutoSaveUi();
    if (!(opts && opts.initial)) {
      const nm = displayName(tab.name);
      F.setStatus(tab.dirty ? '已切换到「' + nm + '」（有未保存的更改）' : '已切换到「' + nm + '」');
    }
  }

  async function requestSwitchTab(id) {
    if (inViewOnly()) {
      const t = tabById(id);
      if (t) activateTab(t);
      return;
    }
    const tab = tabById(id);
    if (!tab || tab.id === workspace.activeId) return;
    commitPendingEdit();
    if (hasUnsavedChanges()) {
      const cur = activeTab();
      const choice = await showDialog({
        title: '切换前是否保存？',
        message: '「' + displayName(cur.name) + '」有未保存的更改。切换到「' + displayName(tab.name) + '」前是否先保存当前文件？',
        actions: [
          { label: '取消', value: 'cancel' },
          { label: '不保存切换', value: 'discard' },
          { label: '保存并切换', value: 'save', kind: 'primary' }
        ]
      });
      if (choice === 'cancel') return;
      if (choice === 'save') {
        const saved = await saveToCurrentFile();
        if (!saved) return;
      }
    }
    activateTab(tab);
    saveAutosaveNow();
  }

  async function closeTab(id) {
    if (inViewOnly()) return;
    const tab = tabById(id);
    if (!tab) return;
    let isActive = tab.id === workspace.activeId;
    if (isActive) commitPendingEdit();
    if (isTabDirty(tab)) {
      const choice = await showDialog({
        title: '关闭前是否保存？',
        message: '「' + displayName(tab.name) + '」有未保存的更改。关闭这个标签页前是否先保存？',
        actions: [
          { label: '取消', value: 'cancel' },
          { label: '不保存关闭', value: 'discard' },
          { label: '保存并关闭', value: 'save', kind: 'primary' }
        ]
      });
      if (choice === 'cancel') return;
      if (choice === 'save') {
        if (!isActive) {
          activateTab(tab, { initial: true });
          isActive = true;
        }
        const saved = await saveToCurrentFile();
        if (!saved) return;
      }
    }
    const index = workspace.tabs.indexOf(tab);
    if (index < 0) return;
    workspace.tabs.splice(index, 1);
    if (!workspace.tabs.length) {
      const fresh = makeTab({ doc: F.createBlankDoc(), name: DEFAULT_FILE_NAME });
      workspace.tabs.push(fresh);
      activateTab(fresh, { initial: true });
      resetCurrentTabToBlank();
    } else if (tab.id === workspace.activeId) {
      activateTab(workspace.tabs[Math.min(index, workspace.tabs.length - 1)]);
    }
    renderTabs();
    persistHandleRecord();
    saveAutosaveNow();
  }

  /* ================= 弹窗 ================= */
  const MODAL_CARD_HTML = '<div class="modal-card"><h3 class="modal-title" id="modal-title"></h3><p class="modal-msg" id="modal-msg"></p><p class="modal-detail" id="modal-detail" hidden></p><div class="modal-actions" id="modal-actions"></div></div>';

  function showDialog(opts) {
    const o = opts || {};
    return new Promise(function (resolve) {
      const modal = els('modal');
      modal.innerHTML = MODAL_CARD_HTML;
      modal.querySelector('#modal-title').textContent = o.title || '';
      modal.querySelector('#modal-msg').textContent = o.message || '';
      const detailEl = modal.querySelector('#modal-detail');
      if (o.detail) {
        detailEl.textContent = o.detail;
        detailEl.hidden = false;
      }
      const actionsEl = modal.querySelector('#modal-actions');
      modalMode = 'dialog';
      let done = false;
      function finish(value) {
        if (done) return;
        done = true;
        modal.hidden = true;
        modalMode = null;
        modal.removeEventListener('pointerdown', onBackdrop);
        document.removeEventListener('keydown', onKey, true);
        const active = document.activeElement;
        if (active && modal.contains(active) && typeof active.blur === 'function') active.blur();
        resolve(value);
      }
      function onKey(ev) {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          finish(o.cancelValue || 'cancel');
        }
      }
      function onBackdrop(ev) {
        if (ev.target === modal) finish(o.cancelValue || 'cancel');
      }
      (o.actions || []).forEach(function (a) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mbtn' + (a.kind ? ' mbtn-' + a.kind : '');
        btn.textContent = a.label;
        btn.addEventListener('click', function () { finish(a.value); });
        actionsEl.appendChild(btn);
      });
      modal.addEventListener('pointerdown', onBackdrop);
      document.addEventListener('keydown', onKey, true);
      modal.hidden = false;
      const primary = actionsEl.querySelector('.mbtn-primary') || actionsEl.lastElementChild;
      if (primary) { try { primary.focus(); } catch (err) {} }
    });
  }
  function isDialogOpen() {
    const m = els('modal');
    return !!m && !m.hidden;
  }
  F.closeModal = function () {
    const m = els('modal');
    if (!m || m.hidden) return;
    if (modalMode === 'help') {
      m.hidden = true;
      m.innerHTML = '';
      modalMode = null;
      if (F.canvasWrap) F.canvasWrap().focus({ preventScroll: true });
    }
  };

  async function confirmReplaceDocument(scene) {
    if (inViewOnly()) return true;
    commitPendingEdit();
    if (!hasUnsavedChanges()) return true;
    const cur = activeTab();
    const choice = await showDialog({
      title: '当前文件尚未保存',
      message: '「' + displayName(cur.name) + '」有未保存的更改。' + (scene || '继续') + '前是否先保存？',
      actions: [
        { label: '取消', value: 'cancel' },
        { label: '不保存', value: 'discard' },
        { label: '保存并继续', value: 'save', kind: 'primary' }
      ]
    });
    if (choice === 'cancel') return false;
    if (choice === 'discard') return true;
    const saved = await saveToCurrentFile();
    return !!saved;
  }

  /* ================= 自动备份（localStorage，按窗口隔离） ================= */
  function makeWindowId() {
    return 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function ensureWindowId() {
    if (windowId) return windowId;
    try { windowId = sessionStorage.getItem(WINDOW_ID_KEY) || ''; } catch (err) { windowId = ''; }
    if (!windowId) {
      windowId = makeWindowId();
      try { sessionStorage.setItem(WINDOW_ID_KEY, windowId); } catch (err) {}
    }
    return windowId;
  }
  function resetWindowIdentity() {
    windowId = makeWindowId();
    try { sessionStorage.setItem(WINDOW_ID_KEY, windowId); } catch (err) {}
    return windowId;
  }
  function workspaceStorageKey() { return WORKSPACE_PREFIX + ensureWindowId(); }

  function normalizeWorkspace(parsed) {
    if (!parsed || !Array.isArray(parsed.tabs)) return null;
    const tabs = [];
    parsed.tabs.forEach(function (item) {
      if (!item || !item.data || typeof item.data !== 'object') return;
      const doc = F.sanitizeDoc(item.data);
      if (!doc.nodes.length) return;
      const savedHash = typeof item.savedHash === 'string' && item.savedHash ? item.savedHash : '';
      const tab = makeTab({
        id: typeof item.id === 'string' && item.id ? item.id : undefined,
        name: item.name || DEFAULT_FILE_NAME,
        doc: doc,
        baseline: savedHash ? DIGEST_PREFIX + savedHash : null,
        lastSavedAt: typeof item.lastSavedAt === 'number' ? item.lastSavedAt : null
      });
      tabs.push(tab);
    });
    if (!tabs.length) return null;
    const ids = {};
    tabs.forEach(function (t) { ids[t.id] = true; });
    const activeId = parsed.activeId && ids[parsed.activeId] ? parsed.activeId : tabs[0].id;
    return { tabs: tabs, activeId: activeId };
  }

  function findLatestWorkspaceKey() {
    let bestKey = '', bestAt = -1;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || key.indexOf(WORKSPACE_PREFIX) !== 0) continue;
        try {
          const parsed = JSON.parse(localStorage.getItem(key) || 'null');
          const at = parsed && typeof parsed.savedAt === 'number' ? parsed.savedAt : 0;
          if (at >= bestAt) { bestAt = at; bestKey = key; }
        } catch (err) {}
      }
    } catch (err) {}
    return bestKey;
  }
  function pruneWorkspaces(keepKey) {
    try {
      const list = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || key.indexOf(WORKSPACE_PREFIX) !== 0 || key === keepKey) continue;
        let at = 0;
        try { at = (JSON.parse(localStorage.getItem(key) || 'null') || {}).savedAt || 0; } catch (err) {}
        list.push({ key: key, at: at });
      }
      list.sort(function (a, b) { return b.at - a.at; });
      list.slice(MAX_WORKSPACES - 1).forEach(function (item) {
        try { localStorage.removeItem(item.key); } catch (err) {}
      });
    } catch (err) {}
  }
  function readWorkspace() {
    try {
      const raw = localStorage.getItem(workspaceStorageKey());
      if (raw) {
        const ws = normalizeWorkspace(JSON.parse(raw));
        if (ws) return ws;
      }
    } catch (err) { console.warn('读取工作区失败', err); }
    try {
      const latestKey = findLatestWorkspaceKey();
      if (latestKey) {
        const ws = normalizeWorkspace(JSON.parse(localStorage.getItem(latestKey) || 'null'));
        if (ws) return ws;
      }
    } catch (err) {}
    return null;
  }

  function saveAutosaveNow() {
    if (inViewOnly() || !state.doc) return true;
    clearTimeout(autosaveTimer);
    autosaveTimer = 0;
    try {
      const payload = {
        version: 2,
        savedAt: Date.now(),
        activeId: workspace.activeId,
        tabs: workspace.tabs.map(function (tab) {
          return {
            id: tab.id,
            name: tab.name,
            dirty: isTabDirty(tab),
            lastSavedAt: tab.lastSavedAt || null,
            savedHash: tab.baseline ? tab.baseline.slice(DIGEST_PREFIX.length) : null,
            data: F.serializableDoc(tab.doc)
          };
        })
      };
      localStorage.setItem(workspaceStorageKey(), JSON.stringify(payload));
      pruneWorkspaces(workspaceStorageKey());
      return true;
    } catch (err) {
      console.warn('自动保存失败', err);
      return false;
    }
  }
  F.saveWorkspaceNow = saveAutosaveNow;

  F.scheduleAutosave = function () {
    if (inViewOnly()) return;
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(function () {
      autosaveTimer = 0;
      if (!saveAutosaveNow()) F.setStatus('浏览器自动备份不可用，请及时保存文件');
    }, 450);
  };

  /* ================= 本地文件句柄（IndexedDB，仅本机） ================= */
  function openHandleDB() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB 不可用')); return; }
      let req;
      try { req = indexedDB.open(HANDLE_DB_NAME, 1); } catch (err) { reject(err); return; }
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains(HANDLE_STORE)) db.createObjectStore(HANDLE_STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('打开 IndexedDB 失败')); };
    });
  }
  async function readHandleRecord(key) {
    try {
      const db = await openHandleDB();
      return await new Promise(function (resolve) {
        let result = null;
        try {
          const tx = db.transaction(HANDLE_STORE, 'readonly');
          const req = tx.objectStore(HANDLE_STORE).get(key);
          req.onsuccess = function () { result = req.result || null; };
          tx.oncomplete = function () { try { db.close(); } catch (e) {} resolve(result); };
          tx.onerror = tx.onabort = function () { try { db.close(); } catch (e) {} resolve(null); };
        } catch (err) { try { db.close(); } catch (e) {} resolve(null); }
      });
    } catch (err) { return null; }
  }
  async function writeHandleRecord(record, key) {
    try {
      const db = await openHandleDB();
      await new Promise(function (resolve) {
        try {
          const tx = db.transaction(HANDLE_STORE, 'readwrite');
          tx.objectStore(HANDLE_STORE).put(record, key);
          tx.oncomplete = tx.onerror = tx.onabort = function () { try { db.close(); } catch (e) {} resolve(); };
        } catch (err) { try { db.close(); } catch (e) {} resolve(); }
      });
    } catch (err) {}
  }
  async function deleteHandleRecord(key) {
    try {
      const db = await openHandleDB();
      await new Promise(function (resolve) {
        try {
          const tx = db.transaction(HANDLE_STORE, 'readwrite');
          tx.objectStore(HANDLE_STORE).delete(key);
          tx.oncomplete = tx.onerror = tx.onabort = function () { try { db.close(); } catch (e) {} resolve(); };
        } catch (err) { try { db.close(); } catch (e) {} resolve(); }
      });
    } catch (err) {}
  }
  function handleWindowKey() { return 'win:' + ensureWindowId(); }
  function persistHandleRecord() {
    if (inViewOnly()) return;
    const tabs = {};
    workspace.tabs.forEach(function (tab) {
      if (tab.fileHandle) {
        tabs[tab.id] = { handle: tab.fileHandle, dirHandle: tab.dirHandle || null, name: tab.name, updatedAt: Date.now() };
      }
    });
    const key = handleWindowKey();
    if (Object.keys(tabs).length) writeHandleRecord({ version: 1, tabs: tabs }, key);
    else deleteHandleRecord(key);
  }
  async function attachStoredHandles() {
    const record = await readHandleRecord(handleWindowKey());
    if (!record || !record.tabs) return;
    workspace.tabs.forEach(function (tab) {
      const rec = record.tabs[tab.id];
      if (!rec || !rec.handle || typeof rec.handle.queryPermission !== 'function') return;
      if (rec.name && rec.name !== tab.name) return;
      tab.fileHandle = rec.handle;
      tab.dirHandle = rec.dirHandle || null;
      tab.needsOverwriteConfirm = true;
    });
  }

  /* ================= 保存到本地文件 ================= */
  function canPickFiles() {
    return typeof window.showSaveFilePicker === 'function' && typeof window.showOpenFilePicker === 'function';
  }
  function serializeJSON(doc) {
    const out = F.serializableDoc(doc);
    out.savedAt = Date.now();
    return JSON.stringify(out, null, 2);
  }
  async function writeToHandle(handle, content) {
    const writable = await handle.createWritable();
    await writable.write(content);
    await writable.close();
  }
  function backupNameOf(name) {
    const m = /^(.*?)(\.[^./\\]+)?$/.exec(String(name || ''));
    const base = (m && m[1]) || String(name || '');
    const ext = (m && m[2]) || '';
    return (base || '流程图') + '-副本' + ext;
  }
  async function ensureWritePermission(handle) {
    if (!handle) return false;
    try {
      if (typeof handle.queryPermission !== 'function') return true;
      const st = await handle.queryPermission({ mode: 'readwrite' });
      if (st === 'granted') return true;
      if (typeof handle.requestPermission === 'function') {
        return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
      }
    } catch (err) { console.warn('检查文件写入权限失败', err); }
    return false;
  }
  async function dirContainsFile(dirHandle, fileHandle) {
    try {
      const target = await dirHandle.getFileHandle(fileHandle.name);
      if (typeof fileHandle.isSameEntry === 'function') return await fileHandle.isSameEntry(target);
      return true;
    } catch (err) { return false; }
  }
  function localFileLabel(tab) {
    const name = (tab.fileHandle && tab.fileHandle.name) || tab.name;
    const dirName = tab.dirHandle && tab.dirHandle.name;
    return dirName ? dirName + ' / ' + name : name;
  }
  async function authorizeBackupDir(tab) {
    const backupName = backupNameOf(tab.name);
    const choice = await showDialog({
      title: '保存并备份上一版',
      message: '将直接覆盖原文件「' + tab.name + '」，覆盖前会把上一版内容写入同目录的「' + backupName + '」（只保留这一个备份，每次保存自动更新）。\n\n浏览器需要你选择一次该文件所在的文件夹，用于授权写入这份副本。',
      actions: [
        { label: '取消保存', value: 'cancel' },
        { label: '仅保存，不备份', value: 'skip' },
        { label: '选择文件夹并保存', value: 'pick', kind: 'primary' }
      ]
    });
    if (choice === 'cancel') return 'cancel';
    if (choice === 'skip') { tab.skipBackup = true; return 'skip'; }
    if (typeof window.showDirectoryPicker !== 'function') {
      F.toast('当前浏览器不支持文件夹授权，本次仅保存、不生成副本', true);
      tab.skipBackup = true;
      return 'skip';
    }
    try {
      const dirHandle = await window.showDirectoryPicker({ id: 'flowchart-backup-dir', mode: 'readwrite' });
      if (await dirContainsFile(dirHandle, tab.fileHandle)) {
        tab.dirHandle = dirHandle;
        return dirHandle;
      }
      F.toast('所选文件夹与「' + tab.name + '」所在位置不一致，已取消保存', true);
      return 'cancel';
    } catch (err) {
      if (err && err.name === 'AbortError') return 'cancel';
      console.warn('文件夹授权失败', err);
      F.toast('文件夹授权失败：' + err.message, true);
      return 'cancel';
    }
  }
  async function backupPreviousVersion(tab, previousContent) {
    if (tab.skipBackup) return { name: null };
    let dirHandle = tab.dirHandle;
    if (dirHandle && !(await ensureWritePermission(dirHandle))) {
      dirHandle = null;
      tab.dirHandle = null;
    }
    if (!dirHandle) {
      const res = await authorizeBackupDir(tab);
      if (res === 'cancel') return { cancel: true, name: null };
      if (res === 'skip') return { name: null };
      dirHandle = res;
    }
    const backupName = backupNameOf(tab.name);
    try {
      const fh = await dirHandle.getFileHandle(backupName, { create: true });
      await writeToHandle(fh, previousContent);
      return { name: backupName };
    } catch (err) {
      console.warn('写入副本失败', err);
      tab.dirHandle = null;
      F.toast('副本写入失败：' + err.message, true);
      return { name: null };
    }
  }
  async function autoBackupPreviousVersion(tab, previousContent) {
    if (tab.skipBackup || !tab.dirHandle) return { name: null };
    let dirHandle = tab.dirHandle;
    if (!(await ensureWritePermission(dirHandle))) {
      tab.dirHandle = null;
      return { name: null };
    }
    const backupName = backupNameOf(tab.name);
    try {
      const fh = await dirHandle.getFileHandle(backupName, { create: true });
      await writeToHandle(fh, previousContent);
      return { name: backupName };
    } catch (err) {
      console.warn('自动保存写入副本失败', err);
      tab.dirHandle = null;
      return { name: null };
    }
  }
  function previousContentUnchanged(previousContent, tab) {
    try {
      const json = JSON.parse(previousContent);
      if (!json || !Array.isArray(json.nodes)) return false;
      const prev = F.sanitizeDoc(json);
      return F.docDigest(prev) === F.docDigest(tab.doc);
    } catch (err) { return false; }
  }

  function markSaved(message, opts) {
    const tab = activeTab();
    if (!tab) return;
    tab.lastSavedAt = Date.now();
    tab.baseline = F.docDigest(tab.doc);
    tab.dirty = false;
    updateLastSaved();
    F.updateToolbarState();
    renderTabs();
    saveAutosaveNow();
    F.setStatus(message);
    if (!(opts && opts.silent)) F.toast(message);
  }

  async function writeBackToHandle(options) {
    const auto = !!(options && options.auto);
    const tab = activeTab();
    if (!tab || !tab.fileHandle) return false;
    const handle = tab.fileHandle;
    const content = serializeJSON(tab.doc);
    if (!(await ensureWritePermission(handle))) {
      if (auto) {
        F.toast('自动保存失败：未获得该本地文件的写入权限，已关闭自动保存；请手动点「保存」重新确认', true);
        applyAutoSaveSetting(false);
      } else {
        F.toast('没有获得该本地文件的写入权限，本次未保存；可以选择「另存为」保存到新位置', true);
      }
      return false;
    }
    let previousContent = null;
    try {
      const file = await handle.getFile();
      previousContent = await file.text();
    } catch (err) { previousContent = null; }
    let backupName = null;
    if (previousContent !== null && !previousContentUnchanged(previousContent, tab)) {
      if (auto) {
        const b = await autoBackupPreviousVersion(tab, previousContent);
        backupName = b.name;
      } else {
        const b = await backupPreviousVersion(tab, previousContent);
        if (b.cancel) return false;
        backupName = b.name;
      }
    }
    try {
      await writeToHandle(handle, content);
    } catch (err) {
      console.warn('写入原文件失败', err);
      if (auto) {
        F.toast('自动保存失败：' + err.message + '，已关闭自动保存；请手动点「保存」重试', true);
        applyAutoSaveSetting(false);
      } else {
        F.toast('写入本地文件失败：' + err.message + '。可以选择「另存为」保存到新位置', true);
      }
      return false;
    }
    tab.needsOverwriteConfirm = false;
    persistHandleRecord();
    if (auto) markSaved('已自动保存到 ' + tab.name, { silent: true });
    else markSaved(backupName ? '已保存到 ' + tab.name + '，上一版已备份为 ' + backupName : '已保存到 ' + tab.name);
    return true;
  }

  F.saveNow = async function () {
    return saveToCurrentFile();
  };

  async function saveToCurrentFile() {
    if (inViewOnly()) return false;
    commitPendingEdit();
    const tab = activeTab();
    if (!tab) return false;
    if (!tab.fileHandle) return saveAs('json');
    if (tab.needsOverwriteConfirm) {
      const choice = await showDialog({
        title: '保存到本地文件',
        message: '「' + tab.name + '」已经关联本地文件。要直接覆盖原文件，还是另存为新文件？',
        detail: '保存位置：' + localFileLabel(tab),
        actions: [
          { label: '取消', value: 'cancel' },
          { label: '另存为', value: 'saveas' },
          { label: '覆盖本地文件', value: 'overwrite', kind: 'primary' }
        ]
      });
      if (choice === 'cancel') return false;
      if (choice === 'saveas') return saveAs('json');
    }
    return writeBackToHandle({});
  }

  function downloadFile(name, content, mime) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  async function saveBlobWithPicker(blob, suggestedName, pickerTypes) {
    if (canPickFiles()) {
      try {
        const handle = await window.showSaveFilePicker({ suggestedName: suggestedName, types: pickerTypes });
        await writeToHandle(handle, blob);
        return handle.name || suggestedName;
      } catch (err) {
        if (err && err.name === 'AbortError') return null;
        console.warn('系统文件选择器不可用，改为浏览器下载', err);
      }
    }
    downloadFile(suggestedName, blob);
    return suggestedName;
  }

  async function saveAs(kind) {
    if (inViewOnly()) return false;
    commitPendingEdit();
    const tab = activeTab();
    const suggestedName = baseName(tab.name) + '.json';
    const content = serializeJSON(tab.doc);
    if (canPickFiles()) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: suggestedName,
          types: [{ description: '流程图 JSON 文件', accept: { 'application/json': ['.json'] } }]
        });
        await writeToHandle(handle, content);
        tab.fileHandle = handle;
        tab.dirHandle = null;
        tab.skipBackup = false;
        tab.name = handle.name || suggestedName;
        tab.needsOverwriteConfirm = false;
        persistHandleRecord();
        markSaved('已保存到 ' + tab.name);
        return true;
      } catch (err) {
        if (err && err.name === 'AbortError') return false;
        console.warn('系统文件选择器不可用，改为浏览器下载', err);
      }
    }
    downloadFile(suggestedName, content, 'application/json;charset=utf-8');
    tab.fileHandle = null;
    tab.dirHandle = null;
    tab.skipBackup = false;
    tab.name = suggestedName;
    tab.needsOverwriteConfirm = false;
    persistHandleRecord();
    markSaved('已导出 JSON：' + suggestedName);
    return true;
  }

  /* ================= 定时自动保存 ================= */
  function readAutoSavePref() {
    try { return localStorage.getItem(AUTO_SAVE_PREF_KEY) === '1'; } catch (err) { return false; }
  }
  function writeAutoSavePref(enabled) {
    try { localStorage.setItem(AUTO_SAVE_PREF_KEY, enabled ? '1' : '0'); } catch (err) {}
  }
  function updateAutoSaveUi() {
    const btn = els('btn-autosave');
    if (!btn) return;
    const seconds = Math.round(AUTO_SAVE_INTERVAL_MS / 1000);
    btn.classList.toggle('is-on', autoSaveEnabled);
    btn.setAttribute('aria-pressed', autoSaveEnabled ? 'true' : 'false');
    btn.title = autoSaveEnabled
      ? '自动保存已开启：每 ' + seconds + ' 秒检查一次，有修改时自动保存到当前本地文件；点击关闭'
      : '自动保存：关闭（点击开启，每 ' + seconds + ' 秒检查一次，有修改时自动保存到当前本地文件）';
  }
  F.updateAutoSaveUi = updateAutoSaveUi;
  function stopAutoSaveTimer() {
    if (!autoSaveTimer) return;
    clearInterval(autoSaveTimer);
    autoSaveTimer = 0;
  }
  function startAutoSaveTimer() {
    stopAutoSaveTimer();
    if (!autoSaveEnabled || inViewOnly()) return;
    autoSaveTimer = setInterval(function () { autoSaveTick(); }, AUTO_SAVE_INTERVAL_MS);
  }
  function applyAutoSaveSetting(enabled, options) {
    if (inViewOnly()) return;
    autoSaveEnabled = !!enabled;
    if (!options || options.persist !== false) writeAutoSavePref(autoSaveEnabled);
    if (autoSaveEnabled) startAutoSaveTimer();
    else stopAutoSaveTimer();
    updateAutoSaveUi();
  }
  async function toggleAutoSave() {
    if (inViewOnly()) return;
    if (autoSaveEnabled) {
      applyAutoSaveSetting(false);
      F.setStatus('已关闭自动保存');
      F.toast('已关闭自动保存');
      return;
    }
    commitPendingEdit();
    const tab = activeTab();
    if (!tab.fileHandle || tab.needsOverwriteConfirm) {
      const saved = await saveToCurrentFile();
      if (!saved) {
        F.toast('需要先把当前文件保存到本地文件，才能开启自动保存', true);
        return;
      }
    }
    if (!activeTab().fileHandle) {
      F.toast('当前浏览器不支持直接写入本地文件，无法开启自动保存', true);
      return;
    }
    autoSaveWarnedTabId = '';
    applyAutoSaveSetting(true);
    const seconds = Math.round(AUTO_SAVE_INTERVAL_MS / 1000);
    F.setStatus('已开启自动保存（每 ' + seconds + ' 秒检查一次）');
    F.toast('已开启自动保存：有修改时会定时保存到当前本地文件');
    if (hasUnsavedChanges()) autoSaveTick();
  }
  async function autoSaveTick() {
    if (!autoSaveEnabled || inViewOnly()) return false;
    if (autoSaveBusy || exportBusy || isDialogOpen()) return false;
    if (F.isEditing && F.isEditing()) return false;
    if (state.drag) return false;
    try {
      const tab = activeTab();
      if (!tab) return false;
      F.refreshDirty();
      if (!isTabDirty(tab)) return false;
      if (!tab.fileHandle) {
        F.setStatus('自动保存已跳过：当前文件尚未保存到本地文件');
        if (tab.id !== autoSaveWarnedTabId) {
          autoSaveWarnedTabId = tab.id;
          F.toast('当前文件还没有保存到本地文件，自动保存已跳过；请先点「保存」选择保存位置');
        }
        return false;
      }
      autoSaveBusy = true;
      let ok = false;
      try { ok = await writeBackToHandle({ auto: true }); } finally { autoSaveBusy = false; }
      if (ok) autoSaveWarnedTabId = '';
      return ok;
    } catch (err) {
      autoSaveBusy = false;
      console.warn('自动保存失败', err);
      return false;
    }
  }

  /* ================= 打开文件 ================= */
  function parseDocument(text) {
    if (typeof text !== 'string' || !text.trim()) {
      F.toast('文件内容为空', true);
      return null;
    }
    let json;
    try { json = JSON.parse(text); } catch (err) {
      F.toast('JSON 解析失败：' + err.message, true);
      return null;
    }
    if (!json || typeof json !== 'object' || (!Array.isArray(json.nodes) && json.app !== 'flowchart')) {
      F.toast('不是有效的流程图 JSON 文件', true);
      return null;
    }
    const doc = F.sanitizeDoc(json);
    if (!doc.nodes.length) {
      F.toast('文件里没有可显示的节点', true);
      return null;
    }
    if (!json.view || typeof json.view !== 'object') doc._needFit = true;
    return doc;
  }

  async function readFilesToItems(files, handleList) {
    const list = Array.prototype.slice.call(files || []);
    const items = [];
    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      try {
        if (/\.(json)$/i.test(file.name)) {
          /* ok */
        } else if (!/\.json$/i.test(file.name)) {
          F.toast('仅支持打开 .json 流程图文件：' + file.name, true);
          continue;
        }
        const text = await file.text();
        const doc = parseDocument(text);
        if (doc) items.push({ full: doc, name: file.name, handle: (handleList && handleList[i]) || null });
      } catch (err) {
        F.toast('读取文件失败：' + err.message, true);
      }
    }
    return items;
  }

  function applyItemToCurrentTab(item) {
    const tab = activeTab();
    if (!tab) return;
    tab.doc = item.full;
    tab.name = item.name;
    tab.baseline = F.docDigest(item.full);
    tab.lastSavedAt = null;
    tab.fileHandle = item.handle || null;
    tab.dirHandle = null;
    tab.skipBackup = false;
    tab.needsOverwriteConfirm = false;
    tab.history = { undo: [], redo: [], mergeKey: null, mergeAt: 0 };
    state.doc = tab.doc;
    state.history = tab.history;
    state.selection = { nodes: [], edges: [] };
    state.drag = null;
    if (F.isEditing && F.isEditing()) F.endEditingCleanup();
    F.renderAll();
    renderTabs();
    updateLastSaved();
    F.updateAutoSaveUi();
    if (item.full._needFit) { delete item.full._needFit; F.fitView(); }
    F.setStatus('已打开 ' + item.name);
    persistHandleRecord();
  }

  function openItemInNewTab(item) {
    const tab = makeTab({ doc: item.full, name: item.name, fileHandle: item.handle || null });
    workspace.tabs.push(tab);
    activateTab(tab, { initial: true });
    if (item.full._needFit) { delete item.full._needFit; F.fitView(); }
    F.setStatus('已打开 ' + item.name);
    persistHandleRecord();
  }

  async function openParsedDocuments(items, scene, options) {
    const list = (items || []).filter(Boolean);
    if (!list.length) return false;
    const skipConfirm = !!(options && options.skipConfirm);
    if (!inViewOnly() && !skipConfirm) {
      const ok = await confirmReplaceDocument(scene || (list.length > 1 ? '打开 ' + list.length + ' 个文件' : '打开「' + list[0].name + '」'));
      if (!ok) return false;
    }
    if (inViewOnly()) {
      list.forEach(function (item) { openItemInNewTab(item); });
      return true;
    }
    let reuse = isReusableBlankTab();
    list.forEach(function (item) {
      if (reuse) {
        reuse = false;
        applyItemToCurrentTab(item);
      } else {
        openItemInNewTab(item);
      }
    });
    renderTabs();
    saveAutosaveNow();
    if (list.length > 1) {
      F.setStatus('已打开 ' + list.length + ' 个文件');
      F.toast('已打开 ' + list.length + ' 个文件');
    } else {
      F.toast('已打开 ' + list[0].name);
    }
    return true;
  }

  async function openFile() {
    if (inViewOnly()) return false;
    if (typeof window.showOpenFilePicker === 'function') {
      try {
        const handles = await window.showOpenFilePicker({
          multiple: true,
          types: [{ description: '流程图 JSON 文件', accept: { 'application/json': ['.json'] } }]
        });
        const list = Array.prototype.slice.call(handles || []);
        if (!list.length) return false;
        const files = [], handleList = [];
        for (let i = 0; i < list.length; i++) {
          try {
            files.push(await list[i].getFile());
            handleList.push(list[i]);
          } catch (err) { console.warn('读取所选文件失败', err); }
        }
        const items = await readFilesToItems(files, handleList);
        if (!items.length) return false;
        const scene = items.length > 1 ? '打开 ' + items.length + ' 个文件' : '打开「' + items[0].name + '」';
        return openParsedDocuments(items, scene);
      } catch (err) {
        if (err && err.name === 'AbortError') return false;
        console.warn('系统文件选择器不可用，改为 input 选择文件', err);
      }
    }
    const input = els('file-input');
    input.value = '';
    input.click();
    return false;
  }
  F.openFileDialog = function () { return openFile(); };

  F.openFilesFromDrop = async function (files) {
    const items = await readFilesToItems(files, null);
    if (!items.length) return;
    const scene = items.length > 1 ? '打开 ' + items.length + ' 个文件' : '打开「' + items[0].name + '」';
    await openParsedDocuments(items, scene);
  };

  /* ================= 新建 ================= */
  function resetCurrentTabToBlank() {
    commitPendingEdit();
    const tab = activeTab();
    if (!tab) return;
    const doc = F.createBlankDoc();
    tab.doc = doc;
    tab.name = DEFAULT_FILE_NAME;
    tab.baseline = F.docDigest(doc);
    tab.lastSavedAt = null;
    tab.fileHandle = null;
    tab.dirHandle = null;
    tab.skipBackup = false;
    tab.needsOverwriteConfirm = false;
    tab.history = { undo: [], redo: [], mergeKey: null, mergeAt: 0 };
    state.doc = doc;
    state.history = tab.history;
    state.selection = { nodes: [], edges: [] };
    state.drag = null;
    if (F.isEditing && F.isEditing()) F.endEditingCleanup();
    F.renderAll();
    F.fitView();
    renderTabs();
    updateLastSaved();
    F.updateAutoSaveUi();
    persistHandleRecord();
    saveAutosaveNow();
    F.setStatus('已新建空白流程图');
  }

  function openBlankTabInCurrentWindow() {
    commitPendingEdit();
    if (isReusableBlankTab()) {
      resetCurrentTabToBlank();
      return;
    }
    const tab = makeTab({ doc: F.createBlankDoc(), name: DEFAULT_FILE_NAME });
    workspace.tabs.push(tab);
    activateTab(tab, { initial: true });
    resetCurrentTabToBlank();
  }

  function openBlankInNewTab() {
    const base = window.location.href.split('#')[0].split('?')[0];
    let win = null;
    try { win = window.open(base + '?new=1', '_blank'); } catch (err) { win = null; }
    if (win) {
      try { win.opener = null; } catch (err) {}
      F.setStatus('已在新标签页打开新流程图');
      F.toast('已在新标签页打开新流程图');
    } else {
      F.toast('浏览器拦截了新标签页，请允许本站打开弹出式窗口后重试', true);
    }
  }

  async function newDocument() {
    if (inViewOnly()) return;
    const ok = await confirmReplaceDocument('新建空白流程图');
    if (!ok) return;
    const where = await showDialog({
      title: '新建流程图',
      message: '新流程图要在哪里打开？',
      actions: [
        { label: '取消', value: 'cancel' },
        { label: '新标签页打开', value: 'newtab' },
        { label: '本窗口打开', value: 'tab', kind: 'primary' }
      ]
    });
    if (where === 'cancel') return;
    if (where === 'newtab') { openBlankInNewTab(); return; }
    openBlankTabInCurrentWindow();
  }

  /* ================= 导出（PNG / PDF / SVG / JSON） ================= */
  function buildExportSvg() {
    return F.buildExportSvg();
  }

  function computeExportScale(W, H) {
    let scale = 2;
    const maxPixels = 36000000;
    if (W * H * scale * scale > maxPixels) scale = Math.max(0.6, Math.sqrt(maxPixels / (W * H)));
    const maxDim = 16000;
    if (Math.max(W, H) * scale > maxDim) scale = Math.max(0.4, maxDim / Math.max(W, H));
    return scale;
  }

  function svgToCanvas(svg, W, H, scale) {
    return new Promise(function (resolve, reject) {
      let url;
      try {
        const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
        url = URL.createObjectURL(blob);
      } catch (err) { reject(err); return; }
      const img = new Image();
      img.onload = function () {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(W * scale));
          canvas.height = Math.max(1, Math.round(H * scale));
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          URL.revokeObjectURL(url);
          resolve(canvas);
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('SVG 渲染失败'));
      };
      img.src = url;
    });
  }

  function canvasToBlob(canvas, type, quality) {
    return new Promise(function (resolve, reject) {
      try {
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob);
          else reject(new Error('图片生成失败'));
        }, type, quality);
      } catch (err) { reject(err); }
    });
  }

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function buildPdf(jpegBytes, imgW, imgH, pageW, pageH) {
    const parts = [];
    let offset = 0;
    const offsets = [0, 0, 0, 0, 0, 0];
    function push(data) {
      const bytes = typeof data === 'string' ? (function () {
        const out = new Uint8Array(data.length);
        for (let i = 0; i < data.length; i++) out[i] = data.charCodeAt(i) & 0xff;
        return out;
      })() : data;
      parts.push(bytes);
      offset += bytes.length;
    }
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    offsets[1] = offset;
    push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    offsets[2] = offset;
    push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
    offsets[3] = offset;
    push('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageW.toFixed(2) + ' ' + pageH.toFixed(2) + '] /Resources << /XObject << /Im0 4 0 R >> /ProcSet [/PDF /ImageC] >> /Contents 5 0 R >>\nendobj\n');
    offsets[4] = offset;
    push('4 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + imgW + ' /Height ' + imgH + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpegBytes.length + ' >>\nstream\n');
    push(jpegBytes);
    push('\nendstream\nendobj\n');
    const content = 'q ' + pageW.toFixed(2) + ' 0 0 ' + pageH.toFixed(2) + ' 0 0 cm /Im0 Do Q\n';
    offsets[5] = offset;
    push('5 0 obj\n<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream\nendobj\n');
    const xrefOffset = offset;
    let xref = 'xref\n0 6\n0000000000 65535 f \n';
    for (let i = 1; i <= 5; i++) xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    push(xref);
    push('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
  }

  async function exportPNG() {
    commitPendingEdit();
    F.renderAll();
    const tab = activeTab();
    const { svg, W, H } = buildExportSvg();
    const scale = computeExportScale(W, H);
    const canvas = await svgToCanvas(svg, W, H, scale);
    const blob = await canvasToBlob(canvas, 'image/png');
    const savedName = await saveBlobWithPicker(blob, baseName(tab.name) + '.png', [{ description: 'PNG 图片', accept: { 'image/png': ['.png'] } }]);
    if (savedName) {
      F.setStatus('已导出图片：' + savedName);
      F.toast('已导出图片：' + savedName);
    }
  }

  async function exportPDF() {
    commitPendingEdit();
    F.renderAll();
    const tab = activeTab();
    const { svg, W, H } = buildExportSvg();
    const scale = computeExportScale(W, H);
    const canvas = await svgToCanvas(svg, W, H, scale);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    const jpegBytes = base64ToBytes(dataUrl.split(',')[1] || '');
    const pageW = Math.max(20, W * 0.75), pageH = Math.max(20, H * 0.75);
    const blob = buildPdf(jpegBytes, canvas.width, canvas.height, pageW, pageH);
    const savedName = await saveBlobWithPicker(blob, baseName(tab.name) + '.pdf', [{ description: 'PDF 文档', accept: { 'application/pdf': ['.pdf'] } }]);
    if (savedName) {
      F.setStatus('已导出 PDF：' + savedName);
      F.toast('已导出 PDF：' + savedName);
    }
  }

  async function exportSVG() {
    commitPendingEdit();
    F.renderAll();
    const tab = activeTab();
    const { svg } = buildExportSvg();
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const savedName = await saveBlobWithPicker(blob, baseName(tab.name) + '.svg', [{ description: 'SVG 矢量图', accept: { 'image/svg+xml': ['.svg'] } }]);
    if (savedName) {
      F.setStatus('已导出 SVG：' + savedName);
      F.toast('已导出 SVG：' + savedName);
    }
  }

  async function exportJSON() {
    commitPendingEdit();
    const tab = activeTab();
    const blob = new Blob([serializeJSON(tab.doc)], { type: 'application/json;charset=utf-8' });
    const savedName = await saveBlobWithPicker(blob, baseName(tab.name) + '.json', [{ description: '流程图 JSON 文件', accept: { 'application/json': ['.json'] } }]);
    if (savedName) {
      F.setStatus('已导出 JSON：' + savedName);
      F.toast('已导出 JSON：' + savedName);
    }
  }

  F.exportDocument = async function (kind) {
    if (exportBusy || inViewOnly()) return;
    const run = kind === 'png' ? exportPNG : kind === 'pdf' ? exportPDF : kind === 'svg' ? exportSVG : kind === 'json' ? exportJSON : null;
    if (!run) return;
    exportBusy = true;
    try {
      await run();
    } catch (err) {
      console.error('导出失败', err);
      const label = kind === 'png' ? '图片' : kind === 'pdf' ? 'PDF' : kind === 'svg' ? 'SVG' : 'JSON';
      F.toast('导出' + label + '失败：' + (err && err.message ? err.message : '未知错误'), true);
    } finally {
      exportBusy = false;
    }
  };

  /* ================= 帮助弹窗 ================= */
  function helpRow(k, d) { return '<div class="help-row"><span>' + k + '</span><span>' + d + '</span></div>'; }
  function kbd(k) { return '<span class="kbd">' + k + '</span>'; }

  const HELP_HTML = '<div class="help-card">' +
    '<div class="help-head"><h3>快捷键与使用帮助</h3><button type="button" class="mbtn mbtn-ghost" data-help-close>关闭</button></div>' +
    '<p class="help-sub">流程图完全在你的浏览器里运行：内容只保存在本机浏览器与本地文件，不上传服务器。双击节点编辑文字；从节点边上的圆点拖出连线；选中节点后按 Tab / Enter 快速续接下一步。</p>' +
    '<div class="help-cols">' +
    '<div><div class="help-h">键盘</div>' +
    helpRow('编辑节点文字', kbd('空格') + ' / ' + kbd('F2') + ' / 双击') +
    helpRow('右侧新建并连线', kbd('Tab') + '（反向 ' + kbd('Shift+Tab') + '）') +
    helpRow('下方新建并连线', kbd('Enter') + '（上方 ' + kbd('Shift+Enter') + '）') +
    helpRow('提交文字 / 换行', kbd('Enter') + ' 提交 / ' + kbd('Shift+Enter') + ' 换行') +
    helpRow('取消 / 退出编辑', kbd('Esc')) +
    helpRow('删除选中项', kbd('Delete') + ' / ' + kbd('Backspace')) +
    helpRow('撤销 / 重做', kbd('Ctrl+Z') + ' / ' + kbd('Ctrl+Y')) +
    helpRow('复制为纯文本', kbd('Ctrl+C') + ' / ' + kbd('Ctrl+X')) +
    helpRow('粘贴节点 / 文本', kbd('Ctrl+V')) +
    helpRow('快速复制副本', kbd('Ctrl+D')) +
    helpRow('全选', kbd('Ctrl+A')) +
    helpRow('微移 1 px / 10 px', '方向键 / ' + kbd('Shift+方向键')) +
    helpRow('保存 / 打开', kbd('Ctrl+S') + ' / ' + kbd('Ctrl+O')) +
    helpRow('加粗 / 斜体 / 下划线', kbd('Ctrl+B') + ' ' + kbd('Ctrl+I') + ' ' + kbd('Ctrl+U') + '（编辑时）') +
    helpRow('删除线 / 高亮', kbd('Ctrl+Shift+X') + ' / ' + kbd('Ctrl+Shift+H') + '（编辑时）') +
    helpRow('缩放 100% / 适应画布', kbd('Ctrl+0') + ' / ' + kbd('Ctrl+1')) +
    helpRow('打开本帮助', kbd('F1') + ' / ' + kbd('?')) +
    '</div>' +
    '<div><div class="help-h">鼠标与触控</div>' +
    helpRow('平移画布', '拖空白处 / 中键拖动 / 滚轮') +
    helpRow('缩放画布', kbd('Ctrl') + ' + 滚轮 / 状态栏 − +') +
    helpRow('框选', kbd('Shift') + ' + 拖空白处') +
    helpRow('加选 / 减选', kbd('Shift') + ' + 点击节点或连线') +
    helpRow('创建连线', '选中节点后从边上的圆点拖到另一个节点') +
    helpRow('拖到空白建节点', '从圆点拖出后松开在空白处，新建节点并连线') +
    helpRow('编辑连线标签', '双击连线或标签；留空保存即移除') +
    helpRow('新建节点', '双击空白处；或从左侧形状面板点击 / 拖入') +
    helpRow('调整大小', '选中后拖动 4 个角控制点；拖连线端点可重连') +
    helpRow('移动容器', '拖动泳道 / 分组标题条；内部节点随之移动') +
    helpRow('忽略吸附', '拖动时按住 ' + kbd('Alt')) +
    '<div class="help-h">文件与备份</div>' +
    helpRow('保存', kbd('Ctrl+S') + ' 覆盖当前本地文件，并在同目录保留一份「-副本.json」') +
    helpRow('自动备份', '修改自动写入浏览器本地，刷新或重开可恢复全部标签页') +
    helpRow('自动保存', '工具栏时钟按钮开启，每 30 秒把有修改的当前文件写回本地') +
    helpRow('导出', 'PNG / PDF / SVG / JSON，导出时自动隐藏选中框与网格') +
    '</div></div>' +
    '<p class="help-foot">提示：打开本地文件与直接覆盖保存需要 Chrome / Edge 桌面版（File System Access API）；其他浏览器会改为下载保存。移动端为只读查看模式。<br>流程图 · zruer.com 工具集 · <a href="https://zruer.com/flow-guide.html" target="_blank" rel="noopener">查看流程图教程</a> · <a href="https://zruer.com" target="_blank" rel="noopener">返回 zruer.com</a></p>' +
    '</div>';

  F.openHelp = function () {
    const modal = els('modal');
    modal.innerHTML = HELP_HTML;
    modalMode = 'help';
    modal.hidden = false;
    Array.prototype.forEach.call(modal.querySelectorAll('[data-help-close]'), function (b) {
      b.addEventListener('click', function () { F.closeModal(); });
    });
    modal.addEventListener('pointerdown', function onBackdrop(ev) {
      if (ev.target === modal) {
        modal.removeEventListener('pointerdown', onBackdrop);
        F.closeModal();
      }
    });
    document.addEventListener('keydown', function onHelpKey(ev) {
      if (modal.hidden || modalMode !== 'help') {
        document.removeEventListener('keydown', onHelpKey, true);
        return;
      }
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        document.removeEventListener('keydown', onHelpKey, true);
        F.closeModal();
      }
    }, true);
    setTimeout(function () {
      const b = modal.querySelector('[data-help-close]');
      if (b) { try { b.focus(); } catch (err) {} }
    }, 0);
  };

  /* ================= 工具栏 / 菜单 / 事件绑定 ================= */
  function closeSaveAsMenu() {
    const m = els('saveas-menu'), b = els('btn-saveas');
    if (m) m.hidden = true;
    if (b) b.setAttribute('aria-expanded', 'false');
  }
  function closeExportMenu() {
    const m = els('export-menu'), b = els('btn-export');
    if (m) m.hidden = true;
    if (b) b.setAttribute('aria-expanded', 'false');
  }
  function focusCanvas() {
    if (F.canvasWrap) { try { F.canvasWrap().focus({ preventScroll: true }); } catch (err) {} }
  }

  function bindIoUi() {
    if (ioBound) return;
    ioBound = true;
    const on = function (id, ev, fn) {
      const el = els(id);
      if (el) el.addEventListener(ev, fn);
    };
    on('btn-new', 'click', function () { focusCanvas(); newDocument(); });
    on('btn-open', 'click', function () { focusCanvas(); openFile(); });
    on('btn-save', 'click', function () { focusCanvas(); saveToCurrentFile(); });
    on('btn-autosave', 'click', function () { focusCanvas(); toggleAutoSave(); });
    on('btn-undo', 'click', function () { focusCanvas(); F.undo(); });
    on('btn-redo', 'click', function () { focusCanvas(); F.redo(); });
    on('btn-fit', 'click', function () { focusCanvas(); F.fitView(); });

    on('btn-saveas', 'click', function (e) {
      e.stopPropagation();
      closeExportMenu();
      const menu = els('saveas-menu');
      const open = menu.hidden;
      menu.hidden = !open;
      els('btn-saveas').setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    on('btn-export', 'click', function (e) {
      e.stopPropagation();
      closeSaveAsMenu();
      const menu = els('export-menu');
      const open = menu.hidden;
      menu.hidden = !open;
      els('btn-export').setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    on('saveas-menu', 'click', function (e) {
      const item = e.target.closest('.menu-item');
      if (!item) return;
      closeSaveAsMenu();
      focusCanvas();
      saveAs(item.dataset.kind || 'json');
    });
    on('export-menu', 'click', function (e) {
      const item = e.target.closest('.menu-item');
      if (!item) return;
      closeExportMenu();
      focusCanvas();
      F.exportDocument(item.dataset.kind);
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest || !e.target.closest('#saveas-wrap')) closeSaveAsMenu();
      if (!e.target.closest || !e.target.closest('#export-wrap')) closeExportMenu();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeSaveAsMenu(); closeExportMenu(); }
    }, true);

    const bar = els('doc-tabs');
    if (bar) {
      bar.addEventListener('click', function (e) {
        const closeBtn = e.target.closest('.doc-close');
        if (closeBtn) {
          e.stopPropagation();
          closeTab(closeBtn.getAttribute('data-close'));
          return;
        }
        if (e.target.closest('.doc-add')) { newDocument(); return; }
        const tabEl = e.target.closest('.doc-tab');
        if (tabEl) requestSwitchTab(tabEl.getAttribute('data-id'));
      });
      bar.addEventListener('auxclick', function (e) {
        if (e.button !== 1) return;
        const tabEl = e.target.closest('.doc-tab');
        if (tabEl) { e.preventDefault(); closeTab(tabEl.getAttribute('data-id')); }
      });
      bar.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const tabEl = e.target.closest('.doc-tab');
        if (tabEl) { e.preventDefault(); requestSwitchTab(tabEl.getAttribute('data-id')); }
      });
    }

    on('file-input', 'change', async function (e) {
      const input = e.target;
      const files = Array.prototype.slice.call(input.files || []);
      input.value = '';
      if (!files.length) return;
      const items = await readFilesToItems(files, null);
      if (!items.length) return;
      const scene = items.length > 1 ? '打开 ' + items.length + ' 个文件' : '打开「' + items[0].name + '」';
      await openParsedDocuments(items, scene);
    });

    window.addEventListener('pagehide', function () {
      if (inViewOnly()) return;
      try {
        F.refreshDirty();
        saveAutosaveNow();
      } catch (err) {}
    });
    window.addEventListener('beforeunload', function (event) {
      if (inViewOnly() || allowUnload) return;
      let dirty = false;
      try { dirty = anyUnsavedTabs() || hasUnsavedChanges(); } catch (err) { dirty = true; }
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = '';
    });
    window.addEventListener('storage', function (event) {
      if (inViewOnly() || event.key !== AUTO_SAVE_PREF_KEY) return;
      const enabled = event.newValue === '1';
      if (enabled === autoSaveEnabled) return;
      applyAutoSaveSetting(enabled, { persist: false });
      F.setStatus(enabled ? '自动保存已开启' : '自动保存已关闭');
    });
    /* 阻止把文件拖到页面其它区域时浏览器直接打开文件 */
    window.addEventListener('dragover', function (e) {
      const dt = e.dataTransfer;
      if (dt && dt.types && Array.prototype.indexOf.call(dt.types, 'Files') >= 0) e.preventDefault();
    });
    window.addEventListener('drop', function (e) {
      const dt = e.dataTransfer;
      if (dt && dt.files && dt.files.length) e.preventDefault();
    });
  }

  /* ================= 初始化 ================= */
  F.initApp = function () {
    F.initEditor();
    const params = new URLSearchParams(window.location.search);
    const freshWindow = params.has('new');
    if (freshWindow) {
      params.delete('new');
      const qs = params.toString();
      try {
        window.history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : '') + window.location.hash);
      } catch (err) {}
      resetWindowIdentity();
    }
    ensureWindowId();
    const restored = freshWindow ? null : readWorkspace();
    let isRestored = !!restored;
    if (restored) {
      workspace = restored;
    } else if (freshWindow) {
      const tab = makeTab({ doc: F.createBlankDoc(), name: DEFAULT_FILE_NAME });
      workspace = { tabs: [tab], activeId: tab.id };
    } else {
      const doc = F.sampleDoc();
      const tab = makeTab({ doc: doc, name: F.SAMPLE_NAME + '.json' });
      workspace = { tabs: [tab], activeId: tab.id };
    }
    state.tabs = workspace.tabs;
    const active = tabById(workspace.activeId) || workspace.tabs[0];
    workspace.activeId = active.id;
    if (!active.history) active.history = { undo: [], redo: [], mergeKey: null, mergeAt: 0 };
    state.doc = active.doc;
    state.history = active.history;
    state.activeTabId = active.id;
    state.selection = { nodes: [], edges: [] };
    state.drag = null;
    bindIoUi();
    F.renderAll();
    renderTabs();
    updateLastSaved();
    updateAutoSaveUi();
    F.updateToolbarState();
    if (isRestored && !inViewOnly()) F.refreshDirty();
    if (!isRestored) F.fitView();
    if (isRestored) {
      if (!inViewOnly()) attachStoredHandles();
      if (inViewOnly()) {
        F.setStatus(active.dirty ? '仅查看模式 · 已载入上次未保存的内容' : '仅查看模式 · 已载入上次流程图');
      } else {
        F.setStatus(active.dirty ? '已恢复上次未保存的内容' : '已恢复上次编辑的内容');
      }
    } else {
      F.setStatus(inViewOnly() ? '仅查看模式 · 编辑请用电脑打开' : freshWindow ? '已在新标签页打开新流程图' : '就绪');
    }
    applyAutoSaveSetting(readAutoSavePref(), { persist: false });
    if (!inViewOnly()) saveAutosaveNow();
  };
})();
