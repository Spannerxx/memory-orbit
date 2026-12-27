import test from 'node:test'
import assert from 'node:assert/strict'
import {createHost,spec} from '../src/host.js'
import {filterRows} from '../src/model.js'

function turn(start=0,ask='我希望插件支持手工记录') {
  return [
    {seq:start,type:'user/message',data:{role:'user',source:{kind:'user'},content:[{type:'text',text:ask}]}},
    {seq:start+1,type:'assistant/message',data:{message:{content:[{type:'text',text:'已增加手工记录'}]}}},
    {seq:start+2,time:1700000000000+start,type:'turn/end',data:{reason:{kind:'completed'}}}
  ]
}
function setup(log=turn()){
  const db={}
  for(const [key,t] of Object.entries(spec.tables)){
    const m=new Map()
    m.put=async(k,v)=>m.set(k,t.valueSchema.parse(v))
    db[key]=m
  }
  const space={id:'w',path:'/w',sessionIds:['s']}
  const session={id:'s',header:{id:'s',cwd:'/w',createdAt:1000}}
  const reads=[],closed=[]
  const persistence={async open(id,access){
    assert.equal(access,'read')
    if(id==='broken')throw Error('read error')
    return {header:{...session.header,id,cwd:id==='other'?'/another':'/w',origin:id==='child'?'subagent':undefined},
      async read(offset,limit){reads.push([id,offset]);return {events:log.slice(offset,offset+limit)}},
      async close(){closed.push(id)}}
  }}
  const open=()=>createHost({table:key=>db[key]},{list:()=>[space]},persistence)
  const sync=async h=>{
    await h.call('read',{scope:'w',sync:true})
    await h.flush()
    return h.call('read',{scope:'w'})
  }
  return {open,sync,log,db,space,session,reads,closed}
}
test('首次自动补录，实时事件和历史记录并发时只写一次',async()=>{
  const {open,sync,session,log}=setup()
  const h=open()
  const ready=sync(h)
  for(const event of log)await h.observe(session,event)
  await ready
  const {rows,settings}=await sync(h)
  assert.deepEqual(settings,{capture:true,recall:false})
  assert.equal(rows.length,1)
  assert.equal(rows[0].kind,'thought')
  assert.equal(rows[0].domain,'开发')
  assert.equal(rows[0].at,log.at(-1).time)
})
test('重复回填保留手工改动，重启后不会重建已删除的自动记忆',async()=>{
  const {open,sync,db}=setup()
  const h=open(), r=(await sync(h)).rows[0]
  const manual=await h.call('create',{note:{...r,title:'手写'}})
  assert.equal(manual.rows.length,2)
  await h.call('edit',{...r,note:{...r,body:'改过',at:+new Date(1970,0,2,12)}})
  const next=open()
  const {rows}=await sync(next)
  const auto=filterRows(rows,{source:'auto',year:1970,search:''})
  assert.equal(auto.length,1)
  assert.equal(auto[0].body,'改过')
  await next.call('delete',auto[0])
  const after=await sync(open())
  assert.equal(after.rows.length,1)
  assert.equal(after.rows[0].title,'手写')
  assert.equal(after.rows[0].session,'')
  assert.equal(db.notes.get(r.id).body,undefined)
})
test('按批读跨页对话，未完成的轮次在下次补齐，跳过子会话与其他工作区',async()=>{
  const {open,sync,log,space,reads,closed}=setup([...Array(127).fill({type:'tool/result'}),...turn(127),...turn(130,'请介绍项目').slice(0,2)])
  space.sessionIds.push('other','broken','child')
  const h=open()
  const first=await sync(h)
  assert.equal(first.sync.failed,1)
  assert.equal(first.rows.length,1)
  assert.deepEqual(reads,[['s',0],['s',128]])
  assert.deepEqual(closed,['s','other','child'])
  log.push(turn(130).at(-1))
  const second=await sync(h)
  assert.equal(second.rows.length,2)
  assert.equal(second.rows[0].kind,'fact')
  assert.deepEqual(reads.at(-1),['s',130])
})
test('关闭自动生成不会读取会话，开启后自动补录，个人笔记不参与',async()=>{
  const {open,sync,reads}=setup()
  const h=open()
  await h.call('settings',{scope:'w',capture:false})
  await h.call('read',{scope:'personal',sync:true})
  assert.equal((await sync(h)).rows.length,0)
  assert.equal(reads.length,0)
  await h.call('settings',{scope:'w',capture:true})
  await h.flush()
  assert.equal((await h.call('read')).rows.length,1)
})
