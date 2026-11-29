// Раунд 26: цены магазина зависят от сложности, автоматика становится покупкой
// (контроллер таймеров), старые сохранения не теряют уже включённые таймеры.
const { launch } = require('./browser');

let fails = 0;
const ok = (c, m, extra)=>{ if (!c) fails++; console.log((c?'✅ ':'❌ ')+m+(extra!==undefined?' — '+extra:'')); };

(async ()=>{
  const b = await launch();
  const page = await b.newPage({ viewport:{width:1440, height:1000} });
  const errs = [];
  page.on('pageerror', e=>errs.push('PAGEERROR: '+e.message));
  page.on('console', m=>{ if (m.type()==='error') errs.push('CONSOLE: '+m.text()); });

  await page.goto('http://localhost:8080/index.html?r26='+Date.now(), { waitUntil:'domcontentloaded' });
  await page.waitForTimeout(500);

  /* ---------- 1. множители сложности ---------- */
  const diff = await page.evaluate(()=>({
    easy: DIFFICULTY.easy.shopF, normal: DIFFICULTY.normal.shopF, hard: DIFFICULTY.hard.shopF
  }));
  ok(diff.easy === 0.80 && diff.normal === 1.00 && diff.hard === 1.10,
     'цены магазина: лёгкая ×0,80, обычная ×1,00, жёсткая ×1,10',
     [diff.easy, diff.normal, diff.hard].join(' / '));

  /* ---------- 2. цена одной и той же вещи на разных сложностях ---------- */
  const prices = await page.evaluate(()=>{
    const mk = (d)=>{
      pending.difficulty = d;
      VG.start({campaign:false, profile:'balcony', crop:'tomato', difficulty:d});
      const w = VG.world;
      const item = {id:'probe', base:1000, noScale:true};
      return {diff: w.diffId, shopF: w.diffShop, cost: shopItemCost(w, item)};
    };
    const easy = mk('easy'), normal = mk('normal'), hard = mk('hard');
    return {easy, normal, hard};
  });
  ok(prices.easy.cost === 800 && prices.normal.cost === 1000 && prices.hard.cost === 1100,
     'одна и та же вещь стоит по-разному на трёх сложностях',
     `лёгкая ${prices.easy.cost} · обычная ${prices.normal.cost} · жёсткая ${prices.hard.cost}`);
  ok(prices.easy.shopF === 0.8 && prices.hard.shopF === 1.1, 'множитель записан в мир', prices.hard.shopF);

  /* ---------- 3. реальная покупка идёт по цене сложности ---------- */
  const buy = await page.evaluate(()=>{
    const run = (d)=>{
      VG.start({campaign:false, profile:'balcony', crop:'tomato', difficulty:d});
      const w = VG.world; w.money = 5000;
      const item = SHOP().flatMap(g=>g.items).find(it=>it.id==='ledStrip');
      const price = shopItemCost(w, item);
      const before = w.money;
      const r = VG.buy('ledStrip');
      return {price, spent: before - w.money, ok: r.ok};
    };
    return {easy: run('easy'), hard: run('hard')};
  });
  ok(buy.easy.ok && buy.hard.ok, 'покупка проходит на обеих сложностях');
  ok(buy.easy.spent === buy.easy.price && buy.hard.spent === buy.hard.price,
     'списывается ровно та цена, что видно в карточке');
  ok(buy.easy.spent < buy.hard.spent, 'на лёгкой техника дешевле', `${buy.easy.spent} € против ${buy.hard.spent} €`);

  /* ---------- 4. множитель виден в шапке магазина ---------- */
  const head = await page.evaluate(()=>{
    const read = (d)=>{
      VG.start({campaign:false, profile:'balcony', crop:'tomato', difficulty:d});
      setPage('shop'); renderAll();
      const line = document.querySelector('#shopBalance');
      return line ? line.textContent.replace(/\s+/g,' ').trim() : '';
    };
    return {easy: read('easy'), normal: read('normal')};
  });
  ok(/магазин ×0,80/.test(head.easy) && /лёгкая/.test(head.easy),
     'в шапке магазина видно множитель сложности', head.easy.slice(-60));
  ok(!/магазин ×/.test(head.normal), 'на обычной сложности лишней строки нет');

  /* ---------- 5. автоматика теперь покупка ---------- */
  const gate = await page.evaluate(()=>{
    VG.start({campaign:false, profile:'farm', crop:'tomato'});
    const w = VG.world;
    w.money = 5000;
    const before = {flag: !!w.has.autoTimer, allowed: autoAllowed(w, 'lamp'), why: autoWhy(w, 'lamp')};
    const denied = setAuto(w, 'lamp', true);
    const item = SHOP().flatMap(g=>g.items).find(it=>it.id==='autoTimer');
    const price = shopItemCost(w, item);
    const cash = w.money;
    const bought = VG.buy('autoTimer');
    const after = {flag: !!w.has.autoTimer, allowed: autoAllowed(w, 'lamp'), spent: cash - w.money};
    const nowOk = setAuto(w, 'lamp', true);
    return {before, denied, bought, after, price, nowOk, name: item.name, base: item.base};
  });
  ok(gate.before.flag === false && gate.before.allowed === false, 'в новом сезоне таймеров нет по умолчанию');
  ok(/контроллер таймеров/i.test(gate.before.why), 'и подсказка объясняет, что нужно купить', gate.before.why);
  ok(gate.denied.ok === false, 'без контроллера расписание не включается');
  ok(gate.name === 'Контроллер таймеров' && gate.base === 320, 'в магазине есть контроллер таймеров за 320 €');
  ok(gate.bought.ok && gate.after.flag && gate.after.spent === gate.price,
     'покупка ставит флаг и списывает цену', `${gate.after.spent} €`);
  ok(gate.after.allowed === true && gate.nowOk.ok === true, 'после покупки таймер света включается');

  /* ---------- 6. в кампании контроллер открывается главой ---------- */
  const camp = await page.evaluate(()=>{
    VG.start({campaign:true, profile:'balcony', crop:'tomato'});
    const w = VG.world; w.money = 2000;
    const item = SHOP().flatMap(g=>g.items).find(it=>it.id==='autoTimer');
    const at0 = {locked: gearLocked(w, item), ch: item.ch};
    w.camp.ch = 1;
    const at1 = {locked: gearLocked(w, item)};
    setPage('shop'); renderAll();
    const card = [...document.querySelectorAll('#shopBody .card')].find(c=>/Контроллер таймеров/.test(c.textContent));
    return {at0, at1, card: card ? card.textContent.replace(/\s+/g,' ').trim().slice(0,60) : ''};
  });
  ok(camp.at0.locked === true && camp.at0.ch === 1, 'на балконе контроллер закрыт до 2-й главы');
  ok(camp.at1.locked === false, 'во 2-й главе покупка открывается');
  ok(/Контроллер таймеров/.test(camp.card), 'карточка видна в магазине кампании', camp.card);

  /* ---------- 7. миграция старых сохранений ---------- */
  const mig = await page.evaluate(()=>{
    VG.start({campaign:false, profile:'farm', crop:'tomato', difficulty:'hard'});
    const w = VG.world;
    w.has.autoTimer = true; w.autoTimer = undefined;
    const pack = JSON.parse(serializeWorld(w));
    delete pack.world.has.autoTimer;               // старый сейв: поля вообще не было
    delete pack.world.diffShop;
    delete pack.world.autoTimer;
    // deserializeWorld возвращает пакет {v, ts, world}, а не мир
    const back = deserializeWorld(JSON.stringify(pack)).world;
    const legacy = deserializeWorld(JSON.stringify(pack)).world;
    // сейв, где автоматика была включена, обязан остаться рабочим
    const wasOn = (legacy.auto && legacy.auto.lamp && legacy.auto.lamp.on) || false;
    return {flag: back.has.autoTimer, shop: back.diffShop, allowed: autoAllowed(legacy, 'lamp'), wasOn};
  });
  ok(mig.flag === true, 'старый сейв получает контроллер таймеров как купленный');
  ok(mig.allowed === true, 'и не теряет доступ к расписанию, которое уже работало');
  ok(Math.abs(mig.shop - 1.1) < 1e-9, 'множитель магазина восстанавливается из сложности', mig.shop);

  ok(errs.length === 0, 'ошибок в консоли нет', errs.join(' | ') || 'чисто');
  console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : '\nЦены по сложности и контроллер таймеров в порядке');
  await b.close();
  process.exit(fails ? 1 : 0);
})();
