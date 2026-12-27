import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

// Simulate DOM events on the built offline entry. No browser or DSH data required.
// Layout, typography and native form controls still need a visual acceptance pass.
const settle=()=>new Promise(resolve=>setImmediate(resolve))
function demo(width) {
  const listeners={},nodes=new Map(),timers=new Map()
  let timer=0
  const canvas=new Proxy({createRadialGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
  const get=key=>{
    if(!nodes.has(key))nodes.set(key,{innerHTML:'',value:'',scrollTop:0,scrollLeft:0,
      setAttribute(k,v){this[k]=v},style:{},scrollWidth:600,clientWidth:width,getContext:()=>canvas,showModal(){this.open=true},
      close(){this.open=false},querySelector:()=>null})
    return nodes.get(key)
  }
  const root={querySelector:get,querySelectorAll:()=>[],addEventListener(k,f){listeners[k]=f}}
  const script=readFileSync(new URL('../preview.html',import.meta.url),'utf8').split('<script>')[1].split('</script>')[0]
  runInNewContext(script,{
    FormData:class {constructor(form){return Object.entries(form.fields)}},
    ResizeObserver:class {observe(){}disconnect(){}},AbortController,
    document:{getElementById:()=>({attachShadow:()=>root})},window:{addEventListener(){}},
    devicePixelRatio:2,setTimeout(fn){timers.set(++timer,fn);return timer},clearTimeout(id){timers.delete(id)}
  })
  return {get,timers,
    escape(isComposing=false){
      listeners.keydown({key:'Escape',target:{id:'query'},isComposing,preventDefault(){},stopPropagation(){}})
    },
    wheel(deltaY,timeStamp,props={}){
      let prevented=false
      listeners.wheel({target:{matches:s=>s==='.sky'},deltaY,deltaX:0,timeStamp,...props,preventDefault(){prevented=true}})
      return prevented
    },
    async click(action,props={}) {
      const control={dataset:{do:action,...props}}
      await listeners.click({target:{matches:()=>false,closest:()=>control}})
      await settle()
    },
    async submit(fields){
      listeners.submit({preventDefault(){},target:{fields,id:'edit'}})
      await settle()
    },
    query(value){
      get('#query').value=value
      listeners.input({target:{id:'query'}})
    }
  }
}

for(const width of [390,1200])test('模拟面板交互 · '+width,async()=>{
  const {get,click,submit,query}=demo(width)
  await settle()
  const main=get('main'),dialog=get('dialog')
  assert.match(main.innerHTML,/<strong>246<\/strong>/)
  await click('view',{value:'month'})
  assert.match(main.innerHTML,/月度洞察/)
  assert.match(main.innerHTML,/<strong>26<\/strong>/)
  await click('field',{value:'person'})
  assert.match(main.innerHTML,/小林/)
  await click('kind',{value:'thought'})
  assert.doesNotMatch(main.innerHTML,/class="entry fact"/)
  await click('clear')
  await click('open',{id:'demo-0'})
  assert.match(dialog.innerHTML,/补写感想/)
  await click('reflect')
  assert.match(dialog.innerHTML,/关于「搭好第一版记忆星盘」/)
  await submit({title:'反馈<img>',body:'闰年测试',kind:'thought',at:'2024-02-29T12:00'})
  assert.match(main.innerHTML,/反馈&lt;img&gt;/)
  await click('search')
  query('闰年')
  assert.match(get('#matches').innerHTML,/1 条结果/)
  await click('open',{id:'new-0'})
  assert.match(dialog.innerHTML,/客观事实 · 搭好第一版记忆星盘/)
  await click('edit')
  await submit({title:'改完了',body:'完成',kind:'thought',at:'2024-02-29T12:00'})
  assert.match(main.innerHTML,/改完了/)
  await click('star',{id:'new-0'})
  assert.match(main.innerHTML,/取消收藏/)
  await click('insight')
  assert.match(dialog.innerHTML,/预览提问/)
  await click('open',{id:'new-0'})
  await click('remove')
  assert.match(dialog.innerHTML,/确认删除/)
  await click('confirm')
  assert.doesNotMatch(main.innerHTML,/改完了/)
  assert.match(main.innerHTML,/还没有记忆/)
})

test('月轮按天切换、跨年、返回整月并保留网页缩放和时间线滚动',async()=>{
  const {get,click,wheel}=demo(980)
  await settle()
  assert.equal(wheel(100,0),false)
  await click('view',{value:'month'})
  const selected=()=>get('.sky')['aria-valuetext']
  assert.match(selected(),/12 月 · 整月/)
  assert.equal(wheel(100,1,{ctrlKey:true}),false)
  assert.equal(wheel(100,2,{target:{matches:()=>false}}),false)
  assert.equal(wheel(24,5),true)
  assert.match(selected(),/整月/)
  wheel(26,10)
  assert.match(selected(),/12 月 17 日/)
  wheel(-1,20,{deltaMode:1})
  assert.match(selected(),/12 月 16 日/)
  for(let i=0;i<10;i++)wheel(100,30+i)
  assert.match(get('.feed').innerHTML,/12月26日 · 2 条/)
  for(let i=0;i<6;i++)wheel(100,45+i)
  assert.match(selected(),/ 1 月 1 日/)
  wheel(-100,60)
  assert.match(selected(),/12 月 31 日/)
  await click('wholeMonth')
  assert.match(selected(),/整月/)
  assert.doesNotMatch(get('main').innerHTML,/dayFocus/)
})

test('关系图切换、演化、冲突确认、来源回看与撤销',async()=>{
  const {get,click}=demo(1100)
  await settle()
  const screen=()=>get('main').innerHTML
  await click('view',{value:'network'})
  assert.match(screen(),/orbitGraph/)
  assert.match(screen(),/自动融合/)
  await click('section',{value:'evolution'})
  assert.match(screen(),/10万元 → 12万元/)
  await click('section',{value:'conflicts'})
  assert.match(screen(),/以近期为准/)
  await click('review',{index:'0',value:'newer'})
  assert.match(screen(),/撤销确认/)
  await click('section',{value:'fusion'})
  assert.match(screen(),/预算为12万元/)
  await click('open',{id:'demo-0'})
  assert.match(get('dialog').innerHTML,/查看记忆关系/)
  await click('connections',{id:'demo-0'})
  await click('section',{value:'conflicts'})
  await click('review',{index:'0',value:''})
  assert.match(screen(),/待确认 1/)
  await click('view',{value:'year'})
  assert.match(screen(),/年度洞察/)
})

test('回顾日历、画像、项目、长期目标、那年今日均可切换',async()=>{
  const {get,click}=demo(390)
  await settle()
  await click('view',{value:'journal'})
  const screen=()=>get('main').innerHTML
  assert.match(screen(),/calGrid/)
  await click('range',{value:'year'})
  assert.match(screen(),/246 条记忆/)
  await click('reviewTab',{value:'profile'})
  assert.match(screen(),/关注领域/)
  await click('reviewTab',{value:'projects'})
  assert.match(screen(),/星盘计划/)
  await click('reviewTab',{value:'goals'})
  assert.match(screen(),/设为目标/)
  await click('goal',{id:'demo-0'})
  assert.match(get('dialog').innerHTML,/保存目标/)
  await click('close')
  await click('reviewTab',{value:'anniversary'})
  assert.match(screen(),/往年今天/)
})

test('全年回放可暂停和继续，切换至月份时清除回放',async()=>{
  const {get,click,timers}=demo(980)
  await settle()
  const control=get('[data-do=replay]')
  assert.match(get('main').innerHTML,/按日回放星盘/)
  await click('replay')
  assert.match(control.innerHTML,/暂停/)
  assert.equal(timers.size,1)
  await click('replay')
  assert.match(control.innerHTML,/继续/)
  assert.equal(timers.size,0)
  await click('replay')
  assert.equal(timers.size,1)
  await click('view',{value:'month'})
  assert.equal(timers.size,0)
  assert.doesNotMatch(get('main').innerHTML,/按日回放星盘/)
})

test('中文输入法组词期间不拦截 Escape，结束后一次按键关闭搜索',async()=>{
  const {get,click,query,escape}=demo(980)
  await settle()
  await click('search')
  query('星盘')
  escape(true)
  assert.equal(get('dialog').open,true)
  escape()
  assert.equal(get('dialog').open,false)
})
