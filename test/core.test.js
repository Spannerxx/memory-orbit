import test from 'node:test'
import assert from 'node:assert/strict'
import {createHost,spec} from '../src/host.js'
import {dayKey,normalize,summary,filterRows,insightDraft} from '../src/model.js'
import {renderSky,dialDate} from '../src/sky.js'

const base={title:'测试记忆',body:'记录输入',kind:'fact',at:new Date(2024,1,29,13).getTime(),domain:'工作',event:'设计',person:'小王'}
const space={id:'a',path:'/a',title:'甲'}
function fixture() {
  const tables={}
  for(const [k,item] of Object.entries(spec.tables)) {
    const map=new Map()
    map.put=async(id,value)=>map.set(id,item.valueSchema.parse(value))
    tables[k]=map
  }
  const registry={list:()=>[space,{id:'b',path:'/b',title:'乙'}]}
  const domain={table:k=>tables[k]}
  return {...createHost(domain,registry),registry,domain}
}
const create=(h,note=base,scope='a')=>h.call('create',{note,scope})
const turn=async(h,{session={id:'s',header:{cwd:'/a'}},ask='问题',answer='结论',kind='completed',source='user'}={})=>{
  h.observe(session,{type:'user/message',data:{role:'user',source:{kind:source},content:[{type:'text',text:ask}]}})
  h.observe(session,{type:'tool/result',data:{text:'工具细节'}})
  h.observe(session,{type:'assistant/message',data:{message:{content:[{type:'thinking',text:'私有推理'},{type:'text',text:answer}]}}})
  await h.observe(session,{type:'turn/end',time:base.at,data:{reason:{kind}}})
  await h.observe(session,{type:'turn/end',time:base.at,data:{reason:{kind}}})
}
test('输入边界、时间、分类校验',()=>{
  for(const invalid of [{at:Infinity},{at:-1},{title:'  '},{body:'a'.repeat(4001)},{kind:'other'},{kind:'__proto__'},{event:'a'.repeat(25)}])
    assert.throws(()=>normalize({...base,...invalid}))
  assert.equal(normalize({...base,domain:''}).domain,'日常')
  assert.equal(dayKey(new Date(base.at)),'2024-02-29')
})
test('工作区、个人笔记、重新打开存储和增删改',async()=>{
  const h=fixture()
  const r=(await create(h)).rows[0]
  assert.equal((await h.call('read',{scope:'b'})).rows.length,0)
  await assert.rejects(h.call('delete',{...r,scope:'b'}))
  await assert.rejects(h.call('settings',{scope:'personal',recall:true}))
  const edit=await h.call('edit',{...r,note:{...base,body:'更新'}})
  assert.equal((await createHost(h.domain,h.registry).call('read')).rows[0].body,'更新')
  await assert.rejects(h.call('star',r))
  assert.equal((await h.call('delete',edit.rows[0])).rows.length,0)
  assert.equal((await create(h,base,'personal')).rows.length,1)
  assert.equal((await h.call('read')).rows.length,0)
})
test('并发修改的旧版本被拒绝，后续可正常读取',async()=>{
  const h=fixture()
  const r=(await create(h)).rows[0]
  const ops=await Promise.allSettled([h.call('star',r),h.call('delete',r)])
  assert.deepEqual(ops.map(r=>r.status),['fulfilled','rejected'])
  assert.equal((await h.call('read')).rows[0].starred,true)
})
test('关联事实限定工作区，删除事实保留感想',async()=>{
  const h=fixture(),r=(await create(h)).rows[0]
  const child={parent:r.id,note:{...base,kind:'thought'}}
  await assert.rejects(h.call('create',{scope:'b',...child}))
  await h.call('create',child)
  const result=await h.call('delete',r)
  assert.equal(result.rows.length,1)
  assert.equal(result.rows[0].parent,r.id)
})
test('关闭采集后暂停写入，仅保存启用工作区的完整人机轮次，并排除工具及推理',async()=>{
  const h=fixture()
  await h.call('settings',{capture:false})
  await turn(h)
  await h.call('settings',{capture:true})
  for(const input of [{kind:'aborted'},{kind:'error'},{source:'memory-orbit'},{ask:'密码：不应存储'},{answer:'token=mock'},{answer:''},{session:{id:'s',header:{cwd:'/a',origin:'subagent'}}},{session:{header:{cwd:'/b'}}}]) await turn(h,input)
  assert.equal((await h.call('read')).rows.length,0)
  await turn(h)
  const rows=(await h.call('read')).rows
  assert.equal(rows.length,1)
  assert.equal(rows[0].session,'s')
  assert.equal(rows[0].body,'问题\n\nDSH 回复摘录\n结论')
})
test('可选召回限定 3 条收藏，跳过恢复、分支和其他工作区',async()=>{
  const h=fixture(),seen=[]
  const agent={id:'next',session:{header:{cwd:'/a'}},inject:m=>seen.push(m)}
  for(let i=0;i<5;i++)await create(h,{...base,title:'测试'+i,starred:i!==4,at:base.at+i})
  await create(h,{...base,title:'另一个',starred:true},'b')
  await h.recall({agent,source:'startup'})
  await h.call('settings',{recall:true})
  await h.recall({agent,source:'resume'})
  await h.recall({agent:{...agent,session:{header:{cwd:'/a',isSeeded:true}}},source:'startup'})
  await h.recall({agent,source:'startup'})
  assert.equal(seen.length,1)
  assert.equal(seen[0].source.kind,'memory-orbit')
  assert.match(seen[0].content[0].text,/测试3.*\n.*测试2.*\n.*测试1/)
  assert.doesNotMatch(seen[0].content[0].text,/另一个|测试4|测试0/)
})
test('搜索、月份、分类、洞察统计和草稿长度',()=>{
  const rows=[base,{...base,kind:'thought',starred:true,at:base.at+5000}]
  const filter={year:2024,month:2,search:'王 输入',field:'event',tag:'设计'}
  assert.equal(filterRows(rows,filter).length,2)
  assert.equal(filterRows(rows,{...filter,starred:true}).length,1)
  assert.equal(filterRows(rows,{...filter,month:3}).length,0)
  assert.equal(summary(rows).days,1)
  assert.equal(summary(rows).facts,1)
  assert.equal(insightDraft(Array(30).fill(base),'2月').split('\n').length,21)
})
test('全年与月度星点可命中，闰年日期和切换边界正确',()=>{
  globalThis.devicePixelRatio=2
  const circles=[]
  const ctx=new Proxy({createRadialGradient:()=>({addColorStop(){}}),arc:(x,y,r)=>circles.push({x,y,r})},{get:(o,k)=>o[k]||(()=>{})})
  const canvas={clientWidth:360,getContext:()=>ctx}
  for (const month of [0,2]){
    circles.length=0
    const pick=renderSky(canvas,[{...base,id:'sample'}],{month,year:2024})
    assert(circles.some(c=>pick(c.x,c.y)?.row?.id==='sample'))
    assert.equal(pick(514,72)?.m,month?3:undefined)
    if(!month)assert.equal(pick(360,55).m,1)
  }
})

test('逐日进退覆盖跨年、闰年、平年及最早、最晚日期',()=>{
  for(const [year,month,day,step,result] of [
    [2024,2,28,1,'2024-02-29'],[2023,2,28,1,'2023-03-01'],
    [2024,3,1,-1,'2024-02-29'],[2026,12,31,1,'2027-01-01'],
    [2027,1,1,-1,'2026-12-31'],[1970,1,1,-1,'1970-01-01'],[9999,12,31,1,'9999-12-31']
  ])assert.equal(dayKey(dialDate({year,month,day},step)),result)
})
test('各月日期和标题留出间隔，指针可命中 15 日及旋转后的刻度',()=>{
  globalThis.devicePixelRatio=2
  const labels=[]
  const ctx=new Proxy({fillText:(s,x,y)=>labels.push({s,x,y}),createRadialGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
  const canvas={clientWidth:390,getContext:()=>ctx}
  for(let month=1;month<=12;month++){
    labels.length=0
    const pick=renderSky(canvas,[],{month,year:2024})
    const day=labels.find(l=>l.s==='15')
    assert(day.y-labels.find(l=>l.s===month+' 月').y>40)
    assert.equal(pick(day.x,day.y).date.getDate(),15)
    const rotated=renderSky(canvas,[],{year:2024,month,day:21})
    assert.equal(rotated(300,157).date.getDate(),21)
  }
})
