/* 🎅 산타 테마 스위치 (홈페이지 · 학습관리 앱 · 특강 신청 공통)
   끄려면 ON=false. START~END(한국 시간)에만 켜지고, 열어둔 화면도 그 시각에 저절로 바뀌어요. */
(function(){
  var ON=true, START=Date.parse('2026-12-25T00:00:00+09:00'), END=Date.parse('2026-12-26T00:00:00+09:00');
  var root=document.documentElement, old=[];
  function live(){var n=Date.now();return ON&&n>=START&&n<END}
  function metas(){return document.querySelectorAll('meta[name=theme-color]')}
  function deco(){
    var ms=metas();for(var i=0;i<ms.length;i++){old[i]=ms[i].content;ms[i].content='#B3262E'}
    if(document.getElementById('app')){if(window.xmasApp)window.xmasApp();return} /* 앱은 자체 눈·썰매가 있어요 */
    var h='',n=innerWidth<700?14:26,f=['❄','❅','•'];
    for(var k=0;k<n;k++)h+='<i style="left:'+Math.random()*100+'%;font-size:'+(9+Math.random()*12)+'px;animation-duration:'+(10+Math.random()*10)+'s;animation-delay:-'+Math.random()*20+'s;--dx:'+(Math.random()*80-40)+'px">'+f[k%3]+'</i>';
    ['xsnow','xsanta'].forEach(function(id){var e=document.createElement('div');e.id=id;e.setAttribute('aria-hidden','true');if(id==='xsnow')e.innerHTML=h;document.body.appendChild(e)});
  }
  function on(){
    if(!live()||root.classList.contains('xmas'))return;
    root.classList.add('xmas');
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',deco);else deco();
  }
  function off(){
    if(Date.now()<END||!root.classList.contains('xmas'))return;
    root.classList.remove('xmas');
    var ms=metas();for(var i=0;i<ms.length;i++)if(old[i])ms[i].content=old[i];
    if(!document.getElementById('app'))['xsnow','xsanta'].forEach(function(id){var e=document.getElementById(id);if(e)e.remove()});
  }
  on();
  if(ON&&Date.now()<END)setInterval(function(){on();off()},15000);
})();
