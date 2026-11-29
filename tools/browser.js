// Один запуск браузера для всех проверок: в песочнице — playwright-core +
// @sparticuz/chromium, в GitHub Actions — обычный playwright со своим chromium.
// Так набор тестов не зависит от того, какой из двух комплектов установлен.
async function launchRaw(){
  // 1) как в песочнице и в лямбдах: свой бинарь chromium
  try {
    const { chromium } = require('playwright-core');
    const chromiumBin = require('@sparticuz/chromium');
    return await chromium.launch({ args: chromiumBin.args, executablePath: await chromiumBin.executablePath(), headless: true });
  } catch (e) {
    if (!/Cannot find module/.test(String(e && e.message))) throw e;
  }
  // 2) как в CI: playwright ставит chromium сам (`npx playwright install chromium`)
  const { chromium } = require('playwright');
  return chromium.launch({ headless: true });
}
/* Обёртка над браузером: по умолчанию страница сразу помечается как «вступление
   и письмо Розы уже видели». Иначе первый же модальный экран перехватывал бы
   клики в проверках, которые вообще не про них. Проверка этих экранов
   (tools/test_r19.js) создаёт страницу с keepOnboarding:true.               */
const SKIP_ONBOARDING = ()=>{
  try {
    localStorage.setItem('vgIntroSeen', '1');
    localStorage.setItem('vgPrologueSeen', '1');
  } catch(e){}
};
async function wrapPage(page, keep){
  if (keep || page.__greensimOnboarding) return page;
  page.__greensimOnboarding = true;
  // addInitScript действует на все последующие переходы страницы; ждём регистрации,
  // иначе первый goto может пройти раньше и вступление перехватит клики
  try { await page.addInitScript(SKIP_ONBOARDING); } catch(e){}
  return page;
}
function wrapContext(ctx, ctxOpts){
  if (ctx.__greensimWrapped) return ctx;
  const raw = ctx.newPage.bind(ctx);
  ctx.newPage = async (opts)=>{
    const keep = !!(opts && opts.keepOnboarding) || !!(ctxOpts && ctxOpts.keepOnboarding);
    return await wrapPage(await raw(opts), keep);
  };
  ctx.__greensimWrapped = true;
  return ctx;
}
function wrapBrowser(browser){
  const rawNewPage = browser.newPage.bind(browser);
  const rawNewContext = browser.newContext.bind(browser);
  browser.newPage = async (opts)=>await wrapPage(await rawNewPage(opts), !!(opts && opts.keepOnboarding));
  browser.newContext = async (opts)=>wrapContext(await rawNewContext(opts), opts);
  return browser;
}

module.exports = { launch: async ()=>wrapBrowser(await launchRaw()) };
