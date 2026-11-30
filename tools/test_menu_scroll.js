// Регрессия PWA: прокручивается только дополнительное содержимое главного меню.
const { launch } = require('./browser');

let fails = 0;
const ok = (condition, label, detail) => {
  if (!condition) fails++;
  console.log((condition ? '✅ ' : '❌ ') + label + (detail ? ' — ' + detail : ''));
};

(async()=>{
  const browser = await launch();
  const page = await browser.newPage({ viewport:{width:390,height:360}, isMobile:true, hasTouch:true });
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  await page.goto('http://localhost:8080/index.html?menu-scroll='+Date.now(), {
    waitUntil:'domcontentloaded', timeout:60000
  });
  await page.waitForTimeout(250);
  await page.evaluate(()=>{
    document.getElementById('introScreen')?.classList.remove('on');
    document.getElementById('mainMenu').classList.add('on');
    document.body.classList.add('menu-open');
  });

  const initial = await page.evaluate(()=>{
    const menu=document.getElementById('mainMenu');
    const sheet=menu && menu.querySelector('.menu-sheet');
    const area=menu && menu.querySelector('.menu-scroll-area');
    return {
      menuOpen:menu.classList.contains('on'),
      sheetDisplay:getComputedStyle(sheet).display,
      sheetOverflow:getComputedStyle(sheet).overflowY,
      areaExists:!!area,
      areaOverflow:getComputedStyle(area).overflowY,
      areaHeight:area.clientHeight,
      areaScrollHeight:area.scrollHeight
    };
  });
  ok(initial.menuOpen,'главное меню открыто при старте');
  ok(initial.areaExists,'дополнительное содержимое вынесено в отдельный контейнер');
  ok(initial.sheetDisplay==='flex' && initial.sheetOverflow==='hidden',
     'карточка меню не прокручивается целиком',initial.sheetDisplay+' / '+initial.sheetOverflow);
  ok(initial.areaOverflow==='auto' || initial.areaOverflow==='scroll',
     'внутренний контейнер имеет собственную прокрутку',initial.areaOverflow);
  ok(initial.areaScrollHeight>initial.areaHeight,
     'на низком экране дополнительное содержимое переполняет внутреннюю область',
     initial.areaScrollHeight+' / '+initial.areaHeight);

  const scrollResult=await page.evaluate(()=>{
    const area=document.querySelector('#mainMenu .menu-scroll-area');
    const title=document.querySelector('#mainMenu .menu-title');
    const actions=document.querySelector('#mainMenu .menu-actions');
    const root=document.scrollingElement;
    const beforeRoot=root.scrollTop;
    const beforeTitle=title.getBoundingClientRect().top;
    const beforeActions=actions.getBoundingClientRect().top;
    area.scrollTop=Math.min(80,area.scrollHeight-area.clientHeight);
    const afterRoot=root.scrollTop;
    return {
      innerMoved:area.scrollTop>0,
      rootUnchanged:afterRoot===beforeRoot,
      titlePinned:Math.abs(title.getBoundingClientRect().top-beforeTitle)<1,
      actionsPinned:Math.abs(actions.getBoundingClientRect().top-beforeActions)<1,
      titleVisible:title.getBoundingClientRect().top>=0 && title.getBoundingClientRect().bottom<=innerHeight,
      actionsVisible:actions.getBoundingClientRect().top>=0 && actions.getBoundingClientRect().bottom<=innerHeight
    };
  });
  ok(scrollResult.innerMoved,'прокрутка меняет scrollTop внутреннего контейнера');
  ok(scrollResult.rootUnchanged,'фон страницы не прокручивается');
  ok(scrollResult.titlePinned && scrollResult.actionsPinned,
     'заголовок и основные кнопки остаются закреплёнными');
  ok(scrollResult.titleVisible && scrollResult.actionsVisible,
     'заголовок и основные кнопки остаются в пределах экрана');

  const layouts=[];
  for(const viewport of [{width:390,height:844},{width:360,height:740},{width:844,height:360}]){
    await page.setViewportSize(viewport);
    await page.waitForTimeout(60);
    layouts.push(await page.evaluate(()=>{
      const title=document.querySelector('#mainMenu .menu-title').getBoundingClientRect();
      const actions=document.querySelector('#mainMenu .menu-actions').getBoundingClientRect();
      const area=document.querySelector('#mainMenu .menu-scroll-area');
      return {
        viewport:innerWidth+'x'+innerHeight,
        titleVisible:title.top>=0&&title.bottom<=innerHeight,
        actionsVisible:actions.top>=0&&actions.bottom<=innerHeight,
        menuFits:document.querySelector('#mainMenu .menu-sheet').getBoundingClientRect().height<=innerHeight
      };
    }));
  }
  ok(layouts.every(x=>x.titleVisible&&x.actionsVisible&&x.menuFits),
     'адаптация portrait, compact portrait и landscape',JSON.stringify(layouts));
  // Проверяем игровую раскладку на обычном портретном экране телефона.
  await page.setViewportSize({width:390,height:844});
  await page.waitForTimeout(80);
  // Для теста внутренней прокрутки ограничиваем панель: на высоком телефоне
  // её содержимое может целиком помещаться, и естественного overflow нет.
  await page.evaluate(()=>document.getElementById('controlDock').style.setProperty('max-height','180px','important'));
  await page.evaluate(()=>{
    document.getElementById('mainMenu')?.classList.remove('on');
    document.body.classList.remove('menu-open');
    if(window.VG?.start) window.VG.start({campaign:false,profile:'hobby'});
  });
  await page.waitForTimeout(180);
  const gameLayout=await page.evaluate(()=>{
    const top=document.getElementById('top');
    const tabs=top.querySelector('.tabs');
    const tabButtons=[...tabs.querySelectorAll('button')];
    const tabRects=tabButtons.map(b=>b.getBoundingClientRect());
    const dock=document.getElementById('controlDock');
    const grip=document.getElementById('dockGrip');
    const viewToggle=document.getElementById('dockViewToggle');
    const frontButton=document.querySelector('#camBar [data-view="front"]');
    const speeds=top.querySelector('.speeds');
    return {
      topHeight:top.getBoundingClientRect().height,
      navHorizontal:tabRects.every((r,i)=>i===0||r.left>=tabRects[i-1].right-1),
      navVisible:tabRects.every(r=>r.top>=0&&r.bottom<=innerHeight),
      speedsOneRow:[...speeds.children].filter(x=>getComputedStyle(x).display!=='none')
        .every((r,i,a)=>i===0||Math.abs(r.getBoundingClientRect().top-a[i-1].getBoundingClientRect().top)<2),
      dockOrientation:dock.dataset.orientation,
      dockHeight:dock.clientHeight,
      dockScrollHeight:dock.scrollHeight,
      dockOverflow:getComputedStyle(dock).overflowY,
      gripVisible:grip.getBoundingClientRect().top>=dock.getBoundingClientRect().top &&
        grip.getBoundingClientRect().bottom<=dock.getBoundingClientRect().bottom,
      gripPointer:getComputedStyle(grip).pointerEvents,
      viewToggleVisible:viewToggle.getBoundingClientRect().width>0,
      frontRemoved:!frontButton,
      dockWithinPortrait:dock.getBoundingClientRect().top>=top.getBoundingClientRect().bottom && dock.getBoundingClientRect().bottom<=innerHeight-50
    };
  });
  const soundPlacement=await page.evaluate(()=>{
    const top=document.querySelector('#top');
    return {
      topToggle:!!top.querySelector('#btnSoundToggle'),
      topSettings:!!top.querySelector('#btnSoundSettings'),
      settingsCard:!!document.querySelector('#mainSettings #mainSoundCard'),
      menuControls:!!document.querySelector('#mainMenu .menu-sound-controls')
    };
  });
  ok(!soundPlacement.topToggle&&!soundPlacement.topSettings&&!soundPlacement.menuControls&&soundPlacement.settingsCard,
     'звук доступен только в настройках, без дублей на игровом экране и главном меню');
  ok(gameLayout.topHeight<120,'мобильная шапка компактна',gameLayout.topHeight+' px');
  ok(gameLayout.navHorizontal&&gameLayout.navVisible,'навигация расположена горизонтально');
  ok(gameLayout.speedsOneRow,'скорости собраны в одну строку');
  ok(gameLayout.dockOrientation==='vertical','вертикальная панель выбрана при первом мобильном запуске');
  ok(gameLayout.dockOverflow==='auto'||gameLayout.dockOverflow==='scroll',
     'инструментальная панель имеет собственную прокрутку',gameLayout.dockOverflow);
  ok(gameLayout.dockScrollHeight>gameLayout.dockHeight,
     'длинная панель прокручивается внутри себя',gameLayout.dockScrollHeight+' / '+gameLayout.dockHeight);
  ok(gameLayout.gripVisible&&gameLayout.gripPointer!=='none',
     'ручка перемещения остаётся доступной',gameLayout.gripPointer);
  ok(gameLayout.viewToggleVisible,'режимы вида скрыты за отдельной пиктограммой');
  ok(gameLayout.frontRemoved,'фронтальный вид полностью удалён из интерфейса');
  ok(gameLayout.dockWithinPortrait,'панель инструментов размещена в портретной области экрана');
  const dockScroll=await page.evaluate(()=>{
    const dock=document.getElementById('controlDock');
    const before=dock.scrollTop;
    dock.scrollTop=Math.min(60,dock.scrollHeight-dock.clientHeight);
    return {moved:dock.scrollTop>before,overflow:dock.scrollHeight>dock.clientHeight};
  });
  ok(dockScroll.overflow&&dockScroll.moved,'внутренняя прокрутка инструментов работает',JSON.stringify(dockScroll));
  const dragWorks=await page.evaluate(()=>{
    const dock=document.getElementById('controlDock'),grip=document.getElementById('dockGrip');
    dock.scrollTop=0;
    const before=dock.getBoundingClientRect(),g=grip.getBoundingClientRect();
    const x=g.left+g.width/2,y=g.top+g.height/2;
    grip.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerId:71,pointerType:'mouse',isPrimary:true,button:0,clientX:x,clientY:y}));
    document.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,pointerId:71,pointerType:'mouse',isPrimary:true,clientX:x+24,clientY:y+32}));
    document.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,pointerId:71,pointerType:'mouse',isPrimary:true,button:0,clientX:x+24,clientY:y+32}));
    const after=dock.getBoundingClientRect();
    return {moved:Math.abs(after.left-before.left)>8||Math.abs(after.top-before.top)>8,bottomAuto:getComputedStyle(dock).bottom==='auto',gripVisible:g.width>0&&g.height>0};
  });
  ok(dragWorks.moved&&dragWorks.bottomAuto&&dragWorks.gripVisible,'панель действительно перемещается за ручку, без CSS-якоря снизу',JSON.stringify(dragWorks));

  const viewToggleWorks=await page.evaluate(()=>{
    const dock=document.getElementById('controlDock'),toggle=document.getElementById('dockViewToggle');
    toggle.click(); const opened=dock.classList.contains('camera-views-expanded')&&toggle.getAttribute('aria-expanded')==='true';
    toggle.click(); const closed=!dock.classList.contains('camera-views-expanded')&&toggle.getAttribute('aria-expanded')==='false';
    return opened&&closed;
  });
  ok(viewToggleWorks,'пиктограмма режимов вида открывает и закрывает список');

  ok(errors.length===0,'нет ошибок JavaScript',errors.join(' | ')||'чисто');

  await browser.close();
  console.log(fails?'\nПРОВАЛЕНО: '+fails:'\nПрокрутка главного меню работает');
  process.exit(fails?1:0);
})();
