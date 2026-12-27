// Exercise the built preview with synthetic data in an isolated browser profile.
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {strict as assert} from 'node:assert'

const require=createRequire(join(process.env.ORBIT_TEST_TOOLS||process.cwd(),'package.json'))
const {chromium}=require('playwright-core')
const win=process.platform==='win32'
const browser=await chromium.launch({channel:win?'msedge':'chrome',headless:true})
try{
  for(const [width,height,scale] of [[1440,900,1],[1024,720,1.25],[390,844,2]]){
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:scale,locale:'zh-CN'})
    page.setDefaultTimeout(12000)
    console.log('Testing',width,height,scale)
    const errors=[]
    page.on('pageerror',error=>{errors.push(error.message);console.error(error.message)})
    const control=name=>page.locator('[data-do="'+name+'"]').first()
    const view=name=>page.locator('[data-do="view"][data-value="'+name+'"]')
    await page.goto(new URL('../preview.html',import.meta.url).href)
    const sky=page.locator('.sky')
    await sky.waitFor()
    const size=await sky.boundingBox()
    assert.ok(size.width>=200&&Math.abs(size.width-size.height)<2)
    assert.ok(await page.locator('.app').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    await control('replay').click()
    await page.getByRole('button',{name:'暂停',exact:true}).click()
    await view('month').click()
    const dial=page.getByRole('slider',{name:'滚动选择日期'})
    await dial.waitFor()
    await dial.evaluate(async canvas=>{
      await Promise.all(canvas.getAnimations().map(a=>a.finished))
      canvas.addEventListener('wheel',e=>console.log('wheel',e.deltaY,e.deltaMode),{once:true})
    })
    page.on('console',msg=>{if(msg.text().startsWith('wheel'))console.log(msg.text())})
    const initial=Number(await dial.getAttribute('aria-valuenow'))
    await dial.hover()
    await page.mouse.wheel(0,120)
    const expectDate=async n=>{
      try{await page.locator('.sky[aria-valuenow="'+n+'"]').waitFor()}
      catch(err){console.log('Expected',n,'actual',await dial.getAttribute('aria-valuenow'),await dial.getAttribute('aria-valuetext'));throw err}
    }
    await expectDate(initial+1)
    await dial.press('ArrowLeft')
    await expectDate(initial)
    await page.keyboard.press(win?'Control+k':'Meta+k')
    await page.locator('#query').fill('星盘')
    await page.locator('#matches .match').first().waitFor()
    await page.keyboard.press('Escape')
    await page.locator('dialog').waitFor({state:'hidden'})
    await view('network').click()
    await page.locator('.orbitGraph').waitFor()
    await view('journal').click()
    await page.locator('.calGrid').waitFor()
    for(const tab of ['profile','projects','goals','anniversary']){
      await page.locator('[data-do="reviewTab"][data-value="'+tab+'"]').click()
      await page.locator('[data-do="reviewTab"][data-value="'+tab+'"][aria-pressed="true"]').waitFor()
    }
    await control('new').click()
    await page.locator('#edit [name=title]').fill('回归测试 ✨')
    await page.locator('#edit [name=body]').fill('中文和 English')
    await page.locator('#edit [name=at]').fill('2026-12-30T12:00')
    await page.locator('#edit .primary').click()
    await page.locator('[data-do=open][data-id=new-0]').first().waitFor()
    assert.deepEqual(errors,[])
    console.log('PASS',process.platform,browser.version(),width,height,scale)
    await page.close()
  }
} finally {await browser.close()}
