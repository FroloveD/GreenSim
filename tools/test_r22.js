// Раунд 22: площадь «Хобби» 20 м², работающий разбор в карточке рисков,
// нижняя панель в один ряд на десктопе, датчики пиктограммами с подписями.
const { launch } = require('./browser');

let fails = 0;
const ok = (c, m, extra)=>{ if (!c) fails++; console.log((c?'✅ ':'❌ ')+m+(extra!==undefined?' — '+extra:'')); };

(async ()=>{
  const b = await launch();
  const page = await b.newPage({ viewport:{width:1440, height:1000} });
  const errs = [];
  page.on('pageerror', e=>errs.push('PAGEERROR: '+e.message));
  page.on('console', m=>{ if (m.type()==='error') errs.push('CONSOLE: '+m.text()); });

  await page.goto('http://localhost:8080/index.html?r22'+Date.now(), { waitUntil:'domcontentloaded' });
  await page.waitForTimeout(600);

  /* ---------- 1. «Хобби» — 20 м² ---------- */
  const hobby = await page.evaluate(()=>{
    const P = PROFILES.hobby;
    VG.start({profile:'hobby', crop:'tomato'});
    const w = VG.world;
    // постоянные расходы на метр должны быть в одном порядке с соседями
    const perM2 = id => PROFILES[id].fixedDay / PROFILES[id].area;
    return {area:P.area, word:P.note, fixed:P.fixedDay, start:P.start,
            worldArea:w.area, plants:w.plants.length, scale:+w.plantScale.toFixed(2),
            seedStock:w.stock.seeds, water:w.stock.waterM3,
            perM2:['balcony','hobby','farm','agro'].map(id=>[id, +perM2(id).toFixed(3)])};
  });
  ok(hobby.area === 20 && hobby.worldArea === 20, 'площадь «Хобби» — 20 м²', `${hobby.area} м²`);
  ok(!/120/.test(hobby.word), 'описание профиля больше не обещает 120 м²', hobby.word);
  const rates = hobby.perM2.map(x=>x[1]);
  ok(Math.max(...rates) / Math.min(...rates) < 2, 'постоянные расходы на м² у профилей сопоставимы',
     hobby.perM2.map(x=>x[0]+' '+x[1]).join(' · '));
  ok(hobby.plants === 8 && hobby.scale > 0, 'растения пересчитаны под новую площадь',
     `8 шт, масштаб ${hobby.scale} м²/растение`);
  ok(hobby.seedStock <= 80 && hobby.water <= 12, 'стартовый запас не остался на 120 м²',
     `семена ${hobby.seedStock}, вода ${hobby.water} м³`);

  const startCard = await page.evaluate(()=>{
    document.getElementById('start').classList.add('on');
    return document.getElementById('page-start') ? document.getElementById('page-start').textContent : document.body.textContent;
  });
  ok(/20 м²/.test(startCard), 'на экране выбора капитала «Хобби» показан с 20 м²',
     (startCard.match(/Хобби[^|]{0,80}/)||[''])[0].replace(/\s+/g,' ').slice(0,80));

  /* ---------- 2. разбор риска в карточке ---------- */
  await page.evaluate(()=>{ VG.start({profile:'farm', crop:'tomato'}); VG.page('greenhouse'); });
  await page.waitForTimeout(300);
  const clickOpen = await page.evaluate(()=>{
    panelZoom('risks');
    const d = document.querySelector('#zoomBody details[data-risk]');
    if (!d) return {none:true};
    const before = d.open;
    d.querySelector('summary').click();
    return {before, justNow: d.open, key: d.dataset.risk};
  });
  await page.waitForTimeout(200);            // событие toggle приходит отдельной задачей
  const opened = await page.evaluate((key)=>{
    const remembered = openRisks.has(decodeURIComponent(key || ''));
    renderAll(); renderAll();                 // панель перерисовывается несколько раз в секунду
    const d = document.querySelector('#zoomBody details[data-risk]');
    const twin = document.querySelector(`#alerts details[data-risk="${key}"]`);
    return {after: d ? d.open : null, remembered, twinOpen: twin ? twin.open : null};
  }, clickOpen.key);
  ok(!clickOpen.none, 'в карточке рисков есть разбор');
  ok(clickOpen.before === false && clickOpen.justNow === true, 'клик по «разбор» раскрывает его в карточке');
  ok(opened.remembered === true, 'раскрытие запомнено в общем состоянии');
  ok(opened.after === true, 'после перерисовки разбор остаётся раскрытым');
  ok(opened.twinOpen === true, 'панель повторяет состояние карточки');

  await page.evaluate(()=>{ document.querySelector('#zoomBody details[data-risk] summary').click(); });
  await page.waitForTimeout(200);
  const closed = await page.evaluate(()=>{
    renderAll();
    const d = document.querySelector('#zoomBody details[data-risk]');
    return {open:d.open, remembered: openRisks.size};
  });
  ok(closed.open === false && closed.remembered === 0, 'повторный клик сворачивает и забывает разбор');

  ok(errs.length === 0, 'в консоли нет ошибок', errs.slice(0,3).join(' | '));
  console.log('\n' + (fails ? '❌ провалов: '+fails : '✅ все проверки прошли'));
  await b.close();
  process.exit(fails ? 1 : 0);
})();
