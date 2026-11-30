// Регрессия мобильной системы управления: нижняя навигация и контекстные панели.
const { launch } = require('./browser');
let fails=0;
const ok=(c,m,d)=>{if(!c)fails++;console.log((c?'✅ ':'❌ ')+m+(d!==undefined?' — '+d:''));};
(async()=>{
  const browser=await launch();
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://localhost:8080/index.html?mobile-nav='+Date.now(),{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForTimeout(250);
  await page.evaluate(()=>{
    document.getElementById('introScreen')?.classList.remove('on');
    document.getElementById('mainMenu')?.classList.remove('on');
    document.getElementById('start')?.classList.add('on');
    document.getElementById('startBtn')?.click();
  });
  await page.waitForTimeout(450);
  await page.evaluate(()=>VG.freeze(true));
  const initial=await page.evaluate(()=>{
    const nav=document.getElementById('mobileNav'),top=document.getElementById('top'),r=nav.getBoundingClientRect();
    return {navVisible:getComputedStyle(nav).display!=='none'&&r.width>0&&r.bottom<=innerHeight,
      navCount:nav.querySelectorAll('button').length,active:nav.querySelector('button.on')?.dataset.mobileNav,
      topHeight:top.getBoundingClientRect().height,topTabs:getComputedStyle(top.querySelector('.tabs')).display,
      dockVisible:getComputedStyle(document.getElementById('controlDock')).display!=='none',
      overflowX:document.documentElement.scrollWidth>innerWidth};
  });
  ok(initial.navVisible&&initial.navCount===5,'основная навигация закреплена внизу экрана',initial.navCount+' разделов');
  ok(initial.active==='greenhouse','при запуске активна сцена',initial.active);
  ok(initial.topTabs==='none'&&initial.topHeight<100,'верхняя шапка содержит только показатели',Math.round(initial.topHeight)+' px');
  ok(!initial.dockVisible,'перетаскиваемая панель убрана с мобильного экрана');
  ok(!initial.overflowX,'нет горизонтального переполнения страницы');
  await page.locator('#mobileNav [data-mobile-nav="actions"]').click();
  const actions=await page.evaluate(()=>{
    const sheet=document.getElementById('mobileActionSheet'),quick=document.querySelector('#mobileActionTools .quickBar');
    const camera=document.querySelector('#mobileActionTools .camBar');
    return {open:document.body.classList.contains('mobile-actions-open')&&sheet.getBoundingClientRect().height>0,
      quickButtons:quick.querySelectorAll('button').length,
      quickVisible:[...quick.querySelectorAll('button')].every(b=>b.getBoundingClientRect().width>0),
      cameraHidden:getComputedStyle(camera).display==='none'};
  });
  ok(actions.open,'быстрые действия открываются отдельной контекстной панелью');
  ok(actions.quickButtons>=5&&actions.quickVisible,'частые действия доступны крупными кнопками',actions.quickButtons+' кнопок');
  ok(actions.cameraHidden,'редкие настройки камеры скрыты до запроса');
  await page.locator('#mobileCameraToggle').click();
  const cameraOpen=await page.evaluate(()=>({open:document.body.classList.contains('mobile-camera-open'),
    visible:getComputedStyle(document.querySelector('#mobileActionTools .camBar')).display!=='none',
    front:!!document.querySelector('#mobileActionTools [data-view="front"]')}));
  ok(cameraOpen.open&&cameraOpen.visible&&!cameraOpen.front,'камера раскрывается отдельно; фронтального вида нет');
  await page.locator('#mobileNav [data-mobile-nav="panels"]').click();
  const panels=await page.evaluate(()=>({open:document.body.classList.contains('sheet-open'),
    actionClosed:!document.body.classList.contains('mobile-actions-open'),
    navVisible:getComputedStyle(document.getElementById('dock')).display!=='none',
    tabs:document.querySelectorAll('#dock button').length,
    selected:[...document.querySelectorAll('#dashGrid .panel.sel')].map(x=>x.dataset.p)}));
  ok(panels.open&&panels.actionClosed&&panels.navVisible,'панели данных открываются отдельно от действий');
  const picker=page.locator('#dataPanelSelect');
  const optionCount=await picker.locator('option').count();
  const visibleBefore=await page.locator('#dashGrid .panel[data-p]:visible').count();
  ok(visibleBefore===1,'в режиме «Данные» видна только одна информационная плашка',visibleBefore+' видимых плашек');
  ok(optionCount>=8,'в выпадающем меню доступны отдельные информационные плашки',optionCount+' пунктов с учётом подсказки');
  ok(panels.selected.length===1&&panels.selected[0]==='climate','при открытии отображается только одна плашка',panels.selected.join(', '));
  await picker.selectOption('stock');
  const resources=await page.evaluate(()=>({active:document.getElementById('dataPanelSelect')?.value,
    selected:[...document.querySelectorAll('#dashGrid .panel.sel')].map(x=>x.dataset.p),
    collapsed:document.querySelector('#dashGrid .panel.sel')?.classList.contains('is-collapsed'),
    foldButtons:[...document.querySelectorAll('#dashGrid .panel.sel [data-panel-fold]')].every(b=>b.getAttribute('aria-expanded')==='true')}));
  const visibleAfter=await page.locator('#dashGrid .panel[data-p]:visible').count();
  ok(visibleAfter===1,'после переключения остальные информационные плашки полностью скрыты',visibleAfter+' видимых плашек');
  ok(resources.active==='stock'&&resources.selected.length===1&&resources.selected[0]==='stock',
    'выпадающий список переключает ровно одну выбранную плашку',resources.selected.join(', '));
  ok(!resources.collapsed&&resources.foldButtons,'выбранная плашка полностью раскрыта');
  await page.locator('#mobileNav [data-mobile-nav="shop"]').click();
  const shop=await page.evaluate(()=>({page:document.getElementById('page-shop').classList.contains('on'),
    nav:document.querySelector('#mobileNav button.on')?.dataset.mobileNav,
    sheetClosed:!document.body.classList.contains('sheet-open')&&!document.body.classList.contains('mobile-actions-open'),
    categories:document.querySelectorAll('#shopBody [data-shop-category]').length}));
  ok(shop.page&&shop.nav==='shop'&&shop.sheetClosed,'магазин открывается из нижней навигации');
  ok(shop.categories>=5,'каталог магазина сохраняет категории',shop.categories+' категорий');
  await page.locator('#mobileNav [data-mobile-nav="settings"]').click();
  ok(await page.locator('#page-settings').evaluate(e=>e.classList.contains('on')),'настройки открываются из нижней навигации');
  await page.locator('#mobileNav [data-mobile-nav="greenhouse"]').click();
  await page.setViewportSize({width:844,height:390});await page.waitForTimeout(100);
  const landscape=await page.evaluate(()=>{const nav=document.getElementById('mobileNav').getBoundingClientRect();
    const scene=document.getElementById('scene').getBoundingClientRect();
    return {navFits:nav.bottom<=innerHeight&&nav.top>=0,sceneFits:scene.width>0&&scene.height>0,
      overflowX:document.documentElement.scrollWidth>innerWidth};});
  ok(landscape.navFits&&landscape.sceneFits&&!landscape.overflowX,'нижняя навигация и сцена адаптируются к landscape',JSON.stringify(landscape));
  ok(errors.length===0,'нет ошибок JavaScript',errors.join(' | ')||'чисто');
  await browser.close();console.log(fails?'ПРОВАЛЕНО: '+fails:'Мобильная система управления работает');process.exit(fails?1:0);
})();
