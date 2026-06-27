// ==UserScript==
// @name         Discuz 帖子 GIF 链接导出
// @namespace    pornboss-tools
// @version      1.1.0
// @description  一键导出本页 GIF 链接到 gifs.txt（自动滚到底触发懒加载）
// @author       you
// @match        *://*/*
// @grant        GM_addStyle
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const isPostPage = () =>
    /[?&]mod=viewthread/.test(location.search) ||
    document.querySelector('ignore_js_op img, img.zoom, img[id^="aimg_"]');

  if (!isPostPage()) return;

  // Discuz 每张图有 file / zoomfile / src 三个相同链接，只取 file（没有则回退）
  const pickUrl = (img) =>
    img.getAttribute('file') ||
    img.dataset?.pbSaved ||
    img.getAttribute('zoomfile') ||
    img.getAttribute('src') ||
    '';

  const isGifUrl = (url) =>
    url &&
    /\.gif(\?|$)/i.test(url) &&
    !/none\.gif|loading\.gif|pixel\.gif/i.test(url);

  async function scrollToLoad() {
    for (let i = 0; i < 5; i++) {
      window.scrollTo(0, document.body.scrollHeight);
      await new Promise((r) => setTimeout(r, 800));
    }
  }

  function collectGifUrls() {
    const urls = [];
    const seenAid = new Set();
    const seenUrl = new Set();

    for (const img of document.querySelectorAll('img[id^="aimg_"], ignore_js_op img')) {
      const url = pickUrl(img);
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

  function exportTxt(urls) {
    const blob = new Blob([urls.join('\n')], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'gifs.txt';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function runExport() {
    const btn = document.getElementById('pb-gif-export-btn');
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = '扫描中…';

    try {
      await scrollToLoad();
      const urls = collectGifUrls();
      if (!urls.length) {
        alert('没找到 GIF，确认图片已加载');
        return;
      }
      exportTxt(urls);
      alert(`已导出 ${urls.length} 条链接到 gifs.txt`);
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
      document.getElementById('pb-gif-export-count').textContent = `${collectGifUrls().length} 个 GIF`;
    }
  }

  async function runCopy() {
    const btn = document.getElementById('pb-gif-copy-btn');
    btn.disabled = true;
    await scrollToLoad();
    const urls = collectGifUrls();
    btn.disabled = false;
    if (!urls.length) return alert('没找到 GIF');
    await navigator.clipboard.writeText(urls.join('\n'));
    alert(`已复制 ${urls.length} 条链接`);
    document.getElementById('pb-gif-export-count').textContent = `${urls.length} 个 GIF`;
  }

  GM_addStyle(`
    #pb-gif-export-bar {
      position: fixed; top: 80px; right: 16px; z-index: 999999;
      display: flex; flex-direction: column; gap: 6px;
      font: 12px/1.4 system-ui, sans-serif;
    }
    #pb-gif-export-bar button {
      padding: 8px 12px; border: none; border-radius: 6px;
      background: #2563eb; color: #fff; cursor: pointer;
      box-shadow: 0 2px 8px rgba(0,0,0,.3);
    }
    #pb-gif-export-bar button:hover:not(:disabled) { background: #1d4ed8; }
    #pb-gif-export-bar button:disabled { opacity: 0.6; cursor: wait; }
    #pb-gif-export-bar button.secondary { background: #374151; }
    #pb-gif-export-count { color: #9ca3af; text-align: center; font-size: 11px; }
  `);

  const bar = document.createElement('div');
  bar.id = 'pb-gif-export-bar';
  bar.innerHTML = `
    <button id="pb-gif-export-btn">导出 GIF 链接 (gifs.txt)</button>
    <button id="pb-gif-copy-btn" class="secondary">复制全部链接</button>
    <div id="pb-gif-export-count"></div>
  `;
  document.body.appendChild(bar);

  document.getElementById('pb-gif-export-btn').onclick = runExport;
  document.getElementById('pb-gif-copy-btn').onclick = runCopy;
  document.getElementById('pb-gif-export-count').textContent = `${collectGifUrls().length} 个 GIF`;
})();
