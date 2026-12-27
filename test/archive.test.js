import test from 'node:test'
import assert from 'node:assert/strict'
import {archiveJSON,archiveMarkdown,parseArchive} from '../src/archive.js'
import {createHost,spec} from '../src/host.js'
import {insightDraft} from '../src/model.js'
import {safeRecall} from '../src/retrieval.js'

function fixture(){
  const db={notes:new Map(),options:new Map()}
  for(const k in db)db[k].put=async(id,r)=>db[k].set(id,spec.tables[k].valueSchema.parse(r))
  const h=createHost({table:k=>db[k]},{list:()=>[{id:'a',path:'/a',title:'A'},{id:'b',path:'/b',title:'B'}]})
  return {db,call:(action,payload)=>h.call(action,{scope:'a',...payload})}
}
const pass='synthetic test phrase'
const note={title:'虚构标题',body:'模拟保密内容',kind:'fact',at:1780000000000,starred:true}
test('加密后移除明文，校验口令和版本，仅查看不落盘，解除后仍为仅本机',async()=>{
  const {db,call}=fixture()
  const {id,version}=(await call('create',{note})).rows[0]
  await assert.rejects(call('lock',{id,version,pass:'tiny'}),/口令/)
  const locked=await call('lock',{id,version,pass})
  assert.equal(locked.rows.length,0)
  assert.equal(locked.locked.length,1)
  const before=JSON.stringify([...db.notes])
  assert.doesNotMatch(before,/虚构标题|模拟保密内容|synthetic/)
  const args={id,version:locked.locked[0].version,pass}
  await assert.rejects(call('peek',{...args,scope:'b'}),/已变更/)
  await assert.rejects(call('peek',{...args,version}),/已变更/)
  await assert.rejects(call('peek',{...args,pass:pass+'x'}),/口令/)
  await assert.rejects(call('star',args),/已变更/)
  assert.equal((await call('peek',args)).note.body,note.body)
  assert.equal(JSON.stringify([...db.notes]),before)
  const unlocked=await call('unseal',args)
  assert.equal(unlocked.rows[0].private,true)
  assert.equal(unlocked.rows[0].body,note.body)
  assert.equal(safeRecall(unlocked.rows,'other').length,0)
  assert.doesNotMatch(insightDraft(unlocked.rows,'本月')+archiveJSON(unlocked)+archiveMarkdown(unlocked.rows),/虚构标题|模拟保密内容/)
})
test('普通与密文备份可跨库恢复，跳过重复项，保留目标，篡改后无法打开',async()=>{
  const {call}=fixture()
  const {id,version}=(await call('create',{note})).rows[0]
  await call('lock',{id,version,pass})
  await call('create',{note:{...note,private:true,title:'本机测试'}})
  const row=(await call('create',{note:{...note,at:note.at+1,title:'明文',body:'普通记录'}})).rows[0]
  const data=await call('goal',{...row,goal:{due:'2027-02-01',progress:35}})
  const archive=archiveJSON(data)
  assert.doesNotMatch(archive+archiveMarkdown(data.rows),/本机测试|模拟保密内容|虚构标题|session|scope/)
  const remote=fixture()
  const restored=await remote.call('restore',{archive,scope:'all'})
  assert.equal(restored.added,2)
  assert.equal(restored.rows[0].scope,'personal')
  assert.equal(restored.rows[0].goal.progress,35)
  assert.ok(restored.rows[0].private)
  assert.equal((await remote.call('restore',{archive,scope:'all'})).added,0)
  const args={...restored.locked[0],pass}
  assert.equal((await remote.call('peek',args)).note.body,note.body)
  const tampered=JSON.parse(archive)
  const box=tampered.sealed[0]
  const bytes=Buffer.from(box.data,'base64')
  bytes[45]^=1
  box.data=bytes.toString('base64')
  const changed=await remote.call('restore',{archive:JSON.stringify(tampered)})
  await assert.rejects(remote.call('peek',{...changed.locked[0],pass}),/损坏/)
})
test('拒绝无效备份，校验失败时不写入前面的记录',async()=>{
  const {db,call}=fixture()
  assert.throws(()=>parseArchive('{'))
  assert.throws(()=>parseArchive('{}'))
  for(const bad of [{notes:[note,{}],sealed:[]},{notes:[note],sealed:[{}]}]){
    await assert.rejects(call('restore',{archive:JSON.stringify({format:'memory-orbit/1',...bad})}))
    assert.equal(db.notes.size,0)
  }
})
