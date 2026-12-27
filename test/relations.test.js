import test from 'node:test'
import assert from 'node:assert/strict'
import {createHost,spec} from '../src/host.js'
import {relationIndex,fusedTopic,claims} from '../src/relations.js'

const note=(id,body,opts={})=>({
  scope:'a',id:String(id),title:'项目记录 '+id,body,at:Number(id)*1000,kind:'fact',project:'Orion',...opts
})

test('跨会话与跨年关联，排除工作区默认名、无关项目和已删除记录',()=>{
  const data=[note(1,'确定目标',{session:'s1'}),note(2,'第二阶段',{session:'s2',at:1800000000000}),
    note(3,'确定目标',{scope:'b'}),note(4,'测试',{deleted:true}),note(5,'完成',{project:'甲',workspace:'甲'}),note(6,'结果',{project:'甲',workspace:'甲',title:'不同标题'})]
  const index=relationIndex(data)
  assert.deepEqual(index.groups.filter(g=>g.rows.length>1).map(g=>g.rows.map(r=>r.id)),[['1','2']])
  assert.equal(index.lookup.has('4'),false)
  assert.equal(index.groups[0].type,'项目')
})
test('人物、经历、主题、感想分别关联，单条记录可参与多个主题',()=>{
  const data=[note(1,'小结',{person:'小林'}),note(2,'进一步验证',{person:'小林',event:'测试'}),
    note(3,'独立复核',{event:'测试',analysis:{topic:'春季试验'}}),note(4,'追加',{analysis:{topic:'春季试验'}}),note(5,'补写',{parent:'1'})]
  const index=relationIndex(data)
  for(const type of ['人物','经历','主题','感想','项目'])assert(index.groups.some(g=>g.type===type))
  assert.equal(index.lookup.get('1').length,3)
})
test('融合提取字段与最新要点，保留所有来源且不更改原文',()=>{
  const rows=[note(3,'负责人：李明'),note(1,'预算为10万元'),note(2,'预算为10万元')]
  const original=JSON.stringify(rows)
  const index=relationIndex(rows)
  const summary=fusedTopic(index.groups[0],index)
  assert.equal(summary.items[0].count,2)
  assert.match(summary.digest,/预算为10万元，负责人为李明/)
  assert.deepEqual(index.groups[0].rows.map(r=>r.id),['1','2','3'])
  assert.equal(JSON.stringify(rows),original)
})
test('预算、偏好、默认模型和开关冲突均有可核对的用户原话',()=>{
  for(const pair of [['预算为1.2万元','预算改为12万元'],['我喜欢绿茶','我不喜欢绿茶'],['默认模型是 A','默认模型改为 B'],['启用数据同步','关闭数据同步']]){
    const index=relationIndex(pair.map((s,i)=>note(i+1,s)))
    assert.equal(index.conflicts.size,1)
    assert.equal(index.groups[0].pending,1)
    assert.equal(fusedTopic(index.groups[0],index).current,undefined)
  }
  assert.equal(claims(note(1,'请查询预算为30万')).size,0)
})
test('问句、假设和助手回复不参与冲突判定，工作区、项目严格隔离',()=>{
  const rows=[note(1,'我喜欢咖啡'),note(2,'我不喜欢咖啡？'),note(3,'如果我不喜欢咖啡'),note(4,'你好\n\nDSH 回复摘录\n我不喜欢咖啡'),
    note(5,'我不喜欢咖啡',{scope:'b'}),note(6,'我不喜欢咖啡',{project:'Other'})]
  assert.equal(relationIndex(rows).conflicts.size,0)
})
test('确认、重启、撤销、收藏与编辑失效均保留原始记忆，拒绝越区或过期写入',async()=>{
  const db={}
  for(const [k,table] of Object.entries(spec.tables)){
    const map=db[k]=new Map()
    map.put=async(id,row)=>map.set(id,table.valueSchema.parse(row))
  }
  const make=()=>createHost({table:k=>db[k]},{list:()=>['a','b'].map(id=>({id,title:id,path:'/'+id}))})
  let host=make()
  for(const row of [note(1,'预算为10万元'),note(2,'预算改为20万元')])await host.call('create',{scope:'a',note:row})
  const state=async()=>relationIndex((await host.call('read',{scope:'all'})).rows)
  const choose=(ix,choice,scope='all')=>{
    const c=[...ix.conflicts.values()][0]
    return host.call('review',{scope,conflict:c.id,before:c.old.row.version,after:c.current.row.version,choice})
  }
  const start=await state()
  await assert.rejects(choose(start,'invalid'))
  await assert.rejects(choose(start,'older','b'))
  await choose(start,'older')
  await assert.rejects(choose(start,'newer'))
  await host.stop()
  host=make()
  for(const [choice,n] of [['older',1],['both',2],['',0],['newer',1]]){
    await choose(await state(),choice)
    const ix=await state(),g=ix.groups[0]
    const fused=fusedTopic(g,ix)
    assert.equal(fused.items.length,n)
    if(choice==='older')assert.doesNotMatch(fused.digest,/20万元/)
    if(choice==='newer')assert.doesNotMatch(fused.digest,/10万元/)
    assert.equal(g.rows.length,2)
    assert.equal(g.pending,choice?0:1)
  }
  const update=async(action)=>{
    const r=(await state()).groups[0].rows[0]
    await host.call(action,{scope:'a',id:r.id,version:r.version,note:{...r,body:'预算为15万元'}})
  }
  await update('star')
  assert.equal((await state()).groups[0].pending,0)
  await update('edit')
  assert.equal((await state()).groups[0].pending,1)
})

test('同一条记忆中的不同字段可分别确认，旧值的重复记录不会回流',()=>{
  const data=[note(1,'预算为10万元'),note(2,'预算为10万元，负责人：张三'),note(3,'预算为20万元，负责人：王五')]
  const first=relationIndex(data)
  assert.equal(first.conflicts.size,2)
  assert.equal(fusedTopic(first.groups[0],first).items.length,0)
  data[2].reviews=[...first.conflicts.values()].map(c=>({field:c.key,other:'2',choice:c.field==='预算'?'newer':'older'}))
  const index=relationIndex(data),summary=fusedTopic(index.groups[0],index)
  assert.match(summary.digest,/负责人为张三/)
  assert.match(summary.digest,/预算为20万元/)
  assert.doesNotMatch(summary.digest,/10万元|王五/)
})
test('同会话短回复保留在演化中，回复关键词只用于主题命名',()=>{
  const data=['继续','插件在哪里','好的，按你说的来'].map((ask,i)=>note(i,ask+'\n\nDSH 回复摘录\n插件注册。预算为20万元',{session:'s',project:'',title:ask}))
  const index=relationIndex(data)
  const g=index.groups[0]
  assert.equal(g.rows.length,3)
  assert.match(g.label,/插件/)
  assert.equal(fusedTopic(g,index).items.length,1)
  assert.doesNotMatch(fusedTopic(g,index).digest,/20万元|继续|好的/)
})
