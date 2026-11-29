// Раунд 23: механики кампании встроены в обучение (письма, репутация, цель главы,
// переезд, «Сеть», длина сезона) и утеплитель с обогревателем в холодных регионах
// на любой сложности, включая кампанию.
const { launch } = require('./browser');

let fails = 0;
const ok = (c, m, extra)=>{ if (!c) fails++; console.log((c?'✅ ':'❌ ')+m+(extra!==undefined?' — '+extra:'')); };

(async ()=>{
  const b = await launch();
  const page = await b.newPage({ viewport:{width:1440, height:1000} });
  const errs = [];
  page.on('pageerror', e=>errs.push('PAGEERROR: '+e.message));
  page.on('console', m=>{ if (m.type()==='error') errs.push('CONSOLE: '+m.text()); });

  await page.goto('http://localhost:8080/index.html?r23'+Date.now(), { waitUntil:'domcontentloaded' });
  await page.waitForTimeout(600);

  /* ---------- 1. состав тура ---------- */
  const lists = await page.evaluate(()=>{
    VG.start({campaign:true, profile:'balcony', crop:'tomato'});
    const camp = VG.tutor.list();
    // кампанейские шаги больше не все в хвосте: ранний блок стоит после интерфейса,
    // поэтому ищем их по всему туру
    const campOut = {n:camp.length, general:TUTOR.length, extra:camp.length - TUTOR.length,
                     all:camp.map(s=>s.text).join(' | '),
                     read:camp.filter(s=>s.read).length,
                     dots:document.querySelectorAll('#tutorDots i').length};
    VG.start({campaign:false, profile:'farm', crop:'tomato'});
    const free = {n:VG.tutor.list().length, sameAsGeneral: VG.tutor.list().length === TUTOR.length};
    return {campOut, free};
  });
  ok(lists.campOut.general === 13, 'общий тур остался 13 шагов', String(lists.campOut.general));
  ok(lists.campOut.n === 20 && lists.campOut.extra === 7, 'в кампании к ним добавлены 7 шагов про её механики',
     `всего ${lists.campOut.n}`);
  const tail = lists.campOut.all;
  ok(/письм/i.test(tail) && /репутац/i.test(tail), 'шаги объясняют письма и репутацию');
  ok(/цель глав|350/.test(tail) && /переезд/i.test(tail), 'шаги объясняют цель главы и переезд');
  ok(/Сеть|филиал/i.test(tail) && /210/.test(tail), 'шаги объясняют «Сеть» и длину сезона');
  ok(lists.campOut.read === 5, 'пять шагов информационные, два — по действию', String(lists.campOut.read));
  ok(lists.campOut.extra === 7, 'кампанейских шагов ровно семь', String(lists.campOut.extra));
  ok(lists.campOut.dots === 20, 'точек в подсказке столько же, сколько шагов', String(lists.campOut.dots));
  ok(lists.free.sameAsGeneral, 'в свободной игре тур по-прежнему 13 шагов', String(lists.free.n));

  /* ---------- 1б. порядок: ранний блок сразу после интерфейса ---------- */
  const order = await page.evaluate(()=>{
    VG.start({campaign:true, profile:'balcony', crop:'tomato'});
    VG.page('greenhouse');
    const list = VG.tutor.list();
    const at = re => list.findIndex(s=>re.test(s.text));
    const camp0 = {open: at(/Откройте первое письмо/), price: at(/У каждого ответа есть цена/),
                   rep: at(/Репутация двигает/), goal: at(/Цель главы/), move: at(/Переезд платный/),
                   net: at(/«Сеть»/), season: at(/210 дней/), buy: at(/термометр/), n: list.length};
    // пустой ящик: шаг про письмо не должен висеть, пока писем нет
    const saved = world.mail.slice();
    world.mail.length = 0;
    const empty = {n: VG.tutor.list().length,
                   hasEarly: VG.tutor.list().some(s=>/Откройте первое письмо/.test(s.text))};
    // письмо пришло посреди тура: список пересобрался, но игрок остался на своём шаге
    tutorStep = VG.tutor.list().findIndex(s=>/термометр/.test(s.text));
    const textBefore = VG.tutor.list()[tutorStep].text.slice(0,18);
    world.mail.push(saved[0]);
    const after = VG.tutor.list();
    const midTour = {n: after.length, sameStep: after[tutorStep].text.slice(0,18) === textBefore};
    return {camp0, empty, midTour};
  });
  ok(order.camp0.open === 7 && order.camp0.price === 8 && order.camp0.rep === 9,
     'письма, цена выбора и репутация идут сразу после шагов интерфейса',
     `шаги ${order.camp0.open + 1}–${order.camp0.rep + 1} из ${order.camp0.n}`);
  ok(order.camp0.buy > order.camp0.rep, 'и до покупок — успевают объяснить, за что платят',
     `покупки с шага ${order.camp0.buy + 1}`);
  ok(order.camp0.goal > order.camp0.buy && order.camp0.season === order.camp0.n - 1,
     'глава, переезд, «Сеть» и сезон остались в хвосте',
     `глава ${order.camp0.goal + 1}, сезон ${order.camp0.season + 1}`);
  ok(order.empty.n === 17 && order.empty.hasEarly === false,
     'в пустом ящике ранний блок пропускается', `${order.empty.n} шагов`);
  ok(order.midTour.n === 20 && order.midTour.sameStep,
     'когда письмо пришло, список дополняется без потери текущего шага');

  /* ---------- 2. кнопка «понятно» на информационном шаге ---------- */
  const readStep = await page.evaluate(()=>{
    VG.start({campaign:true, profile:'balcony', crop:'tomato'});
    VG.page('greenhouse');
    const list = VG.tutor.list();
    const idx = list.findIndex(s=>s.read);
    tutorStep = idx; tutorDone = false; tutorPanelStep = -1;
    renderTutor();
    const btn = document.getElementById('tutorNext');
    const before = {hidden: btn.hidden, step: tutorStep, header: document.getElementById('tutorStep').textContent};
    btn.click();
    const after = {step: tutorStep, hidden: document.getElementById('tutorNext').hidden};
    return {idx, before, after, text: list[idx].text.slice(0,40)};
  });
  ok(readStep.before.hidden === false, 'на информационном шаге видна кнопка «понятно»', readStep.text);
  ok(/из 20/.test(readStep.before.header), 'счётчик шагов считает и кампанейские', readStep.before.header);
  ok(readStep.after.step === readStep.idx + 1, 'кнопка переводит на следующий шаг', `${readStep.before.step} → ${readStep.after.step}`);

  const autoSkip = await page.evaluate(()=>{
    // информационный шаг не должен проскакивать сам, даже если условие шага выполнено
    VG.start({campaign:true, profile:'balcony', crop:'tomato'});
    const idx = VG.tutor.list().findIndex(s=>s.read);
    tutorStep = idx; tutorDone = false;
    for (let i=0;i<5;i++) tutorTick();
    return {idx, step: tutorStep, done: tutorDone};
  });
  ok(autoSkip.step === autoSkip.idx && autoSkip.done === false,
     'сам по себе информационный шаг не закрывается', `шаг ${autoSkip.step}`);

  /* ---------- 3. шаг про письмо закрывается открытием письма ---------- */
  const mailStep = await page.evaluate(()=>{
    VG.start({campaign:true, profile:'balcony', crop:'tomato'});
    VG.page('greenhouse');
    const list = VG.tutor.list();
    const idx = list.findIndex(s=>/Откройте первое письмо/.test(s.text));
    tutorStep = idx; tutorDone = false; resetTutorFlags();
    const before = {step: tutorStep, flag: tutorFlags.mail, letters: world.mail.length};
    const letter = world.mail[0];
    if (letter) openMail(letter.id);
    tutorTick();
    return {idx, before, after: {step: tutorStep, flag: tutorFlags.mail}};
  });
  ok(mailStep.before.letters > 0, 'в кампании есть письмо для шага', String(mailStep.before.letters));
  ok(mailStep.after.flag === true, 'открытие письма ставит отметку обучения');
  ok(mailStep.after.step === mailStep.idx + 1, 'и шаг закрывается сам', `${mailStep.before.step} → ${mailStep.after.step}`);

  /* ---------- 4. шаг про выбор закрывается ответом ---------- */
  const answerStep = await page.evaluate(()=>{
    const list = VG.tutor.list();
    const idx = list.findIndex(s=>/У каждого ответа есть цена/.test(s.text));
    tutorStep = idx; tutorDone = false;
    const before = {answered: VG.tutor.answered(), step: tutorStep};
    const m = world.mail[0];
    if (m) VG.answer(m.id, 0);
    tutorTick();
    return {idx, before, after: {answered: VG.tutor.answered(), step: tutorStep}};
  });
  ok(answerStep.before.answered === 0, 'до ответа счётчик пуст');
  ok(answerStep.after.answered === 1, 'ответ на письмо считается', String(answerStep.after.answered));
  ok(answerStep.after.step === answerStep.idx + 1, 'шаг про выбор закрывается ответом');

  /* ---------- 5. комплект в холодном регионе ---------- */
  const kit = await page.evaluate(()=>{
    const mk = (o)=>makeWorld(Object.assign({profile:'balcony', crop:'tomato'}, o));
    const s = w => ({film:!!w.has.windowFilm, heat:!!w.has.heatBoost, kit:(w.startKit||[]).length,
                     logged: w.log.some(l=>/холодн/i.test(l.m))});
    return {
      winter: {ekb:+winterTemp({region:'uralsib'}).toFixed(1), spb:+winterTemp({region:'north'}).toFixed(1),
               south:+winterTemp({region:'south'}).toFixed(1)},
      coldNormalCampaign: s(mk({difficulty:'normal', site:'ekb', campaign:true})),
      coldHardFree: s(mk({difficulty:'hard', site:'murmansk'})),
      southNormalCampaign: s(mk({difficulty:'normal', site:'krasnodar', campaign:true})),
      southHard: s(mk({difficulty:'hard', site:'sochi'})),
      southEasy: s(mk({difficulty:'easy', site:'sochi'})),
      farmCold: s(mk({profile:'farm', difficulty:'normal', site:'ekb'}))
    };
  });
  ok(kit.winter.ekb < -4 && kit.winter.south > 0, 'зимы регионов считаются из норм',
     `Екб ${kit.winter.ekb} °C, юг ${kit.winter.south} °C`);
  ok(kit.coldNormalCampaign.film && kit.coldNormalCampaign.heat, 'кампания, обычная сложность, Екб: комплект есть');
  ok(kit.coldNormalCampaign.logged, 'в журнале объяснено, что регион холодный');
  ok(kit.coldHardFree.film && kit.coldHardFree.heat, 'жёсткая сложность в Мурманске: комплект тоже есть');
  ok(!kit.southNormalCampaign.film && !kit.southNormalCampaign.heat, 'кампания на юге: комплекта нет');
  ok(!kit.southHard.film && !kit.southNormalCampaign.kit, 'жёсткая на юге: комплекта нет');
  ok(kit.southEasy.film, 'на лёгкой сложности комплект есть и на юге');
  ok(!kit.farmCold.film, 'ферме комплект не положен — только балкону');

  const startHint = await page.evaluate(()=>{
    document.getElementById('start').classList.add('on');
    return document.body.textContent;
  });
  ok(/холодном регионе/i.test(startHint), 'на стартовой форме сказано про холодный регион');

  ok(errs.length === 0, 'в консоли нет ошибок', errs.slice(0,3).join(' | '));
  console.log('\n' + (fails ? '❌ провалов: '+fails : '✅ все проверки прошли'));
  await b.close();
  process.exit(fails ? 1 : 0);
})();
