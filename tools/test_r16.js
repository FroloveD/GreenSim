// Раунд 16: журнал событий — категории, фильтры, счётчик непрочитанного,
// разворот в карточку, сохранение и телефонная кнопка дока.
// Плюс проверка, что подсказка обучения стоит ниже шапки, а не поверх вкладок.
const { launch } = require('./browser');

let fails = 0;
const ok = (c, m, extra)=>{ if (!c) fails++; console.log((c?'✅ ':'❌ ')+m+(extra!==undefined?' — '+extra:'')); };

(async ()=>{
  const b = await launch();
  const page = await b.newPage({ viewport:{width:1440, height:1000} });
  const errs = [];
  page.on('pageerror', e=>errs.push('PAGEERROR: '+e.message));
  page.on('console', m=>{ if (m.type()==='error') errs.push('CONSOLE: '+m.text()); });

  await page.goto('http://localhost:8080/index.html?r16'+Date.now(), { waitUntil:'domcontentloaded' });
  await page.waitForTimeout(600);
  await page.evaluate(()=>{ VG.menu(false); VG.start({profile:'farm', crop:'tomato'}); });
  await page.waitForTimeout(600);

  /* ---------- 1. запись событий ---------- */
  const core = await page.evaluate(()=>{
    world.log.length = 0; world.logUnread = 0;
    logEvent(world, 'money', 'Покупка: лампа (−100 €)', '');
    logEvent(world, 'fail',  'Отказ: котёл', 'bad');
    logEvent(world, 'crop',  'Собрано 12 кг', 'hl');
    const first = world.log.find(l=>l.cat === 'money');   // журнал новый сверху
    const shape = {d:first.d, h:first.h, cat:first.cat, m:first.m, k:first.k,
                   cats:Object.keys(LOG_CATS), unread:world.logUnread};
    // потолок длины
    for (let i=0;i<500;i++) logEvent(world, 'cli', 'тест '+i, '');
    const capped = world.log.length;
    const lastMsg = world.log[0].m;
    world.log.length = 0;
    return {shape, capped, lastMsg};
  });
  ok(core.shape.cat === 'money' && core.shape.m.indexOf('Покупка') === 0 && core.shape.h >= 0,
     'событие пишется с категорией, днём и часом', `Д${core.shape.d} ${core.shape.h}:00 · ${core.shape.cat}`);
  // с раунда 20 добавилась категория «Кампания» — решения в письмах и репутация
  ok(core.shape.cats.length === 6 && core.shape.cats.join(',') === 'fail,cli,money,crop,camp,task',
     'шесть категорий журнала', core.shape.cats.join(', '));
  ok(core.shape.unread === 1, 'счётчик растёт только на плохих событиях', `непрочитано ${core.shape.unread}`);
  ok(core.capped === 400 && core.lastMsg === 'тест 499',
     'журнал не растёт бесконечно — старое вытесняется', `${core.capped} строк, сверху «${core.lastMsg}»`);

  /* ---------- 2. итоги суток попадают в журнал ---------- */
  const daily = await page.evaluate(()=>{
    world.log.length = 0; world.logUnread = 0;
    world.tempMax = 34.2; world.tempMin = 14.0; world.rhMaxDay = 95; world.soilDryDay = 9;
    world.ctrl.ventSet = 24; world.ctrl.heatSet = 18;
    world.dayHarvestKg = 3.4;
    world.stageLast = 'veg';
    journalDay(world);
    const rows = world.log.map(l=>l.cat+'|'+l.k+'|'+l.m);
    return {rows, unread:world.logUnread};
  });
  const has = (pref)=> daily.rows.some(r=>r.indexOf(pref)===0);
  ok(has('cli|bad|Пик температуры') && daily.rows.some(r=>/34,2/.test(r)),
     'перегрев за сутки объяснён цифрами', daily.rows.find(r=>r.indexOf('cli|bad|Пик')===0));
  ok(has('cli|bad|Субстрат был сухим'), 'сушь за сутки тоже в журнале',
     daily.rows.find(r=>/сухим/.test(r)));
  ok(has('crop|hl|Собрано за сутки'), 'сбор урожая — отдельная строка',
     daily.rows.find(r=>r.indexOf('crop')===0));
  ok(daily.rows.some(r=>r.indexOf('task|hl|Фаза')===0 && /EC/.test(r)),
     'смена фазы записана вместе с коридором EC/pH', daily.rows.find(r=>/Фаза/.test(r)));
  ok(daily.unread >= 2, 'плохие события увеличили счётчик', `непрочитано ${daily.unread}`);

  const quiet = await page.evaluate(()=>{
    world.log.length = 0; world.tempMax = 24.5; world.tempMin = 19.2; world.rhMaxDay = 70;
    world.soilDryDay = 1; world.dayHarvestKg = 0.1; journalDay(world);
    return world.log.length;
  });
  ok(quiet === 0, 'в спокойные сутки журнал молчит, а не пишет «всё хорошо»', `${quiet} строк`);

  /* ---------- 3. реальные покупки, продажи и отказы ---------- */
  const real = await page.evaluate(()=>{
    world.log.length = 0;
    const money0 = world.money;
    world.money = 99999;
    VG.buy('led');
    const buy = world.log[0];
    world.equip.heater.ok = true; world.equip.heater.since = 1;
    world.diffFail = 1e9;                  // гарантированный отказ в этом шаге
    riskTick(world, 24);
    const fail = world.log.find(l=>/^(Отказ|Гарантия)/.test(l.m));
    return {buyCat: buy && buy.cat, buyMsg: buy && buy.m,
            failCat: fail && fail.cat, failK: fail && fail.k,
            money0, noErr: !/ошиб/i.test(world.log.map(l=>l.m).join(' '))};
  });
  ok(real.buyCat === 'money', 'покупка попадает в «Деньги»', real.buyMsg);
  ok(real.failCat === 'fail' && real.failK === 'bad', 'отказ оборудования попадает в «Аварии»',
     real.failMsg || 'Отказ: …');

  /* ---------- 4. панель: чипы и фильтры ---------- */
  const panel = await page.evaluate(()=>{
    world.log.length = 0;
    for (let i=0;i<12;i++){
      const cat = i%2 ? 'money' : 'cli';
      logEvent(world, cat, cat+' '+i, i%3===0 ? 'bad' : '');
    }
    renderLog();
    const chips = [...document.querySelectorAll('#log .logBar button')].map(b=>b.dataset.logf);
    const rowsAll = document.querySelectorAll('#log .logRow').length;
    const mini = document.querySelectorAll('#log .logRow.mini').length;
    document.querySelector('#log [data-logf="money"]').click();
    const rowsMoney = [...document.querySelectorAll('#log .logRow')].map(r=>r.textContent);
    const chipOn = document.querySelector('#log .logBar button.on').dataset.logf;
    document.querySelector('#log [data-logf="bad"]').click();
    const rowsBad = [...document.querySelectorAll('#log .logRow')].map(r=>r.className);
    const bar = document.querySelector('#log .logBar');
    const barOverflow = bar ? Math.round(bar.scrollWidth - bar.clientWidth) : -1;
    return {chips, rowsAll, mini, rowsMoney, chipOn, rowsBad, barOverflow, filter:logFilter};
  });
  ok(panel.chips.join(',') === 'all,bad,cli,money,crop,camp,task' && panel.rowsAll === 6 && panel.mini === 6,
     'чипы на месте, в панели шесть строк в одну строку каждая',
     `${panel.chips.length} чипов, ${panel.rowsAll} строк`);
  ok(panel.barOverflow <= 1, 'семь чипов переносятся, а не вылезают за панель', `${panel.barOverflow} px лишку`);
  ok(panel.rowsMoney.length > 0 && panel.rowsMoney.every(t=>/money/.test(t)) && panel.chipOn === 'money',
     'фильтр «Деньги» оставляет только денежные строки', `${panel.rowsMoney.length} строк`);
  ok(panel.rowsBad.length > 0 && panel.rowsBad.every(c=>/bad|warn/.test(c)),
     '«Проблемы» показывает только плохое', panel.rowsBad.slice(0,3).join(' / '));

  const persisted = await page.evaluate(()=>{
    document.querySelector('#log [data-logf="crop"]').click();
    renderAll();
    return {filter:logFilter, on:document.querySelector('#log .logBar button.on').dataset.logf,
            empty:/logEmpty/.test(document.getElementById('log').innerHTML)};
  });
  ok(persisted.filter === 'crop' && persisted.on === 'crop',
     'фильтр не сбрасывается перерисовкой панели', persisted.empty ? 'пусто, но фильтр тот же' : 'есть строки');

  /* ---------- 5. карточка «весь журнал» ---------- */
  const card = await page.evaluate(()=>{
    world.log.length = 0; world.logUnread = 0;
    for (let i=0;i<30;i++) logEvent(world, i%2 ? 'money' : 'fail', 'событие '+i, i%4===0 ? 'bad' : '');
    logFilter = 'all'; logSeen(); renderLog();
    world.logUnread = 5; syncLogBadge();
    const badgeBefore = {hidden:document.getElementById('logBadge').hidden,
                         text:document.getElementById('logBadge').textContent};
    document.getElementById('btnLog').click();
    const open = document.getElementById('panelZoom').classList.contains('on');
    const title = document.getElementById('zoomTitle').textContent;
    const rows = document.querySelectorAll('#zoomBody .logRow').length;
    const badgeAfter = {hidden:document.getElementById('logBadge').hidden, unread:world.logUnread};
    document.querySelector('#zoomBody [data-logf="money"]').click();
    const cats = [...new Set([...document.querySelectorAll('#zoomBody .logRow .lgC')].map(e=>e.textContent))];
    document.getElementById('zoomClose').click();
    const closed = !document.getElementById('panelZoom').classList.contains('on');
    return {badgeBefore, open, title, rows, badgeAfter, cats, closed,
            panelChart:document.querySelector('[data-p="log"] [data-zoom="log"]') !== null};
  });
  ok(card.open && card.title === 'Журнал событий', 'кнопка «Журнал» в шапке открывает карточку', card.title);
  ok(card.rows === 30, 'в карточке весь журнал, а не семь строк', `${card.rows} строк`);
  ok(card.badgeBefore.text === '5' && !card.badgeBefore.hidden, 'непрочитанное видно счётчиком',
     `«${card.badgeBefore.text}»`);
  ok(card.badgeAfter.hidden && card.badgeAfter.unread === 0, 'после открытия счётчик гаснет');
  ok(card.cats.length === 1 && card.cats[0] === 'Деньги', 'фильтр работает и в карточке', card.cats.join(','));
  ok(card.closed, 'карточка закрывается крестиком');
  ok(card.panelChart, 'у панели журнала есть своя кнопка разворота');

  /* ---------- 6. журнал переживает сохранение ---------- */
  const saved = await page.evaluate(()=>{
    world.log.length = 0;
    logEvent(world, 'fail', 'тест сохранения', 'bad');
    const txt = serializeWorld(world);
    const back = deserializeWorld(txt).world;
    const kept = back.log[0] && back.log[0].cat === 'fail' && back.log[0].m === 'тест сохранения';
    // старый сейв без полей журнала
    const pack = JSON.parse(txt);
    delete pack.world.logUnread; delete pack.world.log;
    delete pack.world.logGate; delete pack.world.soilDryDay; delete pack.world.stageLastName;
    const old = deserializeWorld(pack).world;
    return {kept, unread:old.logUnread, log:Array.isArray(old.log) ? old.log.length : -1,
            gate: typeof old.logGate, dry: old.soilDryDay, lastName: old.stageLastName};
  });
  ok(saved.kept, 'записи журнала сохраняются в сейв');
  ok(saved.unread === 0 && saved.log === 0, 'старый сейв без журнала открывается без ошибок',
     `logUnread ${saved.unread}, строк ${saved.log}`);
  ok(saved.gate === 'object' && saved.dry === 0 && saved.lastName === '',
     'новые поля журнала мигрируют в старых сейвах', `logGate ${saved.gate}, stageLastName «${saved.lastName}»`);

  /* ---------- 6б. длинный сезон: потолок, «ворота», сухость за сутки, названия фаз ---------- */
  const season = await page.evaluate(()=>{
    const w = makeWorld({profile:'hobby', crop:'lettuce', seed: 4242});
    for (let i=0;i<90*24;i++) stepWorld(w, 1);
    // климат с «воротами»: одно событие не чаще раза в 7 дней → ≤ 13 строк за 90 дней
    const gateSrc = w.log.filter(l=>/Пик температуры|Ночью|Влажность доходила|сухим/.test(l.m));
    const perCause = {};
    for (const l of gateSrc){ const k = l.m.split(' ')[0]; perCause[k] = (perCause[k]||0)+1; }
    const worstGate = Math.max(...Object.values(perCause), 0);
    const profitRows = w.log.filter(l=>/· прибыль за сутки/.test(l.m)).length;
    const dry = w.log.filter(l=>/сухим/.test(l.m)).map(l=>parseFloat(l.m.replace(',','.').match(/([\d.,]+) ч/)[1]));
    const phase = w.log.filter(l=>/^Фаза:/.test(l.m)).map(l=>l.m);
    return {logLen:w.log.length, day:w.day, noNaN:['temp','rh','co2','moist','money'].every(k=>isFinite(w[k])),
            worstGate, profitRows, gateCount: gateSrc.length, dryMax: Math.max(...dry, 0),
            phases: phase, gateDays: w.logGate && Object.keys(w.logGate).length};
  });
  ok(season.logLen > 60 && season.logLen <= 400,
     'за сезон журнал не обрезается на первой неделе', `${season.logLen} строк к дню ${season.day}`);
  ok(season.worstGate <= 14 && season.profitRows === 90,
     'климат не повторяется чаще раза в неделю, а дневная прибыль — по строке в сутки',
     `самый частый повод ${season.worstGate} раз, прибыль ${season.profitRows}`);
  ok(season.dryMax <= 24.5, 'сухость считается за сутки, а не с начала засухи', `максимум ${season.dryMax} ч`);
  ok(season.phases.some(m=>/сеянцы → лист|лист → головка/.test(m)),
     'у салата в журнале его фазы, а не томатные', season.phases[0]);
  ok(season.noNaN, 'за 90 дней ни одного NaN в климате и деньгах');

  const cardCost = await page.evaluate(()=>{
    logFilter = 'all'; logSeen(); panelZoom('log');
    const box = document.getElementById('zoomBody');
    const before = box.firstElementChild;
    paintPanelZoom(); paintPanelZoom();          // содержимое не менялось
    return {same: box.firstElementChild === before, cards: box.querySelectorAll('.logRow').length};
  });
  ok(cardCost.same, 'открытая карточка журнала не перерисовывается без новых событий',
     `${cardCost.cards} строк`);

  /* ---------- 7. телефон: док, шторка, подсказка ---------- */
  await page.setViewportSize({width:390, height:844});
  await page.waitForTimeout(900);
  const phone = await page.evaluate(async ()=>{
    const btn = [...document.querySelectorAll('#dock button')].find(b=>b.dataset.sheet === 'log');
    const names = [...document.querySelectorAll('#dock button')].map(b=>b.textContent.trim());
    if (btn) btn.click();
    await new Promise(r=>setTimeout(r, 350));
    const panelEl = document.querySelector('#dashGrid .panel[data-p="log"]');
    const r = panelEl ? panelEl.getBoundingClientRect() : null;
    const bar = panelEl ? panelEl.querySelector('.logBar') : null;
    return {names, hasBtn: !!btn, sheetOpen: document.body.classList.contains('sheet-open'),
            sel: panelEl ? panelEl.classList.contains('sel') : false,
            w: r ? Math.round(r.width) : 0, h: r ? Math.round(r.height) : 0,
            chips: bar ? bar.querySelectorAll('button').length : 0,
            scrollX: document.documentElement.scrollWidth, unread: world.logUnread,
            vw: window.innerWidth};
  });
  ok(phone.hasBtn && phone.sheetOpen && phone.sel, 'на телефоне журнал открывается кнопкой дока',
     phone.names.join(' / '));
  ok(phone.w > 300 && phone.w <= phone.vw && phone.scrollX <= phone.vw,
     'панель журнала влезает в телефон по ширине', `${phone.w}px при ${phone.vw}px`);
  ok(phone.chips === 7, 'чипы влезли и на телефоне', `${phone.chips} чипов`);
  ok(phone.unread === 0, 'открытие журнала в шторке тоже гасит счётчик', `непрочитано ${phone.unread}`);

  const dock7 = await page.evaluate(()=>{
    // в кампании появляется «Почта» — седьмая кнопка дока должна влезть
    document.querySelector('#dashGrid .panel[data-p="mail"]').style.display = '';
    buildDock(); renderAll();
    const btns = [...document.querySelectorAll('#dock button')];
    const dock = document.getElementById('dock');
    const clipped = btns.filter(b=>b.scrollWidth > b.clientWidth + 1).map(b=>b.textContent.trim());
    return {names:btns.map(b=>b.textContent.trim()), clipped,
            overflow: dock.scrollWidth > dock.clientWidth + 2,
            docScroll: document.documentElement.scrollWidth, vw: window.innerWidth};
  });
  ok(dock7.names.length === 7 && !dock7.overflow && dock7.clipped.length === 0,
     'семь кнопок дока влезают в 390 px без обрезки', dock7.names.join(' / '));
  await page.evaluate(()=>{ document.querySelector('#dashGrid .panel[data-p="mail"]').style.display = 'none'; buildDock(); });

  const tutor = await page.evaluate(()=>{
    tutorDone = false; tutorStep = 0; renderTutor();
    const top = document.getElementById('top').getBoundingClientRect();
    const tu = document.getElementById('tutor').getBoundingClientRect();
    return {headerBottom:Math.round(top.bottom), tutorTop:Math.round(tu.top),
            gap:Math.round(tu.top - top.bottom)};
  });
  ok(tutor.gap >= 6, 'на телефоне подсказка стоит под шапкой, а не на вкладках',
     `шапка до ${tutor.headerBottom}, подсказка с ${tutor.tutorTop}`);

  await page.setViewportSize({width:900, height:700});
  await page.waitForTimeout(800);
  const tablet = await page.evaluate(()=>{
    renderTutor();
    const top = document.getElementById('top').getBoundingClientRect();
    const tu = document.getElementById('tutor').getBoundingClientRect();
    const btn = [...document.querySelectorAll('#dock button')].find(b=>b.dataset.sheet === 'log');
    return {gap:Math.round(tu.top - top.bottom), dockLog: !!btn};
  });
  ok(tablet.gap >= 6, 'и на планшете тоже', `зазор ${tablet.gap}px`);
  ok(tablet.dockLog, 'на планшете журнал по-прежнему в доке');

  ok(errs.length === 0, 'ошибок в консоли нет', errs.slice(0,2).join(' | ') || 'чисто');

  console.log(fails === 0 ? '\nЖурнал событий в порядке' : '\nПРОВАЛЕНО: ' + fails);
  process.exit(fails === 0 ? 0 : 1);
})();
