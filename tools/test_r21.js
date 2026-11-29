// Раунд 21 (стабилизация): скорость и её подсветка после «Продолжить»,
// скрытие 480× в кампании, единая функция paintSpeed, обучение не подсвечивает
// свёрнутые панели, состояние панелей возвращается после шага.
const { launch } = require('./browser');

let fails = 0;
const ok = (c, m, extra)=>{ if (!c) fails++; console.log((c?'✅ ':'❌ ')+m+(extra!==undefined?' — '+extra:'')); };

(async ()=>{
  const b = await launch();
  const page = await b.newPage({ viewport:{width:1440, height:1000} });
  const errs = [];
  page.on('pageerror', e=>errs.push('PAGEERROR: '+e.message));
  page.on('console', m=>{ if (m.type()==='error') errs.push('CONSOLE: '+m.text()); });

  await page.goto('http://localhost:8080/index.html?r21'+Date.now(), { waitUntil:'domcontentloaded' });
  await page.waitForTimeout(600);

  const readSpeed = ()=>page.evaluate(()=>{
    const on = [...document.querySelectorAll('.spd.on')].map(x=>x.dataset.s);
    const turbo = document.querySelector('.spd[data-s="480"]');
    const sp64 = document.querySelector('.spd[data-s="64"]');
    return {speed:+speed, on, turboHidden: !!(turbo && turbo.hidden),
            t64: sp64 ? sp64.title : null, paused};
  });

  /* ---------- 1. в разметке нет заранее активной кнопки ---------- */
  const boot = await readSpeed();
  ok(boot.on.length === 1 && +boot.on[0] === boot.speed,
     'на запуске подсвечена ровно та скорость, на которой идёт игра', `${boot.on} при speed ${boot.speed}`);
  ok(!boot.turboHidden, 'в обычном режиме 480× видна');

  /* ---------- 2. «Продолжить» в обычном сезоне ---------- */
  await page.evaluate(()=>{
    localStorage.setItem('vgSpeed', '1');
    VG.start({profile:'farm', crop:'tomato'});
    VG.world.day = 12; VG.world.money = 900; saveNow(true);
  });
  await page.waitForTimeout(400);
  await page.reload({ waitUntil:'domcontentloaded' });
  await page.waitForTimeout(700);
  const beforeResume = await readSpeed();
  ok(beforeResume.on.length === 1 && +beforeResume.on[0] === 1,
     'после перезагрузки подсветка показывает сохранённую 1×, а не 64× из разметки', `${beforeResume.on}`);
  await page.evaluate(()=>{ const m=document.getElementById('menuContinue'); if (m && !m.hidden) m.click(); else document.getElementById('btnResume').click(); });
  await page.waitForTimeout(800);
  const resumed = await readSpeed();
  ok(resumed.speed === 1 && +resumed.on[0] === 1,
     'после «Продолжить» игра и подсветка на одной скорости — 1×', `speed ${resumed.speed}, on ${resumed.on}`);
  ok(resumed.paused === false, 'сезон продолжается без паузы');
  ok(!resumed.turboHidden, 'в обычном сезоне 480× по-прежнему доступна');

  /* ---------- 3. «Продолжить» в кампании с сохранённой 480× ---------- */
  await page.evaluate(()=>{
    localStorage.setItem('vgSpeed', '480');
    VG.start({campaign:true, profile:'balcony', crop:'tomato'});
    VG.world.day = 9; saveNow(true);
  });
  await page.waitForTimeout(400);
  await page.reload({ waitUntil:'domcontentloaded' });
  await page.waitForTimeout(700);
  await page.evaluate(()=>{ const m=document.getElementById('menuContinue'); if (m && !m.hidden) m.click(); else document.getElementById('btnResume').click(); });
  await page.waitForTimeout(800);
  const camp = await readSpeed();
  ok(camp.speed === 64, 'кампания после «Продолжить» не идёт на 480×', `speed ${camp.speed}`);
  ok(camp.turboHidden, 'кнопка 480× в кампании скрыта сразу после загрузки');
  ok(camp.on.length === 1 && camp.on[0] === '64', 'подсветка стоит на 64×', `${camp.on}`);
  ok(/кампании/.test(camp.t64 || ''), 'подсказка у 64× объясняет потолок кампании', camp.t64);

  /* ---------- 4. клик по скорости ---------- */
  await page.evaluate(()=>{ document.querySelector('.spd[data-s="16"]').click(); });
  const clicked = await readSpeed();
  ok(clicked.speed === 16 && clicked.on[0] === '16', 'клик по 16× переносит подсветку', `${clicked.on}`);
  ok(await page.evaluate(()=>localStorage.getItem('vgSpeed')) === '16', 'выбор скорости запоминается для следующего сезона');

  /* ---------- 5. смена режима: кампания ↔ обычный сезон ---------- */
  const switchMode = await page.evaluate(()=>{
    localStorage.setItem('vgSpeed', '480');
    VG.start({campaign:false, profile:'farm', crop:'tomato'});   // обычный сезон: 480× разрешена
    speed = 480;
    const plain = VG.speed.paint(true);
    const plainHidden = document.querySelector('.spd[data-s="480"]').hidden;
    VG.start({campaign:true, profile:'balcony', crop:'tomato'});
    speed = 480;
    const inCamp = VG.speed.paint(true);
    const campHidden = document.querySelector('.spd[data-s="480"]').hidden;
    return {plain, plainHidden, inCamp, campHidden};
  });
  ok(switchMode.plain === 480 && !switchMode.plainHidden, 'обычный сезон держит 480×');
  ok(switchMode.inCamp === 64 && switchMode.campHidden, 'в кампании 480× срезается до 64× и прячется');

  /* ---------- 6. обучение и свёрнутые панели ---------- */
  const tutor = await page.evaluate(()=>{
    VG.start({campaign:false, profile:'balcony', crop:'tomato'});
    VG.page('greenhouse');
    tutorDone = false; resetTutorFlags();
    // шаг, который целится в панель «Склад»
    const steps = VG.tutor.list();            // список шагов зависит от режима
    const idx = steps.findIndex(s=>{ try { const t=s.target(); return !!(t && t.closest && t.closest('[data-p="stock"]')); } catch(e){ return false; } });
    if (idx < 0) return {idx};
    tutorStep = idx; tutorPanelStep = -1;
    tutorDone = false;
    const stock = document.querySelector('.panel[data-p="stock"]');
    VG.panels.fold(stock, true);                  // игрок свернул склад сам
    const foldedBefore = stock.classList.contains('isFolded');
    renderTutor();                                 // рисование шага
    const unfolded = !stock.classList.contains('isFolded');
    const h = Math.round(stock.getBoundingClientRect().height);
    const litEl = document.querySelector('.tutor-target');
    const lit = !!litEl && litEl.closest('[data-p="stock"]') === stock
                && litEl.getBoundingClientRect().height > 10;
    // шаг сменился — панель должна вернуться в свёрнутый вид игрока
    tutorStep = idx + 1;
    renderTutor();
    const back = stock.classList.contains('isFolded');
    return {idx, foldedBefore, unfolded, h, lit, back,
            prefs: JSON.parse(localStorage.getItem('vgPanelPrefs')||'{}').fold};
  });
  ok(tutor.idx >= 0, 'в обучении есть шаг про панель «Склад»', `шаг ${tutor.idx + 1}`);
  ok(tutor.foldedBefore === true, 'перед шагом склад свёрнут игроком');
  ok(tutor.unfolded === true, 'на время шага панель разворачивается сама');
  ok(tutor.h > 120, 'подсветка попадает в раскрытую панель, а не в заголовок', `${tutor.h}px`);
  ok(tutor.lit === true, 'рамка обучения стоит на кнопке внутри раскрытой панели');
  ok(tutor.back === true, 'после шага панель снова свёрнута, как решил игрок');

  /* ---------- 6б. к цели прокручивается, если она ниже края ---------- */
  const scrolled = await page.evaluate(()=>{
    VG.start({campaign:false, profile:'balcony', crop:'tomato'});
    VG.page('greenhouse');
    const st = document.querySelector('.panel[data-p="stock"]');
    VG.panels.fold(st, true);
    tutorDone = false; resetTutorFlags(); tutorScrollDone.clear();
    tutorStep = VG.tutor.list().findIndex(s=>{ try { const t=s.target(); return !!(t && t.closest && t.closest('[data-p="stock"]')); } catch(e){ return false; } });
    tutorPanelStep = -1;
    renderTutor();
    tutorTick();                       // повторный тик не должен дёргать прокрутку
    const btn = document.getElementById('btnSellAll');
    const r = btn.getBoundingClientRect();
    const col = st.closest('.col');
    return {top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight,
            colScroll: Math.round(col.scrollTop)};
  });
  ok(scrolled.bottom <= scrolled.vh && scrolled.top > 0,
     'к подсвеченной кнопке «Продать всё» обучение прокручивает само',
     `кнопка ${scrolled.top}–${scrolled.bottom} при экране ${scrolled.vh}`);

  /* ---------- 7. обучение при всех свёрнутых панелях ---------- */
  const allFolded = await page.evaluate(()=>{
    VG.start({campaign:false, profile:'balcony', crop:'tomato'});
    VG.page('greenhouse');
    document.querySelectorAll('#dashGrid .col .panel[data-p]').forEach(p=>VG.panels.fold(p, true));
    tutorDone = false; resetTutorFlags(); tutorStep = 0; tutorPanelStep = -1;
    renderTutor();
    const on = document.getElementById('tutor').classList.contains('on');
    const frame = document.getElementById('sceneFrame');
    const frameH = frame ? Math.round(frame.getBoundingClientRect().height) : 0;
    VG.panels.reset();
    return {on, frameH};
  });
  ok(allFolded.on === true, 'со свёрнутыми панелями подсказка остаётся на экране');
  ok(allFolded.frameH > 200, 'рамка сцены меряется по раскрытой сцене', `${allFolded.frameH}px`);

  /* ---------- 8. ошибок нет ---------- */
  ok(errs.length === 0, 'в консоли нет ошибок', errs.slice(0,3).join(' | '));

  console.log('\n' + (fails ? '❌ провалов: '+fails : '✅ все проверки прошли'));
  await b.close();
  process.exit(fails ? 1 : 0);
})();
