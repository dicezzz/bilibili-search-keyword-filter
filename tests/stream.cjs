const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('assert/strict');
(async()=>{const b=await chromium.launch({channel:'msedge'});try{
const p=await b.newPage();p.setDefaultTimeout(25000);
let fail=true;
const mainurl='https://search.bilibili.com/video?keyword=AI';
await p.route('https://search.bilibili.com/**',async r=>{
const u=new URL(r.request().url()),n=Number(u.searchParams.get('page')||1);
if(fail && n===2){fail=false;return r.fulfill({status:503,body:'temporary'})}
const names=n===1?['AI first','other']:n===2?['AI first','AI second','other two']:['other three','AI third'];
const body='<div class="search-page-wrapper"><div>'+names.map(t=>'<div class="col_3"><article class="bili-video-card"><a href="https://www.bilibili.com/video/'+t.replaceAll(' ','_')+'"><h3 class="bili-video-card__info--tit">'+t+'</h3></a></article></div>').join('')+'</div><div class="vui_pagenation"><button class="vui_pagenation--btn-num vui_button--active">'+n+'</button><button class="vui_pagenation--btn-side" '+(n===3?'disabled':'')+' onclick="location.search=\'keyword=AI&page='+(n+1)+'\'">下一页</button></div></div>';
await r.fulfill({contentType:'text/html; charset=utf-8',body})
});
await p.goto(mainurl);
await p.addScriptTag({content:fs.readFileSync(require('node:path').join(__dirname, '..', 'bilibili-keyword.user.js'),'utf8')});
const btn=t=>p.getByRole('button',{name:t,exact:true});
await btn('开启瀑布流').click();await btn('重试').click();
await p.getByText('已到最后一页',{exact:true}).waitFor();
assert.equal(await p.locator('.grid a:visible').count(),2);
await btn('显示全部').click();assert.equal(await p.locator('.grid a:visible').count(),4);
await btn('恢复过滤').click();assert.equal(await p.locator('.grid a:visible').count(),2);
await btn('关闭瀑布流').click();assert.equal(await p.locator('iframe').count(),0);assert(await btn('下一页').isVisible());
await btn('开启瀑布流').click();await p.getByText('已到最后一页',{exact:true}).waitFor();
assert.equal(await p.locator('.grid a:visible').count(),2);
console.log('Automatic fill, retry, duplicate suppression, independent filter, end, reopen passed');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
