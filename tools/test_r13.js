// Раунд 13 — переносы из ветки stabilization, всё в браузере (Playwright):
// 1) главное меню с режимами и мини-настройками;
// 2) обучение подсвечивает цель и идёт в темпе игрока, CO₂-шаг не застревает;
// 3) «Риски»: у алерта есть разбор «почему / чем грозит / что сделать», он не схлопывается;
// 4) в кампании скорость ограничена 64×, в свободной игре 480× на месте;
// 5) «Параметры» разложены по вкладкам, выбор запоминается.
const { launch } = require('./browser');

let fails = 0;
const ok = (c, m, extra)=>{ if (!c) fails++; console.log((c?'✅ ':'❌ ')+m+(extra!==undefined?' — '+extra:'')); };

(async ()=>{
  const b = await launch();
  const page = await b.newPage({ viewport:{width:1440, height:1000} });
  const errs = [];
  page.on('pageerror', e=>errs.push('PAGEERROR: '+e.message));
  page.on('console', m=>{ if (m.type()==='error') errs.push('CONSOLE: '+m.text()); });
  await page.goto('http://localhost:8080/index.html?r13='+Date.now(), { waitUntil:'domcontentloaded' });
  await page.waitForTimeout(700);

  /* ---------- 1. главное меню ---------- */
  const menu = await page.evaluate(()=>{
    const m = document.getElementById('mainMenu');
    return {
      on: m.classList.contains('on'),
      start: document.getElementById('start').classList.contains('on'),
      btns: ['menuTraining','menuCampaign','menuFree','menuContinue','menuSettings'].filter(id=>!!document.getElementById(id)),
      contHidden: document.getElementById('menuContinue').hidden,
      zMenu: +getComputedStyle(m).zIndex || 0
    };
  });
  ok(menu.on, 'при загрузке открыто главное меню');
  ok(!menu.start, 'старт-форма под меню не висит поверх');
  ok(menu.btns.length === 5, 'в меню пять кнопок: обучение, кампания, свободная, продолжить, настройки', menu.btns.join(', '));
  ok(menu.contHidden, 'без сохранения «Продолжить» скрыта');

  const train = await page.evaluate(()=>{
    document.getElementById('menuTraining').click();
    return { menu: document.getElementById('mainMenu').classList.contains('on'),
             start: document.getElementById('start').classList.contains('on'),
             prof: pending.profile, diff: pending.difficulty, camp: pending.campaign };
  });
  ok(!train.menu && train.start, 'режим «Обучение» закрывает меню и открывает старт-форму');
  ok(train.prof === 'balcony' && train.diff === 'easy' && train.camp === false,
     'обучение предзаполняет балкон и лёгкую сложность', `${train.prof}/${train.diff}`);

  const camp = await page.evaluate(()=>{
    VG.menu(true);
    document.getElementById('menuCampaign').click();
    return { camp: pending.campaign, prof: pending.profile, start: document.getElementById('start').classList.contains('on') };
  });
  ok(camp.camp === true && camp.prof === 'balcony' && camp.start, 'режим «Кампания» включает сюжет и балкон');

  const mini = await page.evaluate(()=>{
    VG.menu(true);
    document.getElementById('menuSettings').click();
    const box = document.getElementById('mainSettings');
    const open = box.classList.contains('on');
    const before = camInvertY;
    document.getElementById('menuCamInvert').click();
    const after = camInvertY;
    const label = document.getElementById('menuCamInvert').textContent;
    document.getElementById('mainSettingsClose').click();
    const closed = !document.getElementById('mainSettings').classList.contains('on');
    // вернуть как было
    if (after !== before) setCamInvertY(before);
    return { open, before, after, label, closed,
             cur: !!document.getElementById('menuCurrency'), snd: !!document.getElementById('menuSound') };
  });
  ok(mini.open, 'из меню открываются мини-настройки');
  ok(mini.cur && mini.snd && mini.after !== mini.before, 'в мини-настройках есть валюта, звук и переключение наклона камеры', mini.label);
  ok(mini.closed, 'мини-настройки закрываются');

  /* ---------- 2. обучение: подсветка цели и темп игрока ---------- */
  const tut = await page.evaluate(async ()=>{
    VG.menu(false);
    Object.assign(pending, {campaign:false, profile:'balcony', crop:'tomato', difficulty:'easy'});
    document.getElementById('startBtn').click();
    await new Promise(r=>setTimeout(r, 400));
    const first = { step:tutorStep, target:!!document.querySelector('.tutor-target'),
                    targetId:(document.querySelector('.tutor-target')||{}).id };
    // шаг 1 выполнен — камера покрутилась
    tutorFlags.cam = true; tutorTick();
    const second = { step:tutorStep, targetId:(document.querySelector('.tutor-target')||{}).id };
    // «шестой день» больше не закрывает обучение
    world.day = 9; tutorTick();
    const late = { done:tutorDone, on:document.getElementById('tutor').classList.contains('on') };
    // клапана CO₂ на балконе нет — шаг про CO₂ не должен висеть
    const co2Step = TUTOR.findIndex(t=>/CO₂/.test(t.text));
    const co2Done = co2Step >= 0 ? TUTOR[co2Step].done() : null;
    return { first, second, late, co2Step, co2Done, hasCo2: world.has.co2 };
  });
  ok(tut.first.target, 'на шаге обучения есть подсвеченная цель', tut.first.targetId || '(класс .tutor-target)');
  ok(tut.second.step === 1 && tut.second.targetId && tut.second.targetId !== tut.first.targetId,
     'шаг меняется по факту действия и подсветка переезжает', `шаг 2 → ${tut.second.targetId}`);
  ok(!tut.late.done && tut.late.on, 'на 9-й день обучение ещё живо (идёт в темпе игрока)');
  ok(tut.co2Step >= 0 && tut.co2Done === true, 'шаг про CO₂ не застревает без клапана', `hasCo2=${tut.hasCo2}`);

  /* ---------- 3. риски с разбором ---------- */
  const risks = await page.evaluate(async ()=>{
    VG.menu(false);
    VG.start({profile:'hobby', crop:'cherry'});
    world.moist = 18; world.equip.heater.ok = false; renderAll();
    const list = [...document.querySelectorAll('#alerts .alert')];
    const first = list[0];
    const det = first.querySelector('details');
    const rows = det ? [...det.querySelectorAll('.why b')].map(x=>x.textContent.trim()) : [];
    det.open = true; det.dispatchEvent(new Event('toggle'));
    await new Promise(r=>setTimeout(r, 500));    // панель перерисовывается по ходу игры
    const again = document.querySelector('#alerts .alert details');
    const keptOpen = !!(again && again.open);
    const expanded = document.querySelector('[data-p="risks"]').offsetHeight;
    document.body.classList.remove('risk-open');
    return { n:list.length, sev:first.className, rows, keptOpen, expanded,
             text:(first.textContent||'').slice(0,40) };
  });
  ok(risks.n >= 2, 'панель «Риски» показывает алерты', `${risks.n} шт.`);
  ok(/alert bad/.test(risks.sev), 'критичный риск идёт первым, а не в конце', risks.sev);
  ok(risks.rows.length === 3 && /Почему/.test(risks.rows[0]) && /Чем грозит/.test(risks.rows[1]) && /Что сделать/.test(risks.rows[2]),
     'в разборе три части: почему, чем грозит, что сделать', risks.rows.join(' / '));
  ok(risks.keptOpen, 'раскрытый разбор не схлопывается при перерисовке панели');
  ok(risks.expanded > 200, 'раскрытый разбор получает место (панель растягивается)', `${risks.expanded} px`);

  /* ---------- 4. скорость: кампания 64×, свободная игра без ограничений ---------- */
  const speed = await page.evaluate(async ()=>{
    const turbo = document.querySelector('.spd[data-s="480"]');
    VG.menu(false);
    Object.assign(pending, {campaign:true, profile:'balcony', crop:'tomato', difficulty:'normal'});
    document.getElementById('startBtn').click();
    await new Promise(r=>setTimeout(r, 300));
    speed = 480; renderAll();
    const inCamp = { hidden: turbo.hidden, speed, tip: document.querySelector('.spd[data-s="64"]').title };
    VG.start({campaign:false, profile:'farm', crop:'tomato'});
    await new Promise(r=>setTimeout(r, 200));
    renderAll();
    const free = { hidden: turbo.hidden, speed };
    return { inCamp, free, camp: !!world.camp };
  });
  ok(speed.inCamp.hidden, 'в кампании кнопка 480× скрыта');
  ok(speed.inCamp.speed === 64, 'в кампании скорость сброшена до 64×', `speed=${speed.inCamp.speed}`);
  ok(/64/.test(speed.inCamp.tip), 'подсказка на 64× объясняет лимит кампании', speed.inCamp.tip);
  ok(!speed.free.hidden, 'в свободной игре 480× снова доступна');

  /* ---------- 5. вкладки в «Параметрах» ---------- */
  const tabs = await page.evaluate(()=>{
    setPage('settings'); renderAll();
    const btns = [...document.querySelectorAll('[data-settings-tab]')].map(b=>b.dataset.settingsTab);
    const secs = [...document.querySelectorAll('[data-settings-section]')];
    const visible = secs.filter(s=>!s.hidden).map(s=>s.dataset.settingsSection);
    settingsTab('view');
    const afterView = { vis: secs.filter(s=>!s.hidden).map(s=>s.dataset.settingsSection),
                        cam: !!document.getElementById('btnCamInv'),
                        camVisible: (()=>{ const e=document.getElementById('btnCamInv');
                          if (!e) return false; const r=e.getBoundingClientRect(); return r.width>0 && r.height>0; })() };
    renderAll();                                    // перерисовка не должна сбрасывать вкладку
    const afterRerender = secs.filter ? [...document.querySelectorAll('[data-settings-section]')]
        .filter(s=>!s.hidden).map(s=>s.dataset.settingsSection) : [];
    const stored = localStorage.getItem('vgSetTab');
    // карточки не должны дублироваться
    const titles = [...document.querySelectorAll('#settingsPanels .card .h b')].map(x=>x.textContent.trim());
    const dup = titles.filter((t,i)=>titles.indexOf(t)!==i);
    settingsTab('climate');
    return { btns, visible, afterView, afterRerender, stored, dup, cards: titles.length };
  });
  ok(tabs.btns.length === 6, 'в «Параметрах» шесть вкладок', tabs.btns.join(', '));
  ok(tabs.visible.length === 1, 'показывается только выбранная группа карточек', tabs.visible.join(', '));
  ok(tabs.afterView.vis.length === 1 && tabs.afterView.vis[0] === 'view' && tabs.afterView.camVisible,
     'вкладка «Звук и вид» показывает свою группу, камера видна');
  ok(tabs.afterRerender.length === 1 && tabs.afterRerender[0] === 'view', 'перерисовка страницы не сбрасывает вкладку');
  ok(tabs.stored === 'view', 'выбранная вкладка запоминается', `vgSetTab=${tabs.stored}`);
  ok(tabs.dup.length === 0 && tabs.cards >= 14, 'карточки не дублируются', `${tabs.cards} карточек`);

  ok(errs.length === 0, 'ошибок в консоли нет', errs.join(' | ') || 'чисто');
  console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : '\nМеню, обучение, риски, скорость и вкладки в порядке');
  await b.close();
  process.exit(fails ? 1 : 0);
})();
