// ==UserScript==
// @name         98堂/Discuz GIF 省流助手
// @namespace    pornboss-tools
// @version      1.1.0
// @description  阻止帖子 GIF 自动加载（省梯子流量），需要时再单张加载或批量导出链接
// @author       you
// @match        *://*/*
// @grant        GM_addStyle
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';

  // 只在 Discuz 帖子页生效（可按你的常用域名改 @match）
  const isPostPage = () =>
    /[?&]mod=viewthread/.test(location.search) ||
    document.querySelector('ignore_js_op, img.zoom, img[id^="aimg_"]');

  if (!isPostPage()) return;

  const BLOCKED = new WeakSet();
  const PLACEHOLDER =
    'data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="120">' +
        '<rect width="100%" height="100%" fill="#1a1a2e"/>' +
        '<text x="50%" y="50%" fill="#888" font-size="14" text-anchor="middle" dy=".3em">' +
        'GIF 已拦截（点击加载）' +
        '</text></svg>'
    );

  function realUrl(img) {
    return (
      img.getAttribute('file') ||
      img.dataset.pbSaved ||
      img.getAttribute('zoomfile') ||
      img.getAttribute('data-src') ||
      img.getAttribute('src') ||
      ''
    );
  }

  function isGifUrl(url) {
    return url && /\.gif(\?|$)/i.test(url);
  }

  function blockImg(img) {
    if (BLOCKED.has(img)) return;
    const url = realUrl(img);
    if (!isGifUrl(url)) return;

    img.dataset.pbSaved = url;
    BLOCKED.add(img);
    img.removeAttribute('file');
    img.removeAttribute('zoomfile');
    img.src = PLACEHOLDER;
    img.style.cursor = 'pointer';
    img.title = '点击加载 GIF（省流量模式）';
    img.classList.add('pb-gif-blocked');

    img.addEventListener(
      'click',
      (e) => {
        if (!img.dataset.pbSaved) return;
        e.preventDefault();
        e.stopPropagation();
        const u = img.dataset.pbSaved;
        img.src = u;
        img.setAttribute('file', u);
        img.classList.remove('pb-gif-blocked');
        img.title = '';
        delete img.dataset.pbSaved;
        BLOCKED.delete(img);
      },
      true
    );
  }

  function scan(root = document) {
    root.querySelectorAll('ignore_js_op img, img.zoom, img[id^="aimg_"]').forEach(blockImg);
  }

  // 尽早拦截
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      m.addedNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        if (node.matches?.('img')) blockImg(node);
        else scan(node);
      });
    }
  });

  function collectGifUrls() {
    const urls = [];
    const seenAid = new Set();
    const seenUrl = new Set();

    for (const img of document.querySelectorAll('img[id^="aimg_"], ignore_js_op img')) {
      const url = realUrl(img);
      if (!isGifUrl(url)) continue;

      const aid = img.getAttribute('aid');
      const urlKey = url.split('?')[0];

      if (aid) {
        if (seenAid.has(aid)) continue;
        seenAid.add(aid);
      } else if (seenUrl.has(urlKey)) {
        continue;
      }
      seenUrl.add(urlKey);
      urls.push(url);
    }
    return urls;
  }

  function addToolbar() {
    if (document.getElementById('pb-gif-toolbar')) return;

    GM_addStyle(`
      #pb-gif-toolbar {
        position: fixed; top: 80px; right: 16px; z-index: 999999;
        display: flex; flex-direction: column; gap: 6px;
        font: 12px/1.4 system-ui, sans-serif;
      }
      #pb-gif-toolbar button {
        padding: 8px 12px; border: none; border-radius: 6px;
        background: #2563eb; color: #fff; cursor: pointer;
        box-shadow: 0 2px 8px rgba(0,0,0,.3);
      }
      #pb-gif-toolbar button:hover { background: #1d4ed8; }
      #pb-gif-toolbar button.secondary { background: #374151; }
      #pb-gif-toolbar .pb-count { color: #9ca3af; text-align: center; font-size: 11px; }
      img.pb-gif-blocked { outline: 2px dashed #6366f1; }
    `);

    const bar = document.createElement('div');
    bar.id = 'pb-gif-toolbar';
    bar.innerHTML = `
      <button id="pb-load-all">加载本页全部 GIF</button>
      <button id="pb-export-txt" class="secondary">导出链接 (gifs.txt)</button>
      <button id="pb-copy-urls" class="secondary">复制全部链接</button>
      <div class="pb-count" id="pb-gif-count"></div>
    `;
    document.body.appendChild(bar);

    const updateCount = () => {
      const n = collectGifUrls().length;
      document.getElementById('pb-gif-count').textContent = `本页 ${n} 个 GIF`;
    };

    document.getElementById('pb-load-all').onclick = () => {
      document.querySelectorAll('img.pb-gif-blocked').forEach((img) => img.click());
      updateCount();
    };

    async function scrollToLoad() {
      for (let i = 0; i < 5; i++) {
        window.scrollTo(0, document.body.scrollHeight);
        await new Promise((r) => setTimeout(r, 800));
      }
    }

    document.getElementById('pb-export-txt').onclick = async () => {
      const btn = document.getElementById('pb-export-txt');
      btn.disabled = true;
      await scrollToLoad();
      btn.disabled = false;
      const urls = collectGifUrls();
      if (!urls.length) return alert('没有找到 GIF 链接');
      const blob = new Blob([urls.join('\n')], { type: 'text/plain' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'gifs.txt';
      a.click();
      alert(`已导出 ${urls.length} 条链接到 gifs.txt`);
    };

    document.getElementById('pb-copy-urls').onclick = async () => {
      const btn = document.getElementById('pb-copy-urls');
      btn.disabled = true;
      await scrollToLoad();
      btn.disabled = false;
      const urls = collectGifUrls();
      if (!urls.length) return alert('没有找到 GIF 链接');
      await navigator.clipboard.writeText(urls.join('\n'));
      alert(`已复制 ${urls.length} 条链接`);
    };

    updateCount();
    setInterval(updateCount, 3000);
  }

  function boot() {
    scan();
    observer.observe(document.documentElement, { childList: true, subtree: true });
    addToolbar();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
