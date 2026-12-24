/* 🎅 산타 테마 스위치 (홈페이지 · 학습관리 앱 · 특강 신청 공통)
   끄려면 ON=false. 2026-12-26까지(한국 시간)만 켜지고 27일 0시부터 저절로 원래 디자인으로 돌아가요. */
(function(){
  var ON=true, END='2026-12-27T00:00:00+09:00';
  window.XMAS_ON=ON&&Date.now()<Date.parse(END);
  if(!window.XMAS_ON)return;
  document.documentElement.classList.add('xmas');
  function ready(){
    var ms=document.querySelectorAll('meta[name=theme-color]');
    for(var i=0;i<ms.length;i++)ms[i].content='#B3262E';
    if(document.getElementById('app')||document.getElementById('xsnow'))return; /* 앱은 자체 눈·썰매가 있어요 */
    var h='',n=innerWidth<700?14:26,f=['❄','❅','•'];
    for(var k=0;k<n;k++)h+='<i style="left:'+Math.random()*100+'%;font-size:'+(9+Math.random()*12)+'px;animation-duration:'+(10+Math.random()*10)+'s;animation-delay:-'+Math.random()*20+'s;--dx:'+(Math.random()*80-40)+'px">'+f[k%3]+'</i>';
    var b=document.createElement('div');b.id='xsnow';b.setAttribute('aria-hidden','true');b.innerHTML=h;document.body.appendChild(b);
    var s=document.createElement('div');s.id='xsanta';s.setAttribute('aria-hidden','true');document.body.appendChild(s);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready);else ready();
})();
