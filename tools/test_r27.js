// Раунд 27: уставка CO₂ на главном экране — рядом с обогревом и вентиляцией,
// с честным «нет клапана», пока обогащение воздуха не куплено.
const { launch } = require('./browser');

let fails = 0;
const ok = (c, m, extra)=>{ if (!c) fails++; console.log((c?'✅ ':'❌ ')+m+(extra!==undefined?' — '+extra:'')); };

(async ()=>{
  const b = await launch();
  const page = await b.newPage({ viewport:{width:1440, height:1000} });
  const errs = [];
  page.on('pageerror', e=>errs.push('PAGEERROR: '+e.message));
  page.on('console', m=>{ if (m.type()==='error') errs.push('CONSOLE: '+m.text()); });

  await page.goto('http://localhost:8080/index.html?r27='+Date.now(), { waitUntil:'domcontentloaded' });
  await page.waitForTimeout(500);

  /* ---------- 1. без клапана строка есть, но погашена ---------- */
  const off = await page.evaluate(()=>{
    VG.start({campaign:false, profile:'balcony', crop:'tomato'});
    VG.freeze(true);
    const w = VG.world; w.has.co2 = false;
    setPage('greenhouse'); renderAll();
    const el = $('mcCo2'), v = $('mcCo2V'), row = $('mcCo2Row');
    return {exists: !!el, disabled: el ? el.disabled : null, label: v ? v.textContent : '',
            offClass: row ? row.classList.contains('off') : null,
            samePanel: !!(document.querySelector('#kctl #mcCo2') && document.querySelector('#kctl #mcHeat'))};
  });
  ok(off.exists, 'на главном экране есть уставка CO₂');
  ok(off.samePanel, 'она стоит в том же блоке, что обогрев и вентиляция');
  ok(off.disabled === true && off.offClass === true, 'без клапана ползунок погашен');
  ok(/нет клапана/.test(off.label), 'и подписан честно: «нет клапана»', off.label);
  const balconyHas = await page.evaluate(()=>{
    const w = VG.world;
    return {maxG: w.env.co2MaxG, has: w.has.co2};
  });
  ok(balconyHas.has === false && balconyHas.maxG === 0,
     'на балконе клапан не предусмотрен — ползунок не обещает лишнего', 'мощность '+balconyHas.maxG);

  /* ---------- 2. с клапаном уставка работает ---------- */
  const on = await page.evaluate(()=>{
    const w = VG.world;
    w.has.co2 = true; w.stock.co2Kg = 50; w.ctrl.co2Set = 600;
    renderAll();
    const el = $('mcCo2'), v = $('mcCo2V');
    const start = {disabled: el.disabled, value: el.value, label: v.textContent};
    el.value = '850';
    el.dispatchEvent(new Event('input', {bubbles:true}));
    const after = {ctrl: w.ctrl.co2Set, label: v.textContent};
    el.dispatchEvent(new Event('change', {bubbles:true}));
    return {start, after};
  });
  ok(on.start.disabled === false, 'после покупки клапана ползунок активен');
  ok(on.start.label === '600 ppm', 'уставка синхронизируется с миром', on.start.label);
  ok(on.after.ctrl === 850, 'движение ползунка пишет уставку в мир', on.after.ctrl);
  ok(on.after.label === '850 ppm', 'подпись обновляется сразу', on.after.label);

  /* ---------- 3. уставка влияет на газ ---------- */
  // у балкона нет клапана вовсе (co2PerM2 = 0), поэтому расход газа смотрим на ферме
  const gas = await page.evaluate(()=>{
    VG.start({campaign:false, profile:'farm', crop:'tomato'});
    VG.freeze(true);
    const w = VG.world;
    w.money = 5000; w.stock.co2Kg = 50;
    w.ctrl.co2Set = 1200; w.hour = 10; w.co2 = 500;
    const before = w.stock.co2Kg;
    for (let i=0;i<40;i++) stepWorld(w, 0.25);
    return {spent: +(before - w.stock.co2Kg).toFixed(2), co2: Math.round(w.co2)};
  });
  ok(gas.spent > 0, 'при высокой уставке клапан действительно травит газ', gas.spent+' кг');
  ok(gas.co2 > 500, 'и концентрация растёт', gas.co2+' ppm');

  /* ---------- 4. уставка не теряется в сохранении ---------- */
  const save = await page.evaluate(()=>{
    const w = VG.world; w.ctrl.co2Set = 725;
    const back = deserializeWorld(serializeWorld(w)).world;
    return back.ctrl.co2Set;
  });
  ok(save === 725, 'уставка CO₂ сохраняется вместе с сезоном', save);

  /* ---------- 5. настройка видна и в карточке «Климат» ---------- */
  const settings = await page.evaluate(()=>{
    setPage('settings'); renderAll();
    const tabs = [...document.querySelectorAll('[data-settings-tab]')].map(b=>b.dataset.settingsTab);
    const panel = document.querySelector('[data-settings-section="climate"]');
    return {tabs, hasSlider: !!(panel && panel.querySelector('#co2')) || /CO₂/.test(panel ? panel.textContent : '')};
  });
  ok(settings.hasSlider, 'во вкладке «Климат» уставка CO₂ тоже на месте');

  ok(errs.length === 0, 'ошибок в консоли нет', errs.join(' | ') || 'чисто');
  console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : '\nУставка CO₂ на главном в порядке');
  await b.close();
  process.exit(fails ? 1 : 0);
})();
