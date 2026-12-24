const {chromium}=require('playwright-core');
const fs=require('node:fs'), assert=require('node:assert/strict');
const script=fs.readFileSync(require('node:path').join(__dirname, '..', 'bilibili-keyword.user.js'),'utf8');
(async()=>{
 const b=await chromium.launch({channel:'msedge'});
 try{
  const p=await b.newPage();
  await p.route('https://search.bilibili.com/**',r=>r.fulfill({contentType:'text/html; charset=UTF-8',body:'<div class="search-page-wrapper"><div class="video-list"></div></div>'}));
  await p.goto('https://search.bilibili.com/all?keyword=C%2B%2B+教程');
  await p.addScriptTag({content:script});
  const add=async str=>p.evaluate(str=>{
    const box=document.createElement('div');
    box.className='col_3';
    box.innerHTML='<div class="bili-video-card"><h3 class="bili-video-card__info--tit">'+str+'</h3><span>教程 C++</span></div>';
    document.querySelector('.video-list').append(box);
  },str);
  const visible=async (n,ms=250)=>{
   await p.waitForTimeout(ms);
   assert.equal(await p.locator('.col_3:visible').count(),n)
  };
  await add('教<em>程</em>Ｃ＋＋');await add('教程');await add('c++');await add('');await visible(4);
  await p.locator('h3').last().evaluate(e=>e.textContent='无关');await visible(3);
  await p.locator('h3').last().evaluate(e=>e.firstChild.data='C++ 教程');await visible(4);
  await p.locator('h3').last().evaluate(e=>e.title='别的内容');await visible(3);
  await p.evaluate(()=>history.pushState({},'', '?keyword=C%2B%2B+c%2B%2B+教程+入门'));await visible(3,750);
  await p.locator('h3').nth(2).evaluate(e=>e.textContent='入门 c++');await visible(3);
  await p.locator('h3').nth(1).evaluate(e=>e.textContent='入门教程');await visible(3);
  await p.evaluate(()=>history.pushState({},'', '?keyword=Python'));await visible(0,750);
  await p.locator('#bili-keyword-filter-bar button').first().click();await visible(4);
  await p.evaluate(()=>history.pushState({},'', '?keyword=C%2B%2B'));await visible(2,630);
  await p.evaluate(()=>history.pushState({},'', '?keyword='));await visible(4,630);
  assert.equal(await p.locator('#bili-keyword-filter-bar').count(),0);
  await p.evaluate(()=>{document.querySelector('.video-list').replaceChildren();history.pushState({},'', '?keyword=Python+入门+教程')});
  for(const title of ['pYtHoN 编程','摄影入门','绘画教程','Python 入门教程','随手拍']) await add(title);
  await visible(4,750);
  assert.deepEqual(await p.locator('h3:visible').allTextContents(),['pYtHoN 编程','摄影入门','绘画教程','Python 入门教程']);
  await p.evaluate(()=>document.querySelector('.video-list').replaceChildren());
  const sample=['《Defilade》值得买吗？AI兵活了，我气死了','xQc 让 Ai 自己看着办','四处流窜','ＡＩ助手','他真的“解决”了 JEPA？','流星'];
  for(const title of sample) await add(title);
  for(const query of ['流窜ai','流窜 ai','ＡＩ流窜']) {
    await p.evaluate(q=>history.pushState({},'', '?keyword='+encodeURIComponent(q)),query);
    await visible(4,750);
    assert.deepEqual(await p.locator('h3:visible').allTextContents(), sample.slice(0,4));
  }
  console.log('OK: dynamic rendering, title edits, full-width, plus, word order, URL-only changes, pause/reset, empty keyword');
  await p.route('https://api.bilibili.com/x/tag/archive/tags?*',r=>r.fulfill({json:{code:0,data:[{tag_name:'摄影'}]}}));
  await p.evaluate(()=>{
    const list=document.querySelector('.video-list');list.replaceChildren();
    window.__pinia={searchTypeResponse:{searchTypeResponse:{result:[
      {bvid:'BV1234567890',tag:'美术,ＡＩ绘画'},
      {bvid:'BV1234567891',tag:'剪辑'}
    ]}}};
    history.pushState({},'', '?keyword=流窜ai');
    for(const id of ['BV1234567890','BV1234567891','BV1234567892']){
      const card=document.createElement('div');card.className='col_3';
      card.innerHTML='<div class="bili-video-card"><a href="https://www.bilibili.com/video/'+id+'/"><h3 class="bili-video-card__info--tit">我的新工具</h3></a></div>';
      list.append(card);
    }
  });
  await p.waitForFunction(()=>document.querySelectorAll('[data-bili-keyword-hidden]').length===2);
  assert.match(await p.locator('.col_3:visible a').getAttribute('href'),/BV1234567890/);
 }finally{await b.close()}
})();

