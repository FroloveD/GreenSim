// Раунд 20: догоняющие письма, перенос кампании между сезонами, категория
// «Кампания» в журнале, отклик на выбор, повторный показ вступления/письма,
// сброс вида панелей, карточка решений и цена выбора по масштабу главы.
const { launch } = require('./browser');

let fails = 0;
const ok = (c, m, extra)=>{ if (!c) fails++; console.log((c?'✅ ':'❌ ')+m+(extra!==undefined?' — '+extra:'')); };

(async ()=>{
  const b = await launch();
  const page = await b.newPage({ viewport:{width:1440, height:1000} });
  const errs = [];
  page.on('pageerror', e=>errs.push('PAGEERROR: '+e.message));
  page.on('console', m=>{ if (m.type()==='error') errs.push('CONSOLE: '+m.text()); });

  await page.goto('http://localhost:8080/index.html?r20'+Date.now(), { waitUntil:'domcontentloaded' });
  await page.waitForTimeout(600);

  /* ---------- 1. догоняющие письма ---------- */
  const chase = await page.evaluate(()=>{
    VG.start({campaign:true, profile:'balcony', crop:'tomato'});
    const w = VG.world;
    const clean = ()=>{ w.mail.length = 0; w.camp.seen.length = 0; w.camp.story = {}; };

    // qualityTalk в ветке приходило только в главе 1 и на 18-й день
    clean(); w.camp.ch = 1; w.day = 10; w.camp.seen.push('gear1');
    VG.camp.tick();
    const inTime = VG.mail().some(m=>m.id==='qualityTalk');

    // игрок ушёл вперёд, не дождавшись: письмо должно догнать во второй главе
    clean(); w.camp.ch = 2; w.day = 18;
    VG.camp.tick();
    const late = VG.mail().some(m=>m.id==='qualityTalk');

    // требование «сначала письмо про снаряжение» не блокирует навсегда
    clean(); w.camp.ch = 3; w.day = 30;
    VG.camp.tick();
    const noGear = VG.mail().some(m=>m.id==='roomSupplier');

    // пропущенное письмо про кафе тоже догоняет
    clean(); w.camp.ch = 2; w.day = 9;
    VG.camp.tick();
    const cafeLate = VG.mail().some(m=>m.id==='cafeTrial');
    return {inTime, late, noGear, cafeLate};
  });
  ok(chase.inTime === false, 'на 10-й день письма про качество ещё нет (условие по дню)');
  ok(chase.late === true, 'пропущенное письмо догоняет игрока в следующей главе');
  ok(chase.noGear === true, 'письмо не блокируется навсегда отсутствующим письмом про снаряжение');
  ok(chase.cafeLate === true, 'письмо про кафе догоняет, если его пропустили на балконе');

  // цепочка после догоняющей доставки работает
  const chain = await page.evaluate(()=>{
    const w = VG.world;
    w.camp.ch = 2; w.day = 20; w.money = 1000; w.camp.seen.length = 0; w.mail.length = 0;
    w.camp.story = {};
    VG.camp.tick();
    VG.answer('cafeTrial', 0);            // тестовая поставка
    VG.camp.tick();
    VG.answer('qualityTalk', 0);          // контроль партии
    w.mail.length = 0;
    VG.camp.tick();
    return {cafeReturn: VG.mail().some(m=>m.id==='cafeReturn'), rep: w.rep};
  });
  ok(chain.cafeReturn === true, 'после догоняющих писем ветка про кафе продолжается', 'репутация '+chain.rep);

  /* ---------- 2. цена выбора зависит от главы ---------- */
  const cost = await page.evaluate(()=>{
    const w = VG.world;
    const out = [];
    for (let ch = 0; ch < 4; ch++){ w.camp.ch = ch; out.push({ch, c45:VG.camp.cost(45), c250:VG.camp.cost(250)}); }
    w.camp.ch = 3; w.money = 5000; w.mail.length = 0; w.camp.seen.length = 0; w.camp.story = {};
    w.day = 8; VG.camp.tick();
    const label = (VG.mail().find(m=>m.id==='cafeTrial')||{opts:[]}).opts[0].label;
    const before = w.money;
    VG.answer('cafeTrial', 0);
    return {out, label, spent: before - w.money};
  });
  ok(cost.out[0].c45 === 45 && cost.out[3].c45 === 180, 'цена 45 € растёт по главам: 45 → 180',
     cost.out.map(o=>o.ch+':'+o.c45).join(' '));
  ok(cost.out[3].c250 === 1000, 'цена 250 € в «Сети» — 1000 €', String(cost.out[3].c250));
  ok(/\(−180 €\)/.test(cost.label), 'в заголовке варианта стоит цена текущей главы', cost.label);
  ok(cost.spent === 180, 'списывается цена главы, а не базовая', cost.spent);

  const poor = await page.evaluate(()=>{
    const w = VG.world;
    w.camp.ch = 3; w.money = 100; w.mail.length = 0; w.camp.seen.length = 0; w.camp.story = {};
    w.day = 8; w.log.length = 0; VG.camp.tick();
    VG.answer('cafeTrial', 0);
    return {money:w.money, cafe:w.camp.story.cafe, warn:w.log.some(l=>l.k==='warn')};
  });
  ok(poor.money === 100 && poor.cafe === false && poor.warn === true,
     'масштабированная цена тоже проверяется на нехватку денег');

  /* ---------- 3. категория «Кампания» ---------- */
  const cats = await page.evaluate(()=>{
    const w = VG.world;
    w.log.length = 0; w.logGate = {};
    w.camp.ch = 0; w.money = 1000; w.rep = 0; w.mail.length = 0; w.camp.seen.length = 0; w.camp.story = {};
    w.day = 8; VG.camp.tick();
    VG.answer('cafeTrial', 0);
    const list = w.log.map(l=>({cat:l.cat, m:l.m}));
    return {name: LOG_CATS.camp, filters: LOG_FILTERS.map(f=>f.k),
            camp: list.filter(l=>l.cat==='camp').map(l=>l.m),
            money: list.filter(l=>l.cat==='money').map(l=>l.m)};
  });
  ok(cats.name === 'Кампания', 'в журнале есть категория «Кампания»', cats.name);
  ok(cats.filters.includes('camp'), 'чип фильтра «Кампания» на месте', cats.filters.join(','));
  ok(cats.camp.some(m=>/Репутация \+4/.test(m)), 'решение о репутации попало в категорию «Кампания»');
  ok(cats.money.some(m=>/тестовая поставка/i.test(m)), 'трата осталась в категории «Деньги»');

  const chip = await page.evaluate(()=>{
    VG.render();
    const bar = document.querySelector('#log [data-logf="camp"]') || document.querySelector('[data-logf="camp"]');
    if (!bar) return {found:false};
    bar.click();
    const fresh = document.querySelector('[data-logf="camp"]');   // после клика панель перерисована
    return {found:true, active: !!fresh && fresh.classList.contains('on'),
            rows: document.querySelectorAll('#log [data-logf]').length};
  });
  ok(chip.found === true, 'чип «Кампания» есть в панели журнала');
  ok(chip.active === true, 'клик по чипу включает фильтр');

  /* ---------- 4. отклик на выбор ---------- */
  const toast = await page.evaluate(async ()=>{
    const w = VG.world;
    w.camp.ch = 0; w.money = 1000; w.rep = 0; w.mail.length = 0; w.camp.seen.length = 0; w.camp.story = {};
    w.day = 8; VG.camp.tick();
    openMail('cafeTrial');
    const btn = document.querySelector('#mailBox [data-answer="0"]');
    btn.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, button:0}));
    await new Promise(r=>setTimeout(r,60));
    return {text: document.getElementById('toast').textContent, on: document.getElementById('toast').classList.contains('on')};
  });
  ok(toast.on === true && /−45/.test(toast.text) && /репутация \+4/.test(toast.text),
     'после ответа видно, сколько стоило и что стало с репутацией', toast.text);

  /* ---------- 5. карточка решений ---------- */
  const zoom = await page.evaluate(()=>{
    VG.render();
    panelZoom('mail');
    const body = document.getElementById('zoomBody').textContent;
    const open = document.getElementById('panelZoom').classList.contains('on');
    const dec = VG.camp.decisions();
    return {open, hasTitle:/Решения кампании/.test(body), body: body.replace(/\s+/g,' ').slice(0,160),
            dec: dec.map(d=>d.name+': '+d.text)};
  });
  ok(zoom.open === true && zoom.hasTitle === true, 'у почты есть карточка «Решения кампании»');
  ok(zoom.dec.some(d=>/Кафе/.test(d)), 'в решениях видно выбор про кафе', zoom.dec.join(' | '));

  /* ---------- 6. перенос кампании в новый сезон ---------- */
  const carry = await page.evaluate(()=>{
    const w = VG.world;
    w.camp.story = {cafe:true, quality:true, cafeContract:false};
    w.rep = 38; w.missionsDone = 10; w.harvestedKg = 400;
    const snap = carrySnapshot(w);
    const fresh = makeWorld({profile:'balcony', crop:'tomato', campaign:true, seed:7});
    applyCarry(fresh, snap);
    return {snapRep: snap.rep, snapStory: snap.camp.story, rep: fresh.rep, repF: +fresh.repF.toFixed(3),
            story: fresh.camp.story, ch: fresh.camp.ch};
  });
  ok(carry.snapStory && carry.snapStory.cafe === true, 'снимок сезона несёт решения кампании');
  ok(carry.story.cafe === true && carry.story.quality === true && carry.story.cafeContract === false,
     'в новом сезоне решения на месте', JSON.stringify(carry.story));
  ok(carry.snapRep === 40 && carry.rep === 40, 'репутация переносится зажатой ±40', carry.snapRep);
  ok(carry.repF === 1.06, 'множитель цены остаётся в потолке +6 %', String(carry.repF));

  const noJump = await page.evaluate(()=>{
    const w = VG.world;
    w.rep = 40; w.log.length = 0;
    const d = VG.camp.rep(4, 'тест');
    return {d, rep:w.rep, bad: w.log.some(l=>/Репутация −/.test(l.m))};
  });
  ok(noJump.d === 0 && noJump.bad === false, 'на верхней границе нет ложного «минуса» в журнале');

  /* ---------- 7. настройки: показать снова и сбросить панели ---------- */
  const intro = await page.evaluate(()=>{
    VG.menu(true);
    document.getElementById('menuSettings').click();
    const btn = document.getElementById('menuIntroAgain');
    btn.click();
    const shown = VG.intro.visible();
    VG.intro.hide(false);
    return {exists: !!btn, shown};
  });
  ok(intro.exists === true, 'в настройках есть кнопка «Показать вступление»');
  ok(intro.shown === true, 'кнопка действительно показывает вступление');

  const pro = await page.evaluate(()=>{
    VG.menu(true);
    document.getElementById('menuSettings').click();
    document.getElementById('menuPrologueAgain').click();
    const shown = VG.prologue.visible();
    VG.prologue.hide(false);
    return shown;
  });
  ok(pro === true, 'кнопка «Показать письмо Розы» открывает письмо');

  const reset = await page.evaluate(()=>{
    const climate = document.querySelector('[data-p=climate]');
    VG.panels.fold(climate, true);
    VG.panels.move(document.querySelector('[data-p=risks]'), -1);
    const before = {folded: climate.classList.contains('isFolded'), order: VG.panels.keys().left.join(',')};
    VG.menu(true);
    document.getElementById('menuSettings').click();
    document.getElementById('menuPanelsReset').click();
    const after = {folded: document.querySelector('[data-p=climate]').classList.contains('isFolded'),
                   order: VG.panels.keys().left.join(','),
                   prefs: VG.panels.prefs()};
    return {before, after};
  });
  ok(reset.before.folded === true && reset.after.folded === false, 'сброс разворачивает свёрнутые панели');
  ok(reset.after.order === 'climate,why,finance,risks', 'сброс возвращает заводской порядок', reset.after.order);
  ok(!reset.after.prefs.fold.climate, 'настройки панелей очищены');

  /* ---------- 8. старое не сломалось ---------- */
  const keep = await page.evaluate(()=>{
    const w = VG.world;
    const pack = {v:SAVE_VERSION, world:JSON.parse(serializeWorld(w)).world};
    delete pack.world.camp.story;
    const back = deserializeWorld(JSON.stringify(pack)).world;
    let render = true;
    try { VG.render(); } catch(e){ render = 'ошибка: '+e.message; }
    return {story: back.camp.story, letters: VG.camp.letters().length, render};
  });
  ok(keep.story && typeof keep.story === 'object' && !Array.isArray(keep.story), 'старый сейв без решений грузится');
  ok(keep.letters === 20, 'писем по-прежнему 20', String(keep.letters));
  ok(keep.render === true, 'перерисовка проходит без ошибок');
  ok(errs.length === 0, 'в консоли нет ошибок', errs.slice(0,3).join(' | '));

  console.log('\n' + (fails ? '❌ провалов: '+fails : '✅ все проверки прошли'));
  await b.close();
  process.exit(fails ? 1 : 0);
})();
