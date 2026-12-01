import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:1366,height:768}});
const url=process.env.APP_URL??'http://127.0.0.1:4174/typinggame/';
try {
  for(let attempt=0;attempt<10;attempt++) {
    await page.goto(url);await page.getByRole('button',{name:'GAME START',exact:true}).click();
    if(await page.locator('[data-room-type="battle"]').count())break;
  }
  await page.locator('[data-room-type="battle"]').first().click();
  await page.locator('.typing-line mark').waitFor();
  let ended=false;
  for(let i=0;i<1000;i++) {
    const key=(await page.locator('.typing-line mark').textContent()).trim();
    await page.keyboard.press(key);await page.waitForTimeout(10);
    const count=await page.locator('.enemy-unit').count();
    if(count && await page.locator('.enemy-unit.is-defeated').count()===count) {ended=true;break;}
  }
  assert(ended,'terminal combat picture must be presented before reward');
  assert.equal(await page.locator('.buff-reward').count(),0);
  assert(await page.locator('.floating-combat-text--damage').count()>0,'last hit must remain visible');
  await page.screenshot({path:'/tmp/combat-text-last-hit.png'});
  await page.locator('.buff-reward').waitFor();
  assert.equal(await page.locator('.battle-stage').count(),0);
  assert.equal(await page.locator('.floating-combat-text').count(),0);
  console.log(JSON.stringify({normalDungeon:true,lastHitVisible:true,rewardDeferredOnlyVisually:true,oldTextCleared:true}));
} finally {await browser.close();}
