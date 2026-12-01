import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await browser.newPage();
const url=process.env.APP_URL??'http://127.0.0.1:4174/typinggame/';
const base=new URL('.',url).pathname;
const errors=[];page.on('pageerror',e=>errors.push(e.message));
async function fixture(altar) {
  await page.goto(url);
  await page.evaluate(async({base,altar})=>{
    const React=(await import(base+'node_modules/.vite/deps/react.js')).default;
    const {createRoot}=(await import(base+'node_modules/.vite/deps/react-dom_client.js')).default;
    const {createDungeonRun,reduceDungeon}=await import(base+'src/game/dungeon/dungeonEngine.ts');
    const {ExplorationPartyPanel}=await import(base+'src/components/dungeon/ExplorationPartyPanel.tsx');
    const {EncounterRoom}=await import(base+'src/components/dungeon/EncounterRoom.tsx');
    const {BuffReward}=await import(base+'src/components/dungeon/BuffReward.tsx');
    const initial=createDungeonRun(42,'exploration-text');
    let run=reduceDungeon({...initial,roomOptions:[{id:'test',type:altar?'altar':'event'}]},{type:'choose',optionId:'test',now:1});
    if(!altar)run={...run,encounter:{...run.encounter,definitionId:'fountain'}};
    run={...run,combat:{...run.combat,party:run.combat.party.map((p,i)=>({...p,currentHp:altar?p.currentHp:i===0?p.currentHp-5:i===1?0:p.currentHp}))}};
    document.getElementById('root').style.display='none';
    const node=document.createElement('div');document.body.append(node);const root=createRoot(node);
    const render=()=>root.render(React.createElement(React.StrictMode,null,React.createElement('main',{className:'game-shell dungeon-shell dungeon-shell--exploration'},
      React.createElement('header',{className:'topbar'},'EXPLORATION HP TEXT'),
      React.createElement('div',{className:'dungeon-room-content'},run.runStatus==='buff_reward'?React.createElement(BuffReward,{run,onChoose:()=>{}}):run.runStatus==='room'?React.createElement(EncounterRoom,{run,onChoose:choiceId=>{run=reduceDungeon(run,{type:'encounter-choice',choiceId,now:2});render();}}):React.createElement('p',null,run.roomMessage)),
      React.createElement(ExplorationPartyPanel,{combat:run.combat}))));
    window.explorationText={render,state:()=>run};render();
  },{base,altar});
  await page.locator('.encounter-choices').waitFor();
}
try {
  for(const width of [1366,390]) {
    await page.setViewportSize({width,height:900});
    await fixture(true);await page.getByRole('button',{name:/Blood Offering/}).click();
    await page.locator('.floating-combat-text').first().waitFor();
    assert.deepEqual(await page.locator('.floating-combat-text').allTextContents(),['-36','-24','-25','-29']);
    assert.equal((await page.evaluate(()=>window.explorationText.state())).runStatus,'buff_reward');
    await page.evaluate(()=>window.explorationText.render());
    assert.equal(await page.locator('.floating-combat-text').count(),4);
    await page.screenshot({path:`/tmp/altar-hp-text-${width}.png`});
    await page.waitForTimeout(1000);assert.equal(await page.locator('.floating-combat-text').count(),0);
    await fixture(false);await page.getByRole('button',{name:/Drink/}).click();
    await page.locator('.floating-combat-text').waitFor();
    assert.deepEqual(await page.locator('.floating-combat-text').allTextContents(),['+5']);
    console.log(JSON.stringify({width,altar:[-36,-24,-25,-29],eventActualHeal:5,downSkipped:true,rerenderNoDuplicate:true,expiry:true}));
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
