import test from 'node:test'
import assert from 'node:assert/strict'
import {createHost,spec} from '../src/host.js'
import {clusters,filterRows} from '../src/model.js'
import {modelAdapter} from '../src/enrich.js'

const testRow={kind:'fact',title:'周会',body:'确认安排',at:1700000000000}
const turn=ask=>[
  {type:'user/message',data:{role:'user',source:{kind:'user'},content:[{type:'text',text:ask}]}},
  {type:'assistant/message',data:{message:{content:[{type:'text',text:'已确认'}]}}},
  {type:'turn/end',seq:2,time:testRow.at,data:{reason:{kind:'completed'}}}
]
function fixture(model){
  const spaces=['a','b'].map(id=>({id,path:'/'+id,title:'项目'+id,sessionIds:[]}))
  const db={}
  for(const [k,item] of Object.entries(spec.tables)){
    const map=new Map()
    map.put=async(id,value)=>map.set(id,item.valueSchema.parse(value))
    db[k]=map
  }
  const logs={a:turn('项目名：CarKit，负责人：李明。我希望它更轻。'),b:turn('我决定采用本地模式')}
  const header=id=>({id,cwd:'/'+id})
  const persistence={
    list:async()=>Object.keys(logs).map(id=>({header:header(id)})),
    open:async id=>({header:header(id),read:async offset=>({events:logs[id].slice(offset)}),close:async()=>{}})
  }
  const host=createHost({table:k=>db[k]},{list:()=>spaces},persistence,model)
  return {host,logs,db,all:()=>host.call('read',{scope:'all'})}
}

test('全局后台读取未打开的工作区，保留工作区归属与收藏隔离',async()=>{
  const {host,all}=fixture()
  host.synchronize()
  await host.flush()
  const snap=await all()
  assert.equal(snap.sync.total,2)
  assert.equal(snap.rows.length,2)
  const a=snap.rows.find(r=>r.scope==='a')
  assert.deepEqual([a.project,a.person,a.category],['CarKit','李明','偏好'])
  assert.equal(snap.rows.find(r=>r.scope==='b').category,'决策')
  assert.equal(filterRows(snap.rows,{year:2023,search:'李明 CarKit',category:'偏好'}).length,1)
  await host.call('star',{...a,scope:'all'})
  const received=[]
  for(const id of ['a','b']){
    await host.call('settings',{scope:id,capture:true,recall:true})
    await host.recall({agent:{id:'next',session:{header:{cwd:'/'+id}},inject:r=>received.push(id)},source:'startup'})
  }
  assert.deepEqual(received,['a'])
  const edited=await host.call('edit',{...a,scope:'all',version:(await all()).rows.find(r=>r.id===a.id).version,note:testRow})
  assert.equal(edited.rows.find(r=>r.id===a.id).scope,'a')
  await host.call('create',{scope:'all',note:testRow})
  assert.equal((await host.call('read',{scope:'personal'})).rows.length,1)
  await host.call('create',{scope:'all',target:'b',note:testRow})
  assert.equal((await host.call('read',{scope:'b'})).rows.length,2)
})

test('分支只采集新增事件，关闭的工作区不参加全局回填',async()=>{
  const {host,logs,all}=fixture()
  await host.call('settings',{scope:'b',capture:false})
  const {replay}=await import('../src/history.js')
  const saved=[]
  const report={added:0,failed:0,scanned:0}
  await replay({path:'/a',id:'a',sessionIds:['s']},{open:async()=>({
    header:{cwd:'/a',id:'s',isSeeded:true,origin:'side'},inheritedEventCount:3,
    read:async offset=>({events:[...logs.a,...turn('新问题')].slice(offset)}),close:async()=>{}})},
    new Map(),()=>true,async(id,event,note)=>saved.push(note.title),report)
  assert.deepEqual(saved,['新问题'])
  host.synchronize()
  await host.flush()
  assert.deepEqual((await all()).rows.map(r=>r.scope),['a'])
})

test('相似折叠可还原，手写、不同数字和跨工作区的记忆不会被折叠',()=>{
  const a={...testRow,scope:'a',id:'1',session:'s',body:'请确认项目计划\n\nDSH 回复摘录\n项目计划确认已完成，将于周一提交第一版标定文档以及接口测试记录。'}
  const b={...a,id:'2',body:a.body.replace('完成','完成了')}
  const rows=[a,b,{...a,id:'3',scope:'b'},{...a,id:'4',session:''},{...a,id:'5',body:a.body+'2'}]
  const result=clusters(rows)
  assert.equal(result.length,4)
  assert.deepEqual(result[0].similar,['2'])
  assert.equal(rows.length,5)
  assert.equal(a.similar,undefined)
})

test('模型提炼需显式开启，分区、保留原文、忽略手写并能处理分片',async()=>{
  const calls=[]
  const model=modelAdapter({
    agentDefaultModel:{currentSelection:()=>({provider:'fake',model:'test'})},
    llm:{prepareCall:async(config)=>({config,async *stream(o){
      calls.push(o.messages[0].content[0].text)
      const text=JSON.stringify([{index:0,category:'观点',summary:'可能更方便',project:'CarKit',person:'李明',domain:'研发'}])
      yield {type:'reasoning-delta',index:0,text:'忽略'}
      yield {type:'text-delta',index:1,text}
      yield {type:'block-end',index:1,block:{type:'text',text}}
    }})}
  })
  const {host,all}=fixture(model)
  host.synchronize()
  await host.flush()
  assert.equal(calls.length,0)
  await host.call('create',{scope:'a',note:testRow})
  await assert.rejects(host.call('settings',{scope:'a',capture:true,aiModel:'unauthorized'}))
  await host.call('settings',{scope:'a',capture:true,aiModel:'fake/test'})
  await host.flush()
  const snapshot=await all()
  assert.equal(calls.length,1)
  assert(!calls[0].includes('确认安排')&&!calls[0].includes('本地模式'))
  const annotated=snapshot.rows.filter(r=>r.analysis)
  assert.equal(annotated.length,1)
  assert.match(annotated[0].body,/项目名/)
  assert.equal(annotated[0].category,'观点')
  assert.equal(annotated[0].analysis.summary,'可能更方便')
})

test('模型失败时保留本地结果且不自动循环收费',async()=>{
  let calls=0
  const {host,all}=fixture({name:()=>'offline',analyze:async()=>{calls++;throw Error('unavailable')}})
  await host.call('settings',{scope:'a',capture:true,aiModel:'offline'})
  await host.flush()
  host.synchronize()
  await host.flush()
  assert.equal(calls,1)
  assert.equal((await all()).rows.length,2)
  assert.match((await all()).stats[0].error,/暂停/)
})

test('模型连接超时后可在全局重试，清理计时器，不暴露异常原文',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let calls=0
  const {host,all}=fixture({name:()=>'local',analyze:async()=>{
    if(++calls<3)throw Error('connection timeout SECRET')
    return [{category:'事实',summary:'已提炼'}]
  }})
  await host.call('settings',{scope:'a',capture:true,aiModel:'local'})
  await host.flush()
  const error=(await all()).stats[0].error
  assert.match(error,/超时.*自动重试/)
  assert.doesNotMatch(error,/SECRET/)
  t.mock.timers.tick(60000)
  await host.flush()
  assert.equal(calls,2)
  await host.call('retry',{scope:'all'})
  await host.flush()
  assert.equal((await all()).rows.find(r=>r.scope==='a').analysis.summary,'已提炼')
  t.mock.timers.tick(300000)
  assert.equal(calls,3)
  await host.stop()
})

test('DSH 的终止错误优先于部分输出，兼容带思考标签的单条 JSON',async()=>{
  let failure=true
  const model=modelAdapter({
    agentDefaultModel:{currentSelection:()=>({provider:'fake',model:'test'})},
    llm:{prepareCall:async(config,signal,configure)=>({
      config:configure(config,{reasoning:{efforts:[{id:'low'},{id:'high'}]}}),
      async *stream(request){
        assert.equal(request.reasoningEffort,'low')
        yield {type:'text-delta',index:0,text:'<think>内部内容</think>\n```json\n{"index":0,"category":"观点","summary":"摘要"}\n```'}
        yield {type:'finish',reason:failure?{kind:'error',failure:{code:'TIMEOUT',message:'timeout'}}:{kind:'stop'}}
      }
    })}
  })
  const analyze=()=>model.analyze([testRow],'fake/test',new AbortController().signal)
  await assert.rejects(analyze(),e=>e.code==='TIMEOUT')
  failure=false
  assert.equal((await analyze())[0].summary,'摘要')
})
