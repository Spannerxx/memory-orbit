import test from 'node:test'
import assert from 'node:assert/strict'
import {buildSearch,memoryWeight,safeRecall,recallMatches} from '../src/retrieval.js'
import {createHost,spec} from '../src/host.js'

const now=Date.now(),row=(id,body,options={})=>({id,session:id,scope:'a',version:id,kind:'fact',at:now,title:body,body,...options})
test('本地向量检索支持跨语言、同义词、精确查询与时间衰减',()=>{
  const old=row('a','发动机标定',{at:now-365*86400000})
  const find=buildSearch([old,row('b','旅行计划'),row('c','项目经费')])
  assert.equal(find('engine calibration')[0].row.id,'a')
  assert.equal(find('预算')[0].row.id,'c')
  assert.equal(find('旅行 计划')[0].row.id,'b')
  assert.equal(find('哈哈哈').length,0)
  assert(memoryWeight(old)<memoryWeight({...old,lastSeen:now}))
  assert(memoryWeight(old)<memoryWeight({...old,starred:true}))
})
test('排除私密、密钥、当前会话、未解决冲突，限定三条并去重',()=>{
  const rows=[row('a','我喜欢咖啡'),row('b','我不喜欢咖啡'),row('c','咖啡',{private:true}),row('d','密码：example'),row('e','咖啡')]
  assert.equal(safeRecall(rows,'e').length,0)
  const history=[1,1,2,3,4].map(i=>row(String(i),'插件安装'+i))
  assert.equal(recallMatches(history,'安装扩展').length,3)
  assert.equal(recallMatches(history,'继续').length,0)
})
test('按提问召回只在已开启工作区匹配指定模型并保留原消息',async()=>{
  const db={notes:new Map(),options:new Map()}
  for(const k in db)db[k].put=async(id,r)=>db[k].set(id,spec.tables[k].valueSchema.parse(r))
  for(const r of [row('1','发动机标定'),row('2','发动机测试',{scope:'b'}),row('3','发动机设计',{edited:true}),row('4','发动机仿真',{session:''})])await db.notes.put(r.id,r)
  const h=createHost({table:k=>db[k]},{list:()=>[{id:'a',path:'/a',title:'A'}]},null,{name:()=>'local/test'})
  const step={agent:{id:'new',session:{header:{cwd:'/a'}}},modelSelection:{provider:'local',model:'test'}}
  const d={kind:'accept',messages:[{role:'user',source:{kind:'user'},content:[{type:'text',text:'引擎校准'}]}]}
  assert.equal(h.beforeStep(step,d),d)
  await h.call('settings',{scope:'a',smartModel:'local/test'})
  const out=h.beforeStep(step,d)
  assert.equal(out.messages.length,2)
  assert.match(out.messages[1].content[0].text,/发动机标定/)
  assert.doesNotMatch(out.messages[1].content[0].text,/设计|测试|仿真/)
  assert.equal(h.beforeStep(step,out),out)
  assert.equal(h.beforeStep({...step,modelSelection:{provider:'other',model:'test'}},d),d)
  assert.equal(h.beforeStep(step,{kind:'reject'}).kind,'reject')
  await h.stop()
})
