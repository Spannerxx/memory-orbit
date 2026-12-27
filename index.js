import {Remote,TypertRemoteService} from '@deepseek-ai/dsh-typert-protocol'
import {modelAdapter} from './src/enrich.js'
import {createHost,spec} from './src/host.js'

export const inject=['storageDomain','workspaceRegistry','sessionPersistence','typertGateway','llm','agentDefaultModel']

export async function apply(ctx) {
  const domain=await ctx.storageDomain.open(spec)
  const host=createHost(domain,ctx.workspaceRegistry,ctx.sessionPersistence,modelAdapter(ctx))
  ctx.effect(()=>async()=>{ await host.stop(); await domain.close() },'memory-orbit: storage')

  const initializers=[]
  class MemoryOrbitHost extends TypertRemoteService {
    constructor(context) {
      super(context,'memoryOrbitHost')
      for (const init of initializers) init.call(this)
    }
    async call(action,payload) {
      if (this.ctx.invocation?.peer?.principal?.kind!=='owner') throw Error('仅限 DSH 宿主所有者访问')
      return host.call(action,payload)
    }
  }
  Remote(MemoryOrbitHost.prototype.call,{kind:'method',name:'call',static:false,private:false,metadata:{},addInitializer:fn=>initializers.push(fn)})
  ctx.plugin(MemoryOrbitHost)
  const warn=error=>ctx.logger.warn('memory-orbit: %s',String(error))
  // Live events are primary. Periodic replay also picks up offline imports.
  ctx.effect(()=>{
    const refresh=()=>{try{host.synchronize()}catch(error){warn(error)}}
    refresh()
    const timer=setInterval(refresh,10*60*1000)
    timer.unref?.()
    return ()=>clearInterval(timer)
  },'memory-orbit: background sync')
  ctx.on('session/event',(session,event)=>{
    try { host.observe(session,event)?.catch(warn) } catch (error) { warn(error) }
  })
  ctx.on('agent/pre-step',async (payload,next)=>{
    const decision=await next()
    try {return host.beforeStep(payload,decision)}
    catch {ctx.logger.warn('memory-orbit: skipped recall');return decision}
  })
  ctx.on('agent/created',async payload=>{ await host.recall(payload).catch(warn) })
}
