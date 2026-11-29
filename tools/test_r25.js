// Раунд 25: разбор в панели «Почему так» и архив писем кампании.
// Проверяем: у каждого диагноза есть причина/последствие/действие, панель их раскрывает;
// решённое письмо уходит в архив, читается заново, но переиграть его нельзя;
// архив переезжает в следующий сезон и не разрастается бесконечно.
const { launch } = require('./browser');

let fails = 0;
const ok = (c, m, extra)=>{ if (!c) fails++; console.log((c?'✅ ':'❌ ')+m+(extra!==undefined?' — '+extra:'')); };

(async ()=>{
  const b = await launch();
  const page = await b.newPage({ viewport:{width:1440, height:1000} });
  const errs = [];
  page.on('pageerror', e=>errs.push('PAGEERROR: '+e.message));
  page.on('console', m=>{ if (m.type()==='error') errs.push('CONSOLE: '+m.text()); });

  await page.goto('http://localhost:8080/index.html?r25='+Date.now(), { waitUntil:'domcontentloaded' });
  await page.waitForTimeout(500);

  /* ---------- 1. разбор у каждого пункта диагностики ---------- */
  const diag = await page.evaluate(()=>{
    VG.start({campaign:false, profile:'balcony', crop:'tomato', site:'ekb'});
    VG.freeze(true);
    const w = world;
    // собираем «плохой» мир: пустой бак, нет удобрений, тесно по свету
    w.stock.waterM3 = 0; w.stock.fertKg = 0; w.moist = 18; w.co2 = 380;
    const d = diagnose(w);
    const items = d.items.map(it=>({text:it.text, why:it.why||'', risk:it.risk||'', action:it.action||''}));
    renderAll();
    const box = $('diagnosis');
    const details = box.querySelectorAll('details').length;
    const labels = {why:/Причина:/.test(box.textContent), risk:/Последствие:/.test(box.textContent),
                    action:/Действие:/.test(box.textContent), summary:/Почему так и что делать/.test(box.textContent)};
    return {n:items.length, items, details, labels};
  });
  ok(diag.n > 0, 'диагностика нашла ограничения', diag.n + ' пт.');
  ok(diag.items.every(i=>i.why.length > 10), 'у каждого пункта есть причина',
     diag.items.map(i=>i.why ? 'ok' : 'нет').join(','));
  ok(diag.items.every(i=>i.risk.length > 10), 'у каждого пункта есть последствие');
  ok(diag.items.every(i=>i.action.length > 10), 'у каждого пункта есть действие');
  ok(diag.details === diag.n, 'каждый пункт раскрывается в панели', diag.details+'/'+diag.n);
  ok(diag.labels.why && diag.labels.risk && diag.labels.action, 'подписи «Причина / Последствие / Действие» на месте');
  ok(diag.labels.summary, 'заголовок раскрытия объясняет, зачем его открывать');

  /* ---------- 2. спокойный мир не выдумывает разборов ---------- */
  const calm = await page.evaluate(()=>{
    VG.start({campaign:false, profile:'farm', crop:'tomato'});
    VG.freeze(true);
    const w = world;
    w.stock.waterM3 = 50; w.stock.fertKg = 50; w.moist = 55; w.co2 = 700;
    w.disease = 0; w.pest = {active:false, level:0}; w.stress = 0;
    renderAll();
    const box = $('diagnosis');
    const items = diagnose(w).items;
    return {n:items.length, bad:items.filter(i=>i.sev==='bad').length,
            empty:/у своего предела/.test(box.textContent)};
  });
  ok(calm.bad === 0, 'в хорошем сезоне панель не выдумывает аварий', 'пунктов: '+calm.n+', плохих: '+calm.bad);

  /* ---------- 3. письмо уходит в архив ---------- */
  const arch = await page.evaluate(()=>{
    VG.start({campaign:true, profile:'balcony', crop:'tomato'});
    VG.freeze(true);
    const w = world;
    w.money = 600; w.rep = 0; w.day = 8;
    VG.camp.push('cafeTrial');
    const before = {inbox: VG.mail().map(m=>m.id), archive: VG.archive().length};
    VG.answer('cafeTrial', 0);
    const after = {inbox: VG.mail().map(m=>m.id), archive: VG.archive(),
                   again: VG.answer('cafeTrial', 1), seen: w.camp.seen.includes('cafeTrial')};
    renderAll();
    const panel = $('mail');
    const btn = panel.querySelector('[data-mail-arch]');
    return {before, after, btnText: btn ? btn.textContent.replace(/\s+/g,' ').trim() : ''};
  });
  ok(arch.before.inbox.includes('cafeTrial'), 'письмо сначала лежит в почте');
  ok(!arch.after.inbox.includes('cafeTrial'), 'после ответа из почты исчезает');
  ok(arch.after.archive.length === 1 && arch.after.archive[0].id === 'cafeTrial',
     'и попадает в архив кампании', JSON.stringify(arch.after.archive));
  ok(arch.after.archive[0].result && arch.after.archive[0].day > 0,
     'в архиве сохранён выбранный ответ и день', arch.after.archive[0].day + ' · ' + arch.after.archive[0].result);
  ok(arch.after.again === false, 'переиграть решение из архива нельзя');
  ok(/Архив писем · 1/.test(arch.btnText), 'в панели «Почта» появилась кнопка архива', arch.btnText);

  /* ---------- 4. архив открывается и читается ---------- */
  const openArch = await page.evaluate(()=>{
    const tap = (el)=> el.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, button:0}));
    const btn = $('mail').querySelector('[data-mail-arch]');
    tap(btn);
    const modal = $('mailModal');
    const list = modal.querySelectorAll('[data-mail-preview]').length;
    const answers = modal.querySelectorAll('[data-answer]').length;
    const head = /Архив писем/.test(modal.textContent);
    tap(modal.querySelector('[data-mail-preview]'));
    const text = $('mailBox').textContent.replace(/\s+/g,' ');
    return {list, answers, head, showsAnswer:/Ваш ответ/.test(text), noRewrite:/Ответить заново нельзя/.test(text),
            hasOpts: $('mailBox').querySelectorAll('[data-answer]').length,
            body: text.slice(0, 60)};
  });
  ok(openArch.head && openArch.list === 1, 'архив показывает решённые письма списком', openArch.list);
  ok(openArch.answers === 0, 'в архиве нет кнопок ответа');
  ok(openArch.showsAnswer && openArch.hasOpts === 0, 'письмо открывается в режиме чтения с выбранным ответом');
  ok(openArch.noRewrite, 'и честно предупреждает, что переиграть нельзя');

  /* ---------- 5. архив не меняет экономику ---------- */
  const safe = await page.evaluate(()=>{
    const w = world;
    const money = w.money, rep = w.rep, day = w.day;
    $('mailBox').querySelector('[data-mail-arch]') || openMailArchive();
    openMailPreview('cafeTrial');
    return {money: w.money - money, rep: (w.rep||0) - rep, day: w.day - day};
  });
  ok(safe.money === 0 && safe.rep === 0 && safe.day === 0, 'чтение архива ничего не списывает и не двигает день');

  /* ---------- 6. архив переезжает в следующий сезон и не растёт бесконечно ---------- */
  const carry = await page.evaluate(()=>{
    const w = world;
    const snap = carrySnapshot(w);
    const kept = (snap.camp.archive || []).length;
    w.camp.archive = [];
    applyCarry(w, snap);
    const back = (w.camp.archive || []).length;
    // много решений — в снимок попадают только последние сорок
    w.camp.archive = Array.from({length:50}, (_,i)=>({id:'cafeTrial', opt:0, result:'x', day:i+1}));
    const capped = (carrySnapshot(w).camp.archive || []).length;
    return {kept, back, capped};
  });
  ok(carry.kept === 1 && carry.back === 1, 'архив переезжает в новый сезон', carry.back);
  ok(carry.capped === 40, 'в снимок попадают последние 40 решений, а не вся история', carry.capped);

  /* ---------- 7. тост про письмо не врёт ---------- */
  const toastQuiet = await page.evaluate(()=>{
    VG.start({campaign:true, profile:'balcony', crop:'tomato'});
    VG.freeze(true);
    world.money = 600;
    VG.camp.push('cafeTrial');
    VG.answer('cafeTrial', 1);
    return {left: world.mail.map(m=>m.id), answered: world.mail.some(m=>m.id==='cafeTrial')};
  });
  ok(toastQuiet.answered === false, 'отвеченное письмо не остаётся в почте (там только новые)',
     toastQuiet.left.join(',') || 'пусто');

  ok(errs.length === 0, 'ошибок в консоли нет', errs.join(' | ') || 'чисто');
  console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : '\nРазбор диагнозов и архив писем в порядке');
  await b.close();
  process.exit(fails ? 1 : 0);
})();
