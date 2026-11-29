// Регрессия мобильной игровой компоновки: компактный HUD, прокрутка и drag вертикального дока.
const { launch } = require('./browser');
let fails=0;
const ok=(c,m,d)=>{if(!c)fails++;console.log((c?'✅ ':'❌ ')+m+(d!==undefined?' — '+d:''));};
(async()=>{
 const browser=await launch();
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>localStorage.setItem('greensim.controlDock.v1',JSON.stringify({left:6,top:180,orientation:'vertical'})));
 await page.goto('http://localhost:8080/index.html?mobile-hud='+Date.now(),{waitUntil:'domcontentloaded',timeout:60000});
 await page.waitForTimeout(250);
 await page.evaluate(()=>{document.getElementById('introScreen')?.classList.remove('on');document.getElementById('mainMenu')?.classList.remove('on');document.getElementById('start')?.classList.add('on');});
 await page.evaluate(()=>{const start=document.getElementById('startBtn');if(start)start.click();});
 await page.waitForTimeout(500);
 await page.evaluate(()=>{VG.freeze(true);document.getElementById('tutor')?.classList.add('on');});
 const hud=await page.evaluate(()=>{
  const top=document.getElementById('top'),metrics=top.querySelector('.metrics'),speeds=metrics.querySelector('.speeds');
  const tabs=top.querySelector('.tabs'),r=top.getBoundingClientRect();
  return {height:r.height,width:r.width,topBottom:r.bottom,tabCount:tabs.querySelectorAll('button').length,
   tabsVisible:[...tabs.querySelectorAll('button')].every(b=>{const x=b.getBoundingClientRect();return x.width>0&&x.right<=innerWidth}),
   speedsWrap:getComputedStyle(speeds).flexWrap,speedsOverflow:getComputedStyle(speeds).overflowX,
   metricsCols:getComputedStyle(metrics).gridTemplateColumns};
 });
 ok(hud.height<=145,'верхняя панель компактная',Math.round(hud.height)+' px');
 ok(hud.tabCount===3&&hud.tabsVisible,'все вкладки помещаются',hud.tabCount+' вкладки');
 ok(hud.speedsWrap==='nowrap','скорости остаются в одной прокручиваемой строке',hud.speedsWrap);
 // Принудительно создаём переполнение: на обычном экране список может
 // помещаться целиком, и тогда отсутствие прокрутки не является дефектом.
 await page.evaluate(()=>document.getElementById('controlDock').style.setProperty('max-height','160px','important'));
 const dock=await page.evaluate(()=>{
  const d=document.getElementById('controlDock'),g=document.getElementById('dockGrip'),t=document.getElementById('tutor');
  const r=g.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
  return {orientation:d.dataset.orientation,overflow:getComputedStyle(d).overflowY,pointer:getComputedStyle(d).pointerEvents,
   maxHeight:getComputedStyle(d).maxHeight,height:d.clientHeight,scrollHeight:d.scrollHeight,
   gripVisible:r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight,
   gripHit:hit===g||g.contains(hit),tutorRect:(()=>{const x=t.getBoundingClientRect();return [x.left,x.right]})()};
 });
 ok(dock.orientation==='vertical','тестирует вертикальную раскладку');
 ok(dock.pointer==='auto','вертикальный док принимает касания',dock.pointer);
 ok(dock.overflow==='auto'||dock.overflow==='scroll','док имеет внутреннюю прокрутку',dock.overflow);
 ok(dock.scrollHeight>dock.height,'высокая панель ограничена экраном',dock.scrollHeight+' / '+dock.height);
 ok(dock.gripVisible&&dock.gripHit,'маркер захвата виден и не перекрыт обучением',JSON.stringify(dock.tutorRect));
 const scroll=await page.evaluate(()=>{
  const d=document.getElementById('controlDock'),before=d.scrollTop;
  d.scrollTop=Math.min(140,d.scrollHeight-d.clientHeight);
  return {moved:d.scrollTop>before,root:document.scrollingElement.scrollTop};
 });
 ok(scroll.moved,'вертикальный док прокручивается пальцем/колесом');
 ok(scroll.root===0,'прокрутка не уходит на фон');
 const beforeDrag=await page.evaluate(()=>{const d=document.getElementById('controlDock'),g=document.getElementById('dockGrip'),r=g.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,left:d.getBoundingClientRect().left,top:d.getBoundingClientRect().top};});
 await page.mouse.move(beforeDrag.x,beforeDrag.y);await page.mouse.down();await page.mouse.move(beforeDrag.x+22,beforeDrag.y+24,{steps:3});await page.mouse.up();
 const drag=await page.evaluate(before=>{const d=document.getElementById('controlDock'),r=d.getBoundingClientRect();return {moved:Math.abs(r.left-before.left)>5||Math.abs(r.top-before.top)>5,
  cssLeft:d.style.getPropertyValue('--dock-user-left'),cssTop:d.style.getPropertyValue('--dock-user-top'),
  userPositioned:d.classList.contains('user-positioned'),before,after:{left:r.left,top:r.top}};},beforeDrag);
 ok(drag.moved&&drag.userPositioned&&!!drag.cssLeft&&!!drag.cssTop,
 'панель можно перемещать за маркер; CSS не переопределяет координаты',JSON.stringify(drag));
 await page.setViewportSize({width:844,height:390});await page.waitForTimeout(100);
 const landscape=await page.evaluate(()=>{
  const t=document.getElementById('top').getBoundingClientRect(),d=document.getElementById('controlDock').getBoundingClientRect();
  return {topFits:t.right<=innerWidth&&t.bottom<=innerHeight,dockFits:d.right<=innerWidth&&d.top>=0&&d.bottom<=innerHeight};
 });
 ok(landscape.topFits&&landscape.dockFits,'HUD и док остаются в пределах landscape',JSON.stringify(landscape));
 ok(errors.length===0,'нет ошибок JavaScript',errors.join(' | ')||'чисто');
 await browser.close();console.log(fails?'ПРОВАЛЕНО: '+fails:'Мобильная компоновка работает');process.exit(fails?1:0);
})();
