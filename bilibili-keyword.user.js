// ==UserScript==
// @name         B站搜索 · 只看含关键词的结果
// @namespace    local.bilibili.keyword
// @version      1.6.0
// @homepageURL  https://github.com/dicezzz/bilibili-search-keyword-filter
// @downloadURL  https://raw.githubusercontent.com/dicezzz/bilibili-search-keyword-filter/main/bilibili-keyword.user.js
// @updateURL    https://raw.githubusercontent.com/dicezzz/bilibili-search-keyword-filter/main/bilibili-keyword.user.js
// @description  标题或视频标签命中任意搜索词就保留。可单独开启瀑布流，连续浏览后续页的匹配结果。
// @match        https://search.bilibili.com/*
// @run-at       document-idle
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';
  if (window.top !== window.self) return;
  const id = 'bili-keyword-filter';
  if (document.getElementById(id)) return;

  const hidden = 'data-bili-keyword-hidden';
  const style = document.createElement('style');
  style.id = id;
  style.textContent = `html body [${hidden}] { display: none !important; }`;
  document.head.append(style);

  // 只取作品标题或账号名称，避免命中简介、分区、UP 主名等附带信息。
  const rules = [
    ['.bili-video-card', '.bili-video-card__info--tit, h3[title]'],
    ['.bili-live-card', '.bili-live-card__info--tit a > span:last-child'],
    ['.b-article-card, .b-user-info-card', '.i_card_title a'],
    ['.b-user-live-card', '.live-title span'],
    ['.media-card', '.media-card-content-head-title a'],
    ['.game-card', '.game-card-content-head-title .text_ellipsis'],
    ['.activity-card', '.activity-card-content-head-title .text_ellipsis'],
    ['.b-user-video-card .user-info', '.user-name'],
  ];

  const normalize = value => value.normalize('NFKC').toLowerCase()
    .replace(/[\u200B\uFEFF]/g, '').trim();

  function searchTerms(query) {
    // 连续汉字作为一个词。相邻的英文和符号另作一个词，如 AI、C++。
    return [...new Set(query.match(/\p{Script=Han}+|[^\p{Script=Han}\s]+/gu) || [])];
  }

  const tagsByVideo = new Map();
  function collectSearchTags(doc) {
    const live = doc.getElementById('app')?.__vue_app__?.config?.globalProperties?.$pinia?.state?.value;
    function visit(item) {
      if (!item || typeof item !== 'object') return;
      if (Array.isArray(item)) {item.forEach(visit); return}
      if (item.bvid && typeof item.tag === 'string' && item.tag.trim()) {
        const tags = item.tag.split(/[,，]/).map(normalize).filter(Boolean);
        tagsByVideo.set(item.bvid, tags);
        if (item.aid) tagsByVideo.set('av'+item.aid, tags);
      }
      for (const k of ['data','result','res','items']) if (item[k]) visit(item[k]);
    }
    for (const state of [doc.defaultView?.__pinia, live]) {
      visit(state?.searchResponse?.searchAllResponse?.result);
      visit(state?.searchTypeResponse?.searchTypeResponse?.result);
    }
  }
  function videoId(anchor) {
    if (!anchor || !/^(www\.)?bilibili\.com$/.test(anchor.hostname)) return '';
    return anchor.pathname.match(/^\/video\/(BV[a-zA-Z0-9]{10}|av\d+)(?:\/|$)/)?.[1] || '';
  }
  const queuedTags = new Set();
  const tagQueue = [];
  let tagRequests = 0;
  async function loadTags() {
    if (tagRequests >= 2 || !tagQueue.length) return;
    const id = tagQueue.shift();
    tagRequests++;
    try {
      if (tagsByVideo.has(id)) return;
      const param = id.startsWith('av') ? 'aid='+id.slice(2) : 'bvid='+id;
      const r = await fetch('https://api.bilibili.com/x/tag/archive/tags?'+param,
        {credentials:'omit', signal:AbortSignal.timeout(6000)});
      if (r.ok) {
        const body = await r.json();
        if (body.code === 0 && Array.isArray(body.data))
          tagsByVideo.set(id,body.data.map(t=>normalize(t.tag_name || '')).filter(Boolean));
      }
    } catch { /* 如果标签暂时无法读取，保留这个视频。 */ }
    finally {
      schedule();
      setTimeout(()=>{tagRequests--;loadTags()},350);
    }
  }
  function matchesSearch(name, id, terms) {
    if (terms.some(t=>name.includes(t))) return true;
    if (!id) return false;
    const tags = tagsByVideo.get(id);
    if (tags) return tags.some(tag=>terms.some(t=>tag.includes(t)));
    if (!queuedTags.has(id)) {queuedTags.add(id);tagQueue.push(id);loadTags()}
    return true;
  }

  // 隐藏列表里的整个格子，让后面的结果自动补位。
  function cell(card) {
    const parent = card.parentElement;
    return parent && (parent.matches('.video-list-item, .activity-game-list-item') ||
      Array.from(parent.classList).some(c => /^col_\d/.test(c))) ? parent : card;
  }

  let keyword = '';
  let paused = false;
  const bar = document.createElement('div');
  bar.className = 'i_wrapper';
  bar.id = id + '-bar';
  const shadow = bar.attachShadow({ mode: 'open' });
  const css = document.createElement('style');
  css.textContent = `
    section { display:flex; align-items:center; flex-wrap:wrap; gap:6px 12px;
      padding:14px 0 4px; color:var(--text2,#61666d); font:14px/1.6 system-ui,sans-serif; }
    strong { font-weight:600; color:var(--text1,#18191c); }
    button { cursor:pointer; font:inherit; padding:2px 10px; border-radius:6px;
      border:1px solid var(--line_regular,#e3e5e7); color:var(--text_link,#007da8);
      background:var(--bg1,#fff); }
    button:hover { border-color:#00aeec; }
  `;
  const row = document.createElement('section');
  const label = document.createElement('strong');
  label.textContent = '关键词过滤';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.onclick = () => {
    paused = !paused;
    refresh();
  };
  const flow = document.createElement('button');
  flow.type = 'button';
  flow.textContent = '开启瀑布流';
  flow.setAttribute('aria-pressed', 'false');
  row.append(label, status, toggle, flow);
  shadow.append(css, row);

  // 通过同源搜索页的原生“下一页”加载，沿用 B 站的排序、筛选和分页参数。
  let stream = null;
  function routeKey() {
    const u = new URL(location.href);
    u.searchParams.delete('vt');
    u.searchParams.sort();
    return u.pathname + u.search;
  }
  const pagerSelector = '.vui_pagenation';
  const pagerStyle = document.createElement('style');
  pagerStyle.textContent = 'html[data-bkf-stream] .search-page-wrapper .vui_pagenation {display:none!important}';
  document.head.append(pagerStyle);

  function stopStream() {
    if (!stream) return;
    const s = stream;
    stream = null;
    clearTimeout(s.timer);
    s.observer.disconnect();
    s.frame.remove();
    s.host.remove();
    delete document.documentElement.dataset.bkfStream;
    flow.textContent = '开启瀑布流';
    flow.setAttribute('aria-pressed', 'false');
  }

  function readCards(doc) {
    const records = [];
    const root = doc.querySelector('.search-page-wrapper');
    if (!root) return records;
    for (const [cardSelector, titleSelector] of rules) {
      for (const card of root.querySelectorAll(cardSelector)) {
        const title = card.querySelector(titleSelector);
        const anchor = title?.closest('a[href]') || title?.querySelector('a[href]') || card.closest('a[href]');
        if (!anchor || !/^https?:$/.test(anchor.protocol)) continue;
        // B 站按视口宽度只展示该页的一部分候选卡片。
        if (!cell(card).getClientRects().length && !card.closest('['+hidden+']')) continue;
        const img = card.querySelector('picture img, img[src*="hdslb.com"]');
        const name = (title.textContent || title.title || '').trim();
        if (!name) continue;
        const key = anchor.origin + anchor.pathname.replace(/\/$/, '');
        records.push({key, url:anchor.href, name, videoId:videoId(anchor),
          image:img?.currentSrc || img?.src || '',
          info:card.querySelector('.bili-video-card__info--author, .bili-live-card__info--author')?.textContent.trim() || ''});
      }
    }
    return records;
  }

  function startStream() {
    const wrapper = document.querySelector('.search-page-wrapper');
    if (!wrapper || stream) return;
    const host = document.createElement('div');
    host.className = 'i_wrapper';
    const panel = host.attachShadow({mode:'open'});
    const layout = document.createElement('style');
    layout.textContent = `
      .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(220px,100%),1fr));gap:30px 16px}
      a{color:var(--text1,inherit);text-decoration:none;font:500 15px/1.5 system-ui,sans-serif;min-width:0}
      a:hover{color:var(--text_link,#008cb8)} a[hidden]{display:none}
      img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px;margin-bottom:7px}
      small{display:block;color:var(--text2,#82878d);margin-top:4px}
      footer{text-align:center;padding:24px;color:var(--text2,#777);font:14px/1.6 system-ui,sans-serif}
      button{font:inherit;color:var(--text_link,#008cb8);cursor:pointer;margin-left:10px}
    `;
    const grid = document.createElement('div');
    grid.className = 'grid';
    const footer = document.createElement('footer');
    const note = document.createElement('span');
    const retry = document.createElement('button');
    retry.textContent = '重试';
    retry.hidden = true;
    footer.append(note, retry);
    panel.append(layout, grid, footer);
    wrapper.append(host);
    const frame = document.createElement('iframe');
    frame.title = '加载后续搜索结果';
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden','true');
    frame.style.cssText = 'position:fixed;top:0;left:-200vw;width:100vw;height:100vh;pointer-events:none;border:0;opacity:0';
    const s = stream = {host, grid, footer, note, retry, frame, route:routeKey(),
      page:Number(new URL(location.href).searchParams.get('page')) || 1, busy:false, ended:false,
      seen:new Set(readCards(document).map(r=>r.key)), timer:0, entries:[], terms:searchTerms(keyword)};
    s.observer = new IntersectionObserver(()=>queueLoad(s), {rootMargin:'600px'});
    s.observer.observe(footer);
    document.documentElement.dataset.bkfStream = '';
    flow.textContent = '关闭瀑布流';
    flow.setAttribute('aria-pressed','true');
    retry.onclick = () => {retry.hidden=true; loadMore(s)};
    document.body.append(frame);
    frame.src = location.href;
    refresh();
  }
  flow.onclick = () => {if (stream) {stopStream(); refresh()} else startStream()};

  function queueLoad(s) {
    if (stream !== s || s.busy || s.ended || !s.retry.hidden || s.timer) return;
    if (s.footer.getBoundingClientRect().top > innerHeight + 600 && s.visible >= 12) return;
    s.timer = setTimeout(()=>{s.timer=0;loadMore(s)}, 500);
  }
  async function waitForFrame(s, predicate) {
    const until = Date.now()+18000;
    while (stream === s && s.route === routeKey() && Date.now() < until) {
      try {
        const doc = s.frame.contentDocument;
        if (doc && predicate(doc)) return doc;
      } catch {}
      await new Promise(resolve=>setTimeout(resolve,150));
    }
    throw Error('未收到下一页结果');
  }
  function activePage(doc) {
    return Number(doc.querySelector('.vui_pagenation--btn-num.vui_button--active')?.textContent);
  }
  async function loadMore(s) {
    if (stream !== s || s.busy || s.ended || s.route !== routeKey()) return;
    s.busy = true;
    s.note.textContent = '正在加载第 '+(s.page+1)+' 页…';
    try {
      const target = s.page+1;
      let doc = await waitForFrame(s,d=>d.readyState !== 'loading' && (activePage(d)===s.page || activePage(d)===target) && readCards(d).length);
      if (activePage(doc)===s.page) {
        s.previous = readCards(doc).map(r=>r.key).join('|');
        const next = [...doc.querySelectorAll('.vui_pagenation--btn-side')].find(b=>b.textContent.includes('下一页'));
        if (!next) throw Error('找不到翻页按钮');
        if (next.disabled || next.matches('.vui_button--disabled,[aria-disabled="true"]')) {
          s.ended=true; s.note.textContent='已到最后一页'; return;
        }
        next.click();
      }
      doc = await waitForFrame(s,d=>{
        if (activePage(d)!==target) return false;
        const cards=readCards(d);
        return cards.length && cards.map(r=>r.key).join('|')!==s.previous;
      });
      collectSearchTags(doc);
      for (const r of readCards(doc)) {
        if (s.seen.has(r.key)) continue;
        s.seen.add(r.key);
        const a=document.createElement('a');
        a.href=r.url; a.target='_blank'; a.rel='noopener';
        if (/^https?:\/\//i.test(r.image)) {
          const img=document.createElement('img');img.loading='lazy';img.alt='';img.src=r.image;a.append(img);
        }
        a.append(document.createTextNode(r.name));
        if (r.info) {const info=document.createElement('small');info.textContent=r.info;a.append(info)}
        const name=normalize(r.name);
        const matches=matchesSearch(name,r.videoId,s.terms);
        a.hidden=!paused && !matches;
        s.entries.push({a,name,videoId:r.videoId});s.grid.append(a);
      }
      s.page=target; s.note.textContent='已加载至第 '+target+' 页';
      refresh();
    } catch {
      if (stream===s) {s.note.textContent='下一页加载失败，已保留当前结果';s.retry.hidden=false;
        // 重试从最后一次成功的页码开始，避免跳页。
        const u=new URL(location.href);u.searchParams.set('page',s.page);u.searchParams.delete('o');s.frame.src=u.href;}
    } finally {s.busy=false;queueLoad(s)}
  }

  function refresh() {
    if (stream && (stream.route !== routeKey() || !stream.host.isConnected)) stopStream();
    const params = new URLSearchParams(location.search);
    const query = normalize(params.get('keyword') ?? params.get('q') ?? '');
    if (query !== keyword) {
      paused = false;
      keyword = query;
    }
    const terms = searchTerms(keyword);
    label.title = '标题或视频标签匹配任意一个词：' + terms.join('、');
    collectSearchTags(document);
    const wrapper = document.querySelector('.search-page-wrapper');
    const root = wrapper || document;
    const hide = new Set();
    let total = 0, rejected = 0;

    // B 站会按窗口宽度隐藏部分预加载卡片。先还原上轮标记，再统计站点本身显示的结果。
    for (const node of document.querySelectorAll(`[${hidden}]`)) node.removeAttribute(hidden);
    if (terms.length) {
      for (const [selector, titleSelector] of rules) {
        for (const card of root.querySelectorAll(selector)) {
          const title = card.querySelector(titleSelector);
          const name = normalize(title?.getAttribute('title') || title?.textContent || '');
          if (!name) continue; // 等待懒加载，未知卡片保持原样。
          const item = cell(card);
          if (getComputedStyle(item).display === 'none') continue;
          total++;
          const bv = card.matches('.bili-video-card') ? videoId(title.closest('a[href]') || card.querySelector('a[href*="/video/"]')) : '';
          if (!matchesSearch(name,bv,terms)) {
            rejected++;
            if (!paused) hide.add(item);
          }
        }
      }
      // 综合页的 UP 主模块内还有一排视频，分别判断，避免整组误删。
      for (const group of root.querySelectorAll('.b-user-video-card')) {
        const videos = group.querySelector('.user-video-info');
        const cards = videos?.querySelectorAll('.bili-video-card');
        if (!paused && cards?.length && Array.from(cards).every(c =>
          hide.has(cell(c)) || getComputedStyle(cell(c)).display === 'none')) {
          hide.add(videos);
          if (hide.has(group.querySelector('.user-info'))) hide.add(group);
        }
      }
    }
    for (const node of hide) node.setAttribute(hidden, '');
    if (stream) {
      for (const {a,name,videoId} of stream.entries) {
        const matches=matchesSearch(name,videoId,terms);
        a.hidden=!paused && !matches; total++; if (!matches) rejected++;
      }
      stream.visible=paused?total:total-rejected;
      queueLoad(stream);
    }
    if (!total) {
      bar.remove();
      return;
    }
    const container = wrapper || document.querySelector('.search-page') || document.body;
    if (bar.parentNode !== container) container.prepend(bar);
    flow.hidden = !stream && !root.querySelector(pagerSelector);
    const summary = paused ? `已暂停 · 本页共 ${total} 条`
      : `本页匹配 ${total - rejected} 条，已隐藏 ${rejected} 条`;
    const counts = stream ? summary.replace('本页','累计') : summary;
    if (status.textContent !== counts) status.textContent = counts;
    const action = paused ? '恢复过滤' : '显示全部';
    if (toggle.textContent !== action) toggle.textContent = action;
  }

  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      refresh();
    });
  }
  const watch = [pagerSelector, '.search-page-wrapper', '.search-page', ...rules.flat()].join(',');
  new MutationObserver(changes => {
    for (const change of changes) {
      const el = change.target.nodeType === 1 ? change.target : change.target.parentElement;
      if (el?.closest(rules.map(rule => rule[1]).join(',')) ||
          [...change.addedNodes, ...change.removedNodes].some(node =>
            node.nodeType === 1 && (node.matches(watch) || node.querySelector(watch)))) {
        schedule();
        break;
      }
    }
  }).observe(document.body, {
    subtree: true, childList: true, characterData: true,
    attributes: true, attributeFilter: ['title'],
  });
  window.addEventListener('pageshow', schedule);
  window.addEventListener('resize', schedule);
  window.addEventListener('popstate', schedule);
  // 同页搜索有时只更新地址。只检查网址，不拦截站点请求或改写 history。
  let lastUrl = location.href;
  setInterval(() => {
    if (lastUrl !== location.href) {
      lastUrl = location.href;
      schedule();
    }
  }, 500);
  refresh();
})();
