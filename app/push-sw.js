// 포워드 알림 받기용 (지우지 마세요)
self.addEventListener('install',e=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{
  let d={};try{d=e.data?e.data.json():{}}catch(err){d={body:e.data&&e.data.text()}}
  // tag가 'go|{화면}|번호' 모양이면: 알림을 눌렀을 때 그 화면으로 바로 가요
  let go=null,tag=d.tag||undefined;
  if(typeof tag==='string'&&tag.startsWith('go|')){const p=tag.split('|');go=p.slice(1,-1).join('|')||null;tag=undefined}
  const url=go?'/app/index.html#go='+encodeURIComponent(go):(d.url||'/app/index.html');
  e.waitUntil(self.registration.showNotification(d.title||'포워드 영어학원',Object.assign({body:d.body||'',icon:'/icon-192.png',badge:'/icon-192.png',tag,data:{url,go}},d.wake?{requireInteraction:true,vibrate:[600,200,600,200,600,200,600]}:{})));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();const nd=e.notification.data||{};const url=nd.url||'/app/index.html';const go=nd.go||null;
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{
    for(const c of cs){if(c.url.includes('/app/')&&'focus' in c){c.postMessage({fwPush:1,go});return c.focus()}}
    return self.clients.openWindow(url);
  }));
});
