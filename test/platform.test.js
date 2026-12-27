import {test} from 'node:test'
import assert from 'node:assert/strict'
import {workspaceLookup} from '../src/workspace.js'
import {createHost,spec} from '../src/host.js'
import {archiveJSON,parseArchive} from '../src/archive.js'
import {dayKey} from '../src/model.js'
import {dialDate} from '../src/sky.js'
import {reviewRange} from '../src/review.js'
import {readFileSync} from 'node:fs'

test('Windows 盘符、分隔符、UNC 与 macOS 大小写边界',()=>{
  const lookup=workspaceLookup([
    {id:'d',path:'D:\\项目\\研发 A\\'},{id:'share',path:'\\\\nas\\团队\\项目'},
    {id:'mac',path:'/Users/example/项目 甲/'},{id:'root',path:'E:\\'}
  ])
  assert.equal(lookup('d:/项目/研发 a')?.id,'d')
  assert.equal(lookup('D:\\项目\\研发 A\\.\\')?.id,'d')
  assert.equal(lookup('//NAS/团队/项目/')?.id,'share')
  assert.equal(lookup('e:/')?.id,'root')
  assert.equal(lookup('/Users/example/项目 甲')?.id,'mac')
  for(const dir of ['d:项目/研发 A','D:/项目/研发 A 备份','D:/项目/研发 A/子目录','//nas/其他/项目',
    '/Users/Example/项目 甲','/Users/example/项目 甲\\','E:',null,{},''])assert.equal(lookup(dir),undefined)
  const ambiguous=workspaceLookup([{id:'a',path:'C:/Design'},{id:'b',path:'C:/design'}])
  assert.equal(ambiguous('C:/DESIGN'),undefined)
  assert.equal(ambiguous('C:/design').id,'b')
})

test('跨平台目录匹配用于补录、实时会话和召回，关闭的相邻目录不串区',async()=>{
  const db={}
  for(const [key,table] of Object.entries(spec.tables)){
    const map=db[key]=new Map()
    map.put=async(k,v)=>map.set(k,table.valueSchema.parse(v))
  }
  const registry={list:()=>[{id:'a',title:'甲',path:'C:\\项目 A\\'},{id:'b',title:'乙',path:'C:\\项目 B'}]}
  const events=[
    {type:'user/message',data:{source:{kind:'user'},role:'user',content:[{type:'text',text:'台架标定进度'}]}},
    {type:'assistant/message',data:{message:{content:[{type:'text',text:'已完成'}]}}},
    {type:'turn/end',time:1700000000000,data:{reason:{kind:'completed'}}}
  ]
  const header={cwd:'c:/项目 a',id:'old'}
  const host=createHost({table:k=>db[k]},registry,{list:async()=>[{header}],
    open:async()=>({header:{...header,cwd:'C:\\项目 A'},read:async()=>({events}),close(){}})})
  await host.call('settings',{scope:'b',capture:false})
  await host.call('settings',{scope:'a',capture:true,recall:true})
  await host.flush()
  const rows=(await host.call('read',{scope:'all'})).rows
  assert.equal(rows.length,1)
  await host.call('star',rows[0])
  const session={id:'new',header:{cwd:'c:/项目 a/'}}
  for(const event of events)await host.observe(session,event)
  const seen=[]
  for(const cwd of ['c:/项目 a','C:\\项目 B','C:/项目 A/sub']){
    await host.recall({agent:{id:'another',session:{header:{cwd}},inject:()=>seen.push(cwd)},source:'startup'})
  }
  assert.deepEqual(seen,['c:/项目 a'])
  assert.deepEqual((await host.call('read',{scope:'all'})).rows.map(r=>r.scope),['a','a'])
  await host.stop()
})

test('Windows UTF-8 BOM 和 CRLF 备份保留中文、表情和时间',()=>{
  const entry={at:+new Date(2026,4,5,23,40),kind:'thought',title:'计划 ✨',body:'测试中文\r\n第二行'}
  const json=archiveJSON({rows:[entry]})
  const [note]=parseArchive('\ufeff'+json.replaceAll('\n','\r\n')).notes
  for(const key of Object.keys(entry))assert.equal(note[key],entry[key])
})

test('跨夏令时周报和旋转月轮均按本地日历取值',()=>{
  for(const [month,day] of [[3,8],[11,1],[3,29],[10,25]]){
    const span=reviewRange(new Date(2026,month-1,day,13),'week')
    assert.equal(span.from.getDay(),1)
    assert.equal(dayKey(span.end),dayKey(new Date(2026,month-1,day+1)))
    assert.equal(dayKey(dialDate({year:2026,month,day},1)),dayKey(span.end))
    assert.equal(dayKey(dialDate({year:2026,month,day},-1)),dayKey(new Date(2026,month-1,day-1)))
  }
})

test('构建与安装清单均包含跨平台所需入口',()=>{
  const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
  const pkg=JSON.parse(read('package.json'))
  for(const path of ['index.js','client.js','icon.svg','src/workspace.js','locale/zh.json','locale/en.json',pkg.dsh.bundle.patch]){
    assert.ok(read(path).length)
    assert.ok(pkg.files.includes(path.replace(/^\.\//,'').split('/')[0]))
  }
  assert.ok(!read('client.js').includes('node:crypto'))
  assert.ok(!read('client.js').includes('node:path'))
  assert.ok(read('client.js').includes('Ctrl K'))
})
