/* 流程图 · 启动 */
(function () {
  'use strict';
  function boot() {
    try {
      const F = window.Flow;
      if (!F || !F.initApp) throw new Error('脚本未加载完成');
      F.initApp();
    } catch (err) {
      console.error('初始化失败', err);
      const el = document.getElementById('status-text');
      if (el) el.textContent = '初始化失败，请刷新页面重试';
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
