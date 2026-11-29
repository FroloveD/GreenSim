// Раунд 19: сюжет кампании из соседней ветки (11 писем + репутация внутри
// сезона), вступление и письмо тёти Розы, сворачивание и перестановка панелей.
// Проверяем и механику, и то, что старое поведение не сломалось.
const { launch } = require('./browser');

let fails = 0;
const ok = (c, m, extra)=>{ if (!c) fails++; console.log((c?'✅ ':'❌ ')+m+(extra!==undefined?' — '+extra:'')); };

const NEW_LETTERS = ['cafeTrial','firstCustomer','roomSupplier','qualityTalk','greenhouseOrder',
                     'backupPlan','cafeReturn','regionalBuyer','trustRepair','networkPartner','supplierCrisis'];

(async ()=>{
  const b = await launch();
  const ctx = await b.newContext({ viewport:{width:1440, height:1000} });
  const page = await ctx.newPage({ keepOnboarding:true });   // здесь вступление как раз и проверяем
  const errs = [];
  page.on('pageerror', e=>errs.push('PAGEERROR: '+e.message));
  page.on('console', m=>{ if (m.type()==='error') errs.push('CONSOLE: '+m.text()); });

  /* ---------- 1. вступление и письмо Розы (чистый браузер) ---------- */
  await page.goto('http://localhost:8080/index.html?r19a'+Date.now(), { waitUntil:'domcontentloaded' });
  await page.waitForTimeout(600);
  ok(await page.evaluate(()=>VG.intro.visible()) === false, 'на старте вступление не висит над меню');
  await page.evaluate(()=>VG.openNewGame('free'));
  await page.waitForTimeout(250);
  ok(await page.evaluate(()=>VG.intro.visible()) === true, 'вступление открывается при выборе режима');
  ok(await page.evaluate(()=>{ const t=document.querySelector('#introScreen .intro-heading'); return !!t && /Маленькая теплица/.test(t.textContent); }),
     'во вступлении есть заголовок «Маленькая теплица»');
  ok(await page.evaluate(()=>document.querySelectorAll('#introScreen .intro-item').length) === 4, 'на вступлении четыре пункта');
  ok(await page.evaluate(()=>{ const h=document.querySelector('#introScreen').innerHTML; return /[\u{1F300}-\u{1FAFF}]/u.test(h); }) === false,
     'во вступлении нет эмодзи (только SVG)');

  await page.click('#introGo');
  await page.waitForTimeout(250);
  ok(await page.evaluate(()=>VG.intro.visible()) === false, 'кнопка закрывает вступление');
  ok(await page.evaluate(()=>VG.intro.seen()) === true, 'флаг «вступление показано» записан');

  await page.goto('http://localhost:8080/index.html?r19b'+Date.now(), { waitUntil:'domcontentloaded' });
  await page.waitForTimeout(600);
  await page.evaluate(()=>VG.openNewGame('free'));
  await page.waitForTimeout(200);
  ok(await page.evaluate(()=>VG.intro.visible()) === false, 'после перезагрузки вступление не повторяется');

  // старт кампании: сначала письмо, мир ещё не создан
  await page.evaluate(()=>VG.openNewGame('campaign'));
  await page.waitForTimeout(250);
  ok(await page.evaluate(()=>VG.intro.visible()) === false, 'второй раз вступление не мешает старт-форме');
  await page.click('#startBtn');
  await page.waitForTimeout(250);
  ok(await page.evaluate(()=>VG.prologue.visible()) === true, 'старт кампании открывает письмо Розы');
  ok(await page.evaluate(()=>!!VG.world) === false, 'до подтверждения мир не создаётся');
  ok(await page.evaluate(()=>{ const t=document.querySelector('#campaignPrologue .letter-body'); return !!t && t.textContent.includes('тётя Роза'); }),
     'письмо подписано тётей Розой');

  await page.click('#prologueBack');
  await page.waitForTimeout(200);
  ok(await page.evaluate(()=>VG.prologue.visible()) === false && await page.evaluate(()=>!!VG.world) === false,
     '«Вернуться» закрывает письмо без старта');

  await page.click('#startBtn');
  await page.waitForTimeout(250);
  await page.click('#prologueGo');
  await page.waitForTimeout(700);
  ok(await page.evaluate(()=>!!(VG.world && VG.world.camp)) === true, '«Я присмотрю» создаёт кампанию');
  ok(await page.evaluate(()=>VG.prologue.seen()) === true, 'флаг письма записан');

  // свободный сезон письма не показывает
  await page.evaluate(()=>{ try{ localStorage.removeItem('vgPrologueSeen'); }catch(e){} VG.openNewGame('free'); });
  await page.waitForTimeout(250);
  await page.click('#startBtn');
  await page.waitForTimeout(400);
  ok(await page.evaluate(()=>VG.prologue.visible()) === false, 'в свободном сезоне письма нет');
  ok(await page.evaluate(()=>!!VG.world && !VG.world.camp) === true, 'свободный сезон стартует сразу');

  /* ---------- 2. письма и репутация ---------- */
  const ids = await page.evaluate(()=>VG.camp.letters());
  ok(NEW_LETTERS.every(id=>ids.includes(id)), 'все 11 новых писем на месте', ids.length+' писем всего');

  // до срока письмо не приходит
  const early = await page.evaluate(()=>{
    VG.start({campaign:true, profile:'balcony', crop:'tomato'});
    const w = VG.world; w.mail.length = 0; w.camp.seen.length = 0; w.camp.ch = 0; w.day = 1;
    VG.camp.tick();
    return VG.mail().map(m=>m.id);
  });
  ok(!early.includes('cafeTrial'), 'на 1-й день письма про кафе ещё нет');

  // на 8-й день — есть
  const arrived = await page.evaluate(()=>{
    const w = VG.world; w.day = 8; w.mail.length = 0; w.camp.seen.length = 0;
    VG.camp.tick();
    return VG.mail().map(m=>m.id);
  });
  ok(arrived.includes('cafeTrial'), 'на 8-й день письмо про кафе приходит');

  // выбор с тратой: деньги, флаг, репутация, журнал
  const paid = await page.evaluate(()=>{
    const w = VG.world;
    w.money = 500; w.rep = 0; w.repF = 1; w.log.length = 0; w.logGate = {};
    const before = w.money, repBefore = w.rep;
    VG.answer('cafeTrial', 0);
    const logRep = w.log.find(l=>/Репутация \+4/.test(l.m));
    return { spent: before - w.money, cafe: w.camp.story.cafe, rep: w.rep, repF: +w.repF.toFixed(4),
             logRep: !!logRep, logCat: logRep ? logRep.cat : null,
             inMail: VG.mail().some(m=>m.id==='cafeTrial'), seen: w.camp.seen.includes('cafeTrial') };
  });
  ok(paid.spent === 45, 'тестовая поставка списала ровно 45 €', paid.spent);
  ok(paid.cafe === true, 'флаг «кафе попробовало» поставлен');
  ok(paid.rep === 4, 'репутация выросла на 4', paid.rep);
  ok(Math.abs(paid.repF - 1.006) < 1e-6, 'множитель цены пересчитан', paid.repF);
  // с раунда 20 решения кампании пишутся в свою категорию
  ok(paid.logRep && paid.logCat === 'camp', 'в журнале строка про репутацию (категория «Кампания»)');
  ok(paid.inMail === false && paid.seen === true, 'письмо убрано из почты и помечено прочитанным');

  // повторно письмо не приходит
  const again = await page.evaluate(()=>{ VG.camp.tick(); return VG.mail().some(m=>m.id==='cafeTrial'); });
  ok(again === false, 'то же письмо не приходит второй раз');

  // без денег: списания нет, флаг false, предупреждение в журнале
  const broke = await page.evaluate(()=>{
    const w = VG.world;
    w.money = 20; w.camp.story = {}; w.mail.length = 0; w.log.length = 0;
    VG.camp.push('cafeTrial');
    VG.answer('cafeTrial', 0);
    return { money: w.money, cafe: w.camp.story.cafe, warn: w.log.some(l=>l.k==='warn' && /Не хватило/.test(l.m)) };
  });
  ok(broke.money === 20, 'при нехватке денег баланс не меняется', broke.money);
  ok(broke.cafe === false, 'флаг не поставлен, если не заплатили');
  ok(broke.warn === true, 'в журнале предупреждение о нехватке денег');

  // рамки репутации
  const caps = await page.evaluate(()=>{
    const w = VG.world;
    w.rep = 0; w.repF = 1;
    VG.camp.rep(100, 'тест вверх');  const hi = w.rep, hiF = +w.repF.toFixed(3);
    w.rep = 0; w.repF = 1;
    VG.camp.rep(-100, 'тест вниз');  const lo = w.rep, loF = +w.repF.toFixed(3);
    return {hi, hiF, lo, loF};
  });
  ok(caps.hi === 40 && caps.hiF === 1.06, 'репутация упирается в +40, цена не выше +6%', JSON.stringify(caps));
  ok(caps.lo === -40 && caps.loF === 0.94, 'и в −40, цена не ниже −6%');

  // цена реально реагирует
  const price = await page.evaluate(()=>{
    const w = VG.world;
    w.rep = 0; w.repF = 1;
    const low = priceToday(w, w.crop);
    w.rep = 20; w.repF = 1 + 0.03;
    const high = priceToday(w, w.crop);
    return {low:+low.toFixed(3), high:+high.toFixed(3)};
  });
  ok(price.high > price.low, 'репутация двигает цену реализации', price.low+' → '+price.high);

  // цепочки писем
  const chain = await page.evaluate(()=>{
    const w = VG.world;
    w.mail.length = 0; w.camp.seen.length = 0; w.camp.story = {}; w.rep = 0; w.camp.ch = 1; w.day = 20;
    // без флага кафе и без «качества» — cafeReturn не приходит
    VG.camp.tick();
    const withoutFlags = VG.mail().some(m=>m.id==='cafeReturn');
    w.camp.story = {cafe:true}; w.camp.seen.push('qualityTalk');
    w.mail.length = 0; VG.camp.tick();
    const withFlags = VG.mail().some(m=>m.id==='cafeReturn');
    return {withoutFlags, withFlags};
  });
  ok(chain.withoutFlags === false && chain.withFlags === true,
     'письмо про регулярные закупки ждёт флагов кафе и контроля партии');

  const gate = await page.evaluate(()=>{
    const w = VG.world;
    const clean = ()=>{ w.mail.length = 0; w.camp.seen = w.camp.seen.filter(id=>!['regionalBuyer','trustRepair','supplierCrisis','networkPartner'].includes(id)); };
    w.camp.ch = 2; w.day = 30;
    w.rep = 0; w.camp.story = {quality:true, cafeContract:true}; clean(); VG.camp.tick();
    const buyerNoRep = VG.mail().some(m=>m.id==='regionalBuyer');
    w.rep = 9; w.camp.ch = 2; clean(); VG.camp.tick();
    const buyerOk = VG.mail().some(m=>m.id==='regionalBuyer');
    w.rep = -4; w.camp.story = {}; clean(); VG.camp.tick();
    const trust = VG.mail().some(m=>m.id==='trustRepair');
    w.rep = -6; w.camp.ch = 3; w.camp.story = {trustRepair:true}; clean(); VG.camp.tick();
    const crisisSolved = VG.mail().some(m=>m.id==='supplierCrisis');
    w.camp.story = {trustRepair:false}; clean(); VG.camp.tick();
    const crisisAgain = VG.mail().some(m=>m.id==='supplierCrisis');
    w.rep = 12; w.camp.ch = 3; w.camp.story = {premiumBuyer:true}; clean(); VG.camp.tick();
    const partner = VG.mail().some(m=>m.id==='networkPartner');
    return {buyerNoRep, buyerOk, trust, crisisSolved, crisisAgain, partner};
  });
  ok(gate.buyerNoRep === false && gate.buyerOk === true, 'рекомендация магазинам ждёт репутации 8');
  ok(gate.trust === true, 'при минусовой репутации приходит письмо про претензии');
  ok(gate.crisisSolved === false && gate.crisisAgain === true,
     'письмо про поставщика молчит, если претензии уже разобраны');
  ok(gate.partner === true, 'партнёр по логистике требует репутацию 12 и подготовленных покупателей');

  /* ---------- 3. сохранение ---------- */
  const save = await page.evaluate(()=>{
    const w = VG.world;
    w.rep = 15; w.repF = 1 + 15*0.0015; w.camp.story = {cafe:true, quality:true, junk:1};
    const pack = JSON.parse(serializeWorld(w));
    const back = deserializeWorld(JSON.stringify(pack)).world;
    return {rep: back.rep, story: back.camp.story, repF: +back.repF.toFixed(4)};
  });
  ok(save.rep === 15 && save.story.cafe === true && save.story.quality === true,
     'сейв помнит репутацию и ветки событий', JSON.stringify(save.story));
  ok(!('junk' in save.story), 'чужие ключи в camp.story не сохраняются');

  const clean = await page.evaluate(()=>{
    const bad = {crop:'tomato', profile:'farm', day:5, hour:6, money:100, camp:{ch:1, seen:[], story:{cafe:'строка', quality:true}}};
    saveCheck(bad);
    const r = {story: bad.camp.story};
    const rep = {crop:'tomato', profile:'farm', day:5, rep:999, repF:9};
    saveCheck(rep);
    r.rep = rep.rep; r.repF = +rep.repF.toFixed(3);
    const arr = {crop:'tomato', profile:'farm', day:5, camp:{ch:1, seen:'мусор', story:[1,2,3]}};
    saveCheck(arr);
    r.seen = Array.isArray(arr.camp.seen); r.storyArr = Array.isArray(arr.camp.story);
    return r;
  });
  ok(clean.story.cafe === undefined && clean.story.quality === true, 'неверные значения веток отбрасываются');
  ok(clean.rep === 40 && clean.repF === 1.06, 'битая репутация из файла зажимается', clean.rep+' / '+clean.repF);
  ok(clean.seen === true && clean.storyArr === false, 'битые seen и story приводятся к норме');

  const old = await page.evaluate(()=>{
    const w = VG.world;
    const pack = JSON.parse(serializeWorld(w));
    delete pack.world.camp.story;               // так выглядит сейв до раунда 19
    const back = deserializeWorld(JSON.stringify(pack)).world;
    return back.camp.story;
  });
  ok(old && typeof old === 'object' && !Array.isArray(old), 'старый сейв без веток грузится (story = {})');

  /* ---------- 4. панели ---------- */
  await page.evaluate(()=>{ VG.panels.clear(); VG.panels.apply(); });
  const pan = await page.evaluate(()=>{
    const panels = Array.from(document.querySelectorAll('#dashGrid .col.left > .panel[data-p], #dashGrid .col.right > .panel[data-p]'));
    const withFold = panels.filter(p=>p.querySelector('.pbtn.fold')).length;
    const climate = document.querySelector('[data-p=climate]');
    const why = document.querySelector('[data-p=why]');
    const mvInOpen = getComputedStyle(why.querySelector('.pbtn.mv.up')).display;   // открытая панель
    const before = climate.getBoundingClientRect().height;
    VG.panels.fold(climate, true);
    const folded = climate.classList.contains('isFolded');
    const hiddenBody = Array.from(climate.children).filter(ch=>ch.tagName!=='H2').every(ch=>ch.getBoundingClientRect().height === 0);
    const after = climate.getBoundingClientRect().height;
    const mvInFolded = getComputedStyle(climate.querySelector('.pbtn.mv.up')).display !== 'none';
    VG.panels.fold(climate, false);
    const restored = Array.from(climate.children).filter(ch=>ch.tagName!=='H2').some(ch=>ch.getBoundingClientRect().height > 0);
    return {count:panels.length, withFold, folded, hiddenBody, before:Math.round(before), after:Math.round(after), mvInOpen, mvInFolded, restored};
  });
  ok(pan.wiThFold === pan.count || pan.withFold === pan.count, 'у каждой панели есть кнопка сворачивания', pan.withFold+' из '+pan.count);
  ok(pan.folded && pan.hiddenBody && pan.after < pan.before, 'свёрнутая панель оставляет только заголовок', pan.before+' → '+pan.after);
  ok(pan.mvInFolded === true && pan.mvInOpen === 'none', 'стрелки перестановки видны только у свёрнутой панели');
  ok(pan.restored === true, 'панель разворачивается обратно');

  const order = await page.evaluate(()=>{
    VG.panels.clear();
    const risks = document.querySelector('[data-p=risks]');
    VG.panels.fold(risks, true);
    const before = VG.panels.keys().left;
    VG.panels.move(risks, -1);
    const after = VG.panels.keys().left;
    return {before, after, first: after[0]};
  });
  ok(order.before[3] === 'risks' && order.after[2] === 'risks',
     'панель поднимается на место выше', order.before.join(',')+' → '+order.after.join(','));

  // порядок и свёрнутость переживают перезагрузку
  await page.goto('http://localhost:8080/index.html?r19c'+Date.now(), { waitUntil:'domcontentloaded' });
  await page.waitForTimeout(700);
  const kept = await page.evaluate(()=>({keys:VG.panels.keys().left,
    folded:Array.from(document.querySelectorAll('.panel.isFolded')).map(p=>p.dataset.p),
    prefs:VG.panels.prefs()}));
  ok(kept.keys.join(',') === 'climate,why,risks,finance', 'порядок панелей восстановлен после перезагрузки', kept.keys.join(','));
  ok(kept.folded.includes('risks'), 'свёрнутость восстановлена', kept.folded.join(','));
  ok(kept.prefs.order && kept.prefs.fold, 'настройки панелей лежат в localStorage');

  // сброс настроек возвращает заводской порядок
  const reset = await page.evaluate(()=>{
    VG.panels.clear(); VG.panels.apply();
    return VG.panels.keys().left;
  });
  ok(reset[0] === 'climate', 'сброс возвращает исходный порядок', reset.join(','));

  /* ---------- 5. ничего не поломалось ---------- */
  const alive = await page.evaluate(()=>{
    if (!VG.world) VG.start({campaign:true, profile:'balcony', crop:'tomato'});
    return {
    world: !!VG.world,
    mailPanel: !!document.getElementById('mail'),
    logPanel: !!document.getElementById('log'),
    tutor: !!document.getElementById('tutor'),
    startBtn: !!document.getElementById('startBtn'),
    render: (()=>{ try { VG.render(); return true; } catch(e){ return 'ошибка: '+e.message; } })()
  }; });
  ok(alive.world && alive.mailPanel && alive.logPanel && alive.tutor && alive.startBtn, 'интерфейс на месте после правок');
  ok(alive.render === true, 'перерисовка проходит без ошибок', alive.render);
  ok(errs.length === 0, 'в консоли нет ошибок', errs.slice(0,3).join(' | '));

  console.log('\n' + (fails ? '❌ провалов: '+fails : '✅ все проверки прошли'));
  await b.close();
  process.exit(fails ? 1 : 0);
})();
