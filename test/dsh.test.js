import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openSync,existsSync,readSync,closeSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {runInNewContext} from 'node:vm'

import {join} from 'node:path'
const candidates=process.platform==='win32'
  ?[process.env.LOCALAPPDATA&&join(process.env.LOCALAPPDATA,'Programs'),process.env.ProgramFiles]
    .filter(Boolean).flatMap(root=>['DeepSeek Harness','deepseek-harness'].map(app=>join(root,app,'resources','app.asar')))
  :['/Applications/DeepSeek Harness.app/Contents/Resources/app.asar']
const asar=process.env.DSH_ASAR||candidates.find(path=>existsSync(path))
if(process.env.DSH_ASAR&&!existsSync(asar))throw Error('DSH_ASAR 路径无效')

// Use only the installed, published Cordis and Typert runtime libraries, in memory.
test('DSH 已安装版本的 Typert @Remote 绑定和所有者权限',{skip:asar?false:'未找到 DSH 应用包，请指定 DSH_ASAR'},async()=>{
  const fd=openSync(asar,'r')
  const bytes=(offset,n)=>{
    const b=Buffer.alloc(n)
    assert.equal(readSync(fd,b,0,n,offset),n)
    return b
  }
  const header=bytes(0,16)
  const pos=8+header.readUInt32LE(4)
  const index=JSON.parse(bytes(16,header.readUInt32LE(12)).toString())
  const manifest=index.files['package.json']
  const version=JSON.parse(bytes(pos+Number(manifest.offset),manifest.size)).version
  console.log('DSH',version,process.platform,process.arch)
  if(process.env.DSH_EXPECT_VERSION)assert.equal(version,process.env.DSH_EXPECT_VERSION)
  const packages=index.files.dsh.files.node_modules.files['@deepseek-ai'].files
  const manifestJSON=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'))
  for(const name of manifestJSON.dsh.client.inject){
    const key=name.split('/')[1]
    assert.ok(packages[key]?.files.lib.files['client.js'],name)
  }
  for(const name of ['workspace','storage-domain','session-persistence','session','agent-loop','agent-default-model','llm','typert-protocol']){
    assert.ok(packages['dsh-'+name]?.files.lib.files['index.js'],name)
  }
  const libs=['dsh-typert-protocol','cordis','cosmokit','dsh-error','dsh-util-values']
  const hook=registerHooks({
    resolve(id,ctx,next){
      if(libs.some(lib=>id==='@deepseek-ai/'+lib))return {shortCircuit:true,url:'dsh-test:'+id}
      return next(id,ctx)
    },
    load(url,ctx,next){
      if(!url.startsWith('dsh-test:'))return next(url,ctx)
      const parts=('dsh/node_modules/'+url.slice(9)+'/lib/index.js').split('/')
      const entry=parts.reduce((dir,key)=>dir.files[key],index)
      return {format:'module',shortCircuit:true,source:bytes(pos+Number(entry.offset),entry.size)}
    }
  })
  try {
    const {Context}=await import('@deepseek-ai/cordis')
    const {remoteMethods}=await import('@deepseek-ai/dsh-typert-protocol')
    const {apply}=await import('../index.js')
    const handlers={}
    let Service
    await apply({storageDomain:{open:async()=>({table:()=>new Map()})},
      workspaceRegistry:{list:()=>[]},plugin:ctor=>Service=ctor,effect(){},on:(name,fn)=>handlers[name]=fn})
    const service=new Service(new Context())
    assert.equal(service.typertRemote.namespace,'memoryOrbitHost')
    assert.equal(remoteMethods(service).length,1)
    assert.deepEqual(Object.keys(handlers),['session/event','agent/pre-step','agent/created'])
    await assert.rejects(service.call('read',{}),/仅限/)
    const owner={ctx:{invocation:{peer:{principal:{kind:'owner'}}}}}
    assert.equal((await Service.prototype.call.call(owner,'read',{})).scope,'personal')
  } finally {hook.deregister();closeSync(fd)}
})

test('打包后的 Web 插件注册主面板、侧栏和远程描述符',async()=>{
  let descriptor,remote
  runInNewContext(readFileSync(new URL('../client.js',import.meta.url),'utf8'),{window:{__ModuleLoader__:{load:d=>descriptor=d}}})
  assert.equal(descriptor.id,'@local/memory-orbit')
  const slots=[]
  await descriptor.factory(()=>({})).apply({remote:{$mount:async spec=>{remote=spec;return ()=>{}}},
    effect(){},get(){},locale:{bind:()=>k=>k},slots:{inject:(_,f)=>f(),register:d=>slots.push(d)}})
  assert.equal(remote.descriptors[0].id,'memoryOrbitHost/call')
  assert.deepEqual(slots.map(i=>i.name),['main','sidebar.panellist'])
})
