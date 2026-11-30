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
  // Игровая мобильная навигация проверяется отдельным тестом; здесь важно,
  // чтобы нижняя игровая панель не перекрывала главное меню.
  const menuNav=await page.evaluate(()=>{
    const nav=document.getElementById('mobileNav');
    const area=document.querySelector('#mainMenu .menu-scroll-area');
    return {hidden:getComputedStyle(nav).display==='none',
      scrollAreaStillWorks:area.scrollHeight>area.clientHeight};
  });
  ok(menuNav.hidden,'нижняя игровая навигация скрыта поверх главного меню');
  ok(menuNav.scrollAreaStillWorks,'внутренняя прокрутка меню сохраняется');

  ok(errors.length===0,'нет ошибок JavaScript',errors.join(' | ')||'чисто');

  await browser.close();
  console.log(fails?'\nПРОВАЛЕНО: '+fails:'\nПрокрутка главного меню работает');
  process.exit(fails?1:0);
})();
