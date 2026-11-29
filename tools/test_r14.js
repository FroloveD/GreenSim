// Раунд 14: темп на старте, панель видов внизу и листание растений,
// обучение «интерфейс → режимы → параметры → покупки → урожай», пресеты
// рецептов и подгрузка авторских рецептов.
const { launch } = require('./browser');

let fails = 0;
const ok = (c, m, extra)=>{ if (!c) fails++; console.log((c?'✅ ':'❌ ')+m+(extra!==undefined?' — '+extra:'')); };

(async ()=>{
  const b = await launch();
  const page = await b.newPage({ viewport:{width:1440, height:1000} });
  const errs = [];
  page.on('pageerror', e=>errs.push('PAGEERROR: '+e.message));
  page.on('console', m=>{ if (m.type()==='error') errs.push('CONSOLE: '+m.text()); });

  const boot = async (q='')=>{
    await page.goto('http://localhost:8080/index.html?r14'+q+Date.now(), { waitUntil:'domcontentloaded' });
    await page.waitForTimeout(600);
  };
  await boot();
  await page.evaluate(()=>{ try{ localStorage.removeItem('vgSpeed'); localStorage.removeItem('vgRecipes'); }catch(e){} });
  await boot('a');
  await page.evaluate(()=>{ VG.menu(false); VG.start({profile:'hobby', crop:'tomato'}); });
  await page.waitForTimeout(500);

  /* ---------- 1. скорость: старт 4× и запоминание ---------- */
  const sp0 = await page.evaluate(()=>({
    speed, on:[...document.querySelectorAll('.spd.on')].map(x=>x.dataset.s),
    ls:localStorage.getItem('vgSpeed')
  }));
  ok(sp0.speed === 4 && sp0.on.join() === '4', 'сезон начинается на 4×', `speed=${sp0.speed}, подсвечено ${sp0.on.join()}`);
  ok(sp0.ls === null, 'без выбора игрока в хранилище ничего не пишется');

  const sp1 = await page.evaluate(async ()=>{
    document.querySelector('.spd[data-s="32"]').click();
    await new Promise(r=>setTimeout(r,150));
    return {speed, ls:localStorage.getItem('vgSpeed')};
  });
  ok(sp1.speed === 32 && sp1.ls === '32', 'выбранная скорость запоминается', `speed=${sp1.speed}, vgSpeed=${sp1.ls}`);

  await boot('b');
  const sp2 = await page.evaluate(async ()=>{
    VG.menu(false); VG.start({profile:'farm', crop:'tomato'});
    await new Promise(r=>setTimeout(r,300));
    return {speed, on:[...document.querySelectorAll('.spd.on')].map(x=>x.dataset.s)};
  });
  ok(sp2.speed === 32, 'новый сезон стартует с запомненной скорости', `speed=${sp2.speed}`);

  const sp3 = await page.evaluate(async ()=>{
    VG.menu(false);
    Object.assign(pending, {campaign:true, profile:'balcony', crop:'tomato', difficulty:'normal'});
    document.getElementById('startBtn').click();
    await new Promise(r=>setTimeout(r,400));
    speed = 480; renderAll();
    return {speed, hidden:document.querySelector('.spd[data-s="480"]').hidden, stored:localStorage.getItem('vgSpeed')};
  });
  ok(sp3.hidden && sp3.speed === 64, 'в кампании лимит 64× остаётся', `speed=${sp3.speed}`);
  ok(sp3.stored === '32', 'лимит кампании не стирает выбор игрока', `vgSpeed=${sp3.stored}`);

  /* ---------- 2. панель видов внизу ---------- */
  await boot('c');
  const geo = await page.evaluate(async ()=>{
    VG.menu(false); VG.start({profile:'farm', crop:'tomato'});
    await new Promise(r=>setTimeout(r,400));
    const rect = s => { const e=document.querySelector(s); const r=e.getBoundingClientRect(); return {y:Math.round(r.y), h:Math.round(r.height)}; };
    const cam = rect('#camBar'), quick = rect('.quickBar');
    // с раунда 22 действия и виды камеры стоят в одном ряду .bottomBar
    const inBar = !!document.querySelector('#center .bottomBar #camBar');
    const mid = o => o.y + o.h/2;
    return {cam, quick, below:Math.abs(mid(cam)-mid(quick)) < 24, oneRow:cam.h < 44,
            icons:document.querySelectorAll('#camBar button i').length, inBar,
            lastInCenter:document.querySelector('#center').lastElementChild.classList.contains('bottomBar')};
  });
  ok(geo.below, 'панель видов стоит в одной строке с кнопками действий',
     `камеры ${geo.cam.y}px, кнопки ${geo.quick.y}px`);
  ok(geo.oneRow && geo.lastInCenter && geo.inBar, 'действия и виды — последняя строка сцены, в один ряд',
     `камера ${geo.cam.h}px, общая строка`);
  ok(geo.icons >= 6, 'у кнопок видов есть компактные символы', `${geo.icons} шт.`);

  const cyc = await page.evaluate(async ()=>{
    const btn = document.querySelector('#camBar [data-view="plant"]');
    const n = world.plants.length;
    const labels = [], idx = [];
    for (let i=0; i<3; i++){
      btn.click();
      await new Promise(r=>setTimeout(r,350));
      labels.push(document.getElementById('camPlantLabel').textContent);
      idx.push(cam.plant);
    }
    // добегаем до конца и проверяем переход через край
    for (let i=0;i<n-3;i++) btn.click();
    await new Promise(r=>setTimeout(r,250));
    const atEnd = cam.plant;
    btn.click();
    await new Promise(r=>setTimeout(r,250));
    return {labels, idx, atEnd, wrapped:cam.plant, n, mode:cam.mode};
  });
  ok(cyc.idx.join() === '0,1,2', '«Растение» листает кусты по порядку', cyc.idx.join(' → '));
  ok(/Растение 2\/\d/.test(cyc.labels[1]), 'на кнопке видно, какое растение в кадре', cyc.labels.join(' | '));
  ok(cyc.atEnd === cyc.n-1 && cyc.wrapped === 0, 'после последнего куста камера возвращается к первому',
     `${cyc.atEnd} → ${cyc.wrapped} из ${cyc.n}`);

  /* ---------- 3. обучение: порядок и подсветка ---------- */
  await boot('d');
  await page.evaluate(()=>{ document.getElementById('menuTraining').click(); document.getElementById('startBtn').click(); });
  await page.waitForTimeout(700);
  const order = await page.evaluate(()=>({ n:TUTOR.length, texts:TUTOR.map(t=>t.text) }));
  ok(order.n === 13, 'в обучении 13 шагов', String(order.n));
  const want = [
    ['сцен', 0], ['вид', 1], ['Магазин', 2], ['Параметры', 3], ['вклад', 4], ['CO₂', 5],
    ['скорост', 6], ['термометр', 7], ['ловушки', 8], ['Полить', 9], ['Собрать урожай', 10],
    ['Продать всё', 11], ['Прогноз', 12]
  ];
  const wrong = want.filter(([w,i])=>!order.texts[i].toLowerCase().includes(w.toLowerCase()));
  ok(wrong.length === 0, 'порядок: интерфейс → режимы → параметры → покупки → урожай',
     wrong.length ? 'не там: '+wrong.map(x=>x[1]).join(',') : order.texts.map(t=>t.split(/[:,—]/)[0].slice(0,12)).join(' → '));
  ok(/LED-лента/.test(order.texts[8]) && /не обязательна/.test(order.texts[8]),
     'про LED-ленту сказано, что она не обязательна', order.texts[8].slice(0,60)+'…');
  ok(/28/.test(order.texts[7]) && /45/.test(order.texts[8]), 'в шагах покупок стоят реальные цены 28 € и 45 €');

  const tutFlow = await page.evaluate(async ()=>{
    const out = [];
    const snap = ()=> out.push({step:tutorStep+1, target:(document.querySelector('.tutor-target')||{}).id
        || (document.querySelector('.tutor-target')||{}).className,
        low:document.getElementById('tutor').classList.contains('tutor-low')});
    snap();
    tutorMark('cam'); snap();
    document.querySelector('#camBar [data-view="front"]').click(); await new Promise(r=>setTimeout(r,250)); snap();
    document.querySelector('.tabs button[data-tab="shop"]').click(); await new Promise(r=>setTimeout(r,250)); snap();
    document.querySelector('.tabs button[data-tab="settings"]').click(); await new Promise(r=>setTimeout(r,250)); snap();
    document.querySelector('[data-settings-tab="feed"]').click(); await new Promise(r=>setTimeout(r,150)); snap();
    document.querySelector('.spd[data-s="16"]').click(); await new Promise(r=>setTimeout(r,250)); snap();
    // магазин: шаг про термометр подсвечивает именно карточку товара
    setPage('shop');
    await new Promise(r=>setTimeout(r,300));
    const card = document.querySelector('[data-buy="thermo"]');
    const hl = card ? card.closest('.card').classList.contains('tutor-target') : false;
    return {out, hl, stepThere:tutorStep, page};
  });
  ok(tutFlow.out[1].step === 2 && tutFlow.out[1].target === 'camBar', 'шаг 2 подсвечивает панель видов', tutFlow.out[1].target);
  ok(tutFlow.out[2].step === 3, 'нажатие кнопки вида закрывает шаг камер');
  ok(tutFlow.out[3].step === 4 && tutFlow.out[3].low, 'на магазине подсказка уходит вниз, шаг просит «Параметры»', `low=${tutFlow.out[3].low}`);
  ok(tutFlow.out[4].step === 5, 'открытие «Параметров» закрывает шаг про режимы');
  ok(tutFlow.out[5].step === 7, 'после вкладки «Питание» закрывается и шаг CO₂ (на балконе клапана нет)', `шаг ${tutFlow.out[5].step}`);
  ok(tutFlow.out[6].step === 8, 'выбор скорости закрывает шаг про темп времени', `шаг ${tutFlow.out[6].step}`);
  ok(tutFlow.hl, 'в магазине подсвечена карточка нужной покупки (термометр)');

  const tutBuy = await page.evaluate(async ()=>{
    document.querySelector('[data-buy="thermo"]').click();
    await new Promise(r=>setTimeout(r,500));
    const afterThermo = {has:world.has.alarm, step:tutorStep};
    document.querySelector('[data-buy="sticky"]').click();
    await new Promise(r=>setTimeout(r,500));
    return {afterThermo, hasSticky:world.has.sticky, step:tutorStep};
  });
  ok(tutBuy.afterThermo.has && tutBuy.afterThermo.step >= 8, 'после термометра обучение идёт к ловушкам', `шаг ${tutBuy.afterThermo.step}`);
  ok(tutBuy.hasSticky && tutBuy.step >= 9, 'после ловушек обучение идёт к поливу', `шаг ${tutBuy.step}`);

  const tutSkip = await page.evaluate(async ()=>{
    // новая игра: оборудование уже стоит — шаги покупок не должны требовать его снова
    VG.menu(false);
    VG.start({profile:'hobby', crop:'tomato'});
    await new Promise(r=>setTimeout(r,350));
    world.has.alarm = true; world.has.sticky = true; world.ctrl.co2Set = 800;
    for (const k of ['cam','camBtn','shop','settings','settingsTab','speed']) tutorMark(k);
    await new Promise(r=>setTimeout(r,200));
    return {step:tutorStep, done:tutorDone, texts:TUTOR.slice(tutorStep).map(t=>t.text.slice(0,20))};
  });
  ok(tutSkip.step >= 9, 'если вещи уже куплены, шаги покупок пропускаются сами', `шаг ${tutSkip.step+1}`);

  const tutFinish = await page.evaluate(async ()=>{
    // добиваем оставшиеся шаги действиями
    world.moist = 20; water(world); renderAll();
    await new Promise(r=>setTimeout(r,200));
    const afterWater = tutorStep;
    world.plants.forEach(p=>p.fruits.forEach(f=>{ f.mass = 999; f.ripe = true; }));
    document.getElementById('btnHarvest').click();
    await new Promise(r=>setTimeout(r,400));
    const afterHarvest = tutorStep;
    const soldBefore = world.soldKg || 0;
    // кнопки склада навешены через press() — они слушают pointerdown, а не click
    const sell = document.getElementById('btnSellAll');
    if (sell) sell.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, button:0}));
    await new Promise(r=>setTimeout(r,400));
    tutorMark('pred');
    await new Promise(r=>setTimeout(r,300));
    return {afterWater, afterHarvest, soldBefore, soldAfter:world.soldKg||0,
            done:tutorDone, on:document.getElementById('tutor').classList.contains('on')};
  });
  ok(tutFinish.afterWater >= 10, 'полив закрывает свой шаг', `шаг ${tutFinish.afterWater+1}`);
  ok(tutFinish.afterHarvest >= 11, 'сбор закрывает свой шаг', `шаг ${tutFinish.afterHarvest+1}`);
  ok(tutFinish.soldAfter > 0.5, '«Продать всё» на складе доводит шаг продажи', `${Math.round(tutFinish.soldAfter)} кг`);
  ok(tutFinish.done && !tutFinish.on, 'обучение заканчивается после продажи и прогноза');

  /* ---------- 4. пресеты рецептов и свои рецепты ---------- */
  await boot('e');
  const rec = await page.evaluate(async ()=>{
    VG.menu(false); VG.start({profile:'farm', crop:'tomato'});
    await new Promise(r=>setTimeout(r,300));
    const out = {presets:RECIPE_PRESETS.map(p=>p.id), list:[]};
    for (const id of ['std','veg','fruit','cal','soft','hard']){
      world.ctrl.recipe = id;
      const R = stageRecipe(world);
      out.list.push([id, R.ec.map(x=>+x.toFixed(1)).join('–'), R.ph.map(x=>+x.toFixed(1)).join('–')]);
    }
    // неизвестный id → стандартный
    world.ctrl.recipe = 'nope';
    out.fallback = recipePreset(world).id;
    world.ctrl.recipe = 'soft';
    setPage('settings'); VG.settingsTab('feed'); renderAll();
    document.getElementById('btnRecipeApply').click();
    await new Promise(r=>setTimeout(r,200));
    out.applied = {recipe:world.ctrl.recipe, ec:world.ctrl.ecSet, ph:world.ctrl.phSet};
    out.options = [...document.querySelectorAll('#recipeSel option')].map(o=>o.value);
    return out;
  });
  ok(rec.presets.length === 6, 'встроенных пресетов шесть', rec.presets.join(', '));
  const ec = Object.fromEntries(rec.list.map(r=>[r[0], r[1]]));
  ok(ec.soft.split('–')[0] < ec.std.split('–')[0], '«Мягкий» опускает EC ниже фазы', `мягкий ${ec.soft}, стандарт ${ec.std}`);
  ok(ec.hard.split('–')[1] > ec.std.split('–')[1], '«Интенсивный» поднимает EC выше фазы', `интенсивный ${ec.hard}, стандарт ${ec.std}`);
  ok(rec.list.find(r=>r[0]==='cal')[2].startsWith('5.4'), '«Кальциевый» опускает pH под кальций', rec.list.find(r=>r[0]==='cal')[2]);
  ok(rec.fallback === 'std', 'неизвестный рецепт откатывается к стандартному');
  ok(rec.applied.recipe === 'soft' && Math.abs(rec.applied.ec - 1.5) < 0.11,
     'кнопка «поставить» берёт середину коридора пресета и не сбрасывает его',
     `EC ${rec.applied.ec}, pH ${rec.applied.ph}, рецепт ${rec.applied.recipe}`);
  ok(rec.options.length === 6, 'в списке все шесть пресетов', rec.options.join(','));

  const own = await page.evaluate(async ()=>{
    const out = {};
    document.getElementById('recOwn').open = true;
    // строка
    document.getElementById('recInput').value = 'Мой томат | EC 2,2-2,6 | pH 5.6-5.9 | больше калия';
    document.getElementById('recAdd').click();
    await new Promise(r=>setTimeout(r,250));
    const r1 = world.recipes[0];
    out.line = {name:r1 && r1.name, ec:r1 && r1.ec, ph:r1 && r1.ph, note:r1 && r1.note,
                selected:world.ctrl.recipe === (r1 && r1.id),
                corridor:(()=>{ const R=stageRecipe(world); return [+R.ec[0].toFixed(1), +R.ec[1].toFixed(1)]; })(),
                ls:JSON.parse(localStorage.getItem('vgRecipes')||'[]').length};
    // JSON
    document.getElementById('recOwn').open = true;
    document.getElementById('recInput').value = '{"name":"Огуречный","ec":[2.0,2.4],"ph":[5.7,6.0]}';
    document.getElementById('recAdd').click();
    await new Promise(r=>setTimeout(r,250));
    out.json = {count:world.recipes.length, name:world.recipes[1] && world.recipes[1].name};
    // мусор не ломает игру
    document.getElementById('recOwn').open = true;
    document.getElementById('recInput').value = 'просто текст без цифр';
    document.getElementById('recAdd').click();
    await new Promise(r=>setTimeout(r,150));
    out.bad = {count:world.recipes.length, msg:(document.getElementById('recMsg')||{}).textContent};
    // экспорт
    document.getElementById('recOwn').open = true;
    document.getElementById('recCopy').click();
    await new Promise(r=>setTimeout(r,150));
    out.copy = document.getElementById('recInput').value;
    // удаление
    document.getElementById('recDel').click();
    await new Promise(r=>setTimeout(r,250));
    out.del = {count:world.recipes.length, recipe:world.ctrl.recipe,
               ls:JSON.parse(localStorage.getItem('vgRecipes')||'[]').length};
    return out;
  });
  ok(own.line.name === 'Мой томат' && own.line.ec.join() === '2.2,2.6' && own.line.ph.join() === '5.6,5.9',
     'строка «Имя | EC | pH | заметка» разбирается в рецепт', JSON.stringify(own.line.ec)+' / '+JSON.stringify(own.line.ph));
  ok(own.line.selected && own.line.corridor.join() === '2.2,2.6', 'свой рецепт сразу выбирается и задаёт коридор', own.line.corridor.join('–'));
  ok(own.line.ls === 1, 'рецепт уезжает в localStorage', `vgRecipes=${own.line.ls}`);
  ok(own.json.name === 'Огуречный' && own.json.count === 2, 'JSON-рецепт тоже принимается', JSON.stringify(own.json));
  ok(own.bad.count === 2 && /EC|pH/.test(own.bad.msg || ''), 'мусор отклоняется с объяснением', own.bad.msg);
  ok(/EC \d[,.]\d-\d[,.]\d/.test(own.copy) && /\| pH \d[,.]\d-\d[,.]\d/.test(own.copy),
     '«скопировать мой» даёт строку для обмена', own.copy);
  ok(own.del.count === 1 && own.del.recipe === 'std' && own.del.ls === 1, 'удаление своего рецепта возвращает стандартный');

  const recSave = await page.evaluate(()=>{
    const pack = JSON.parse(serializeWorld(world));
    return {inSave:(pack.world.recipes||[]).length, name:(pack.world.recipes[0]||{}).name};
  });
  ok(recSave.inSave === 1, 'свои рецепты лежат в сохранении', JSON.stringify(recSave));

  /* ---------- 5. телефон: панель видов влезает в строку ---------- */
  await boot('f');
  await page.setViewportSize({ width:390, height:844 });
  await page.evaluate(async ()=>{
    VG.menu(false); VG.start({profile:'balcony', crop:'tomato', difficulty:'easy'});
    await new Promise(r=>setTimeout(r,400));
  });
  await page.waitForTimeout(400);
  const phone = await page.evaluate(()=>{
    const bar = document.getElementById('camBar');
    const r = bar.getBoundingClientRect();
    return {h:Math.round(r.height), w:Math.round(r.width), vw:innerWidth,
            noScroll:bar.scrollWidth <= bar.clientWidth + 1,
            labels:[...bar.querySelectorAll('button span')].filter(s=>getComputedStyle(s).display!=='none').length,
            pageScrollX:document.documentElement.scrollWidth > innerWidth + 1};
  });
  ok(phone.noScroll && phone.h < 40, 'на телефоне панель видов влезает без прокрутки', `${phone.w}px из ${phone.vw}px, высота ${phone.h}px`);
  ok(phone.labels === 0, 'на телефоне остаются только символы', `подписей ${phone.labels}`);
  ok(!phone.pageScrollX, 'страница по горизонтали не едет');
  await page.setViewportSize({ width:1440, height:1000 });

  ok(errs.length === 0, 'ошибок в консоли нет', errs.slice(0,3).join(' | ') || 'чисто');
  console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : '\nТемп, панель видов, обучение и рецепты в порядке');
  process.exit(fails ? 1 : 0);
})();
