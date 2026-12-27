const codec=(typeSymbol,parse)=>({mode:'strict',typeSymbol,create:()=>({parse})})
const object=value=>{
  if(!value || typeof value!=='object'||Array.isArray(value))throw Error('无效的记忆数据')
  return value
}
const remoteSpec={package:'@local/memory-orbit',descriptors:[{
  id:'memoryOrbitHost/call',service:'memoryOrbitHost',namespace:'memoryOrbitHost',method:'call',invocation:{kind:'direct'},
  parameters:[
    {name:'action',wire:'action',source:'json',codec:codec('OrbitAction',v=>{if(typeof v!=='string')throw Error('无效操作');return v})},
    {name:'payload',wire:'payload',source:'json',codec:codec('OrbitPayload',object)}
  ],result:codec('OrbitResult',object)
}]}

window.__ModuleLoader__.load({
  id:'@local/memory-orbit',
  factory(require) {
    const React=require('react')
    return {inject:['slots','locale','remote','uiWorkspace'],async apply(ctx) {
      const dispose=await ctx.remote.$mount(remoteSpec)
      ctx.effect(()=>dispose,'memory-orbit: remote')
      const remote=ctx.get('remote.memoryOrbitHost')
      const api={
        async call(action,payload){
          const result=await remote.call(action,payload)
          if(!result?.ok)throw Error(result?.error?.message||'无法连接 DSH 记忆服务')
          return result.value
        },
        source:id=>ctx.uiWorkspace.openSession(id),
        draft:(scope,prompt)=>ctx.uiWorkspace.startSession(scope,{prompt,whenDraftExists:'append'})
      }
      function Panel(){
        const ref=React.useRef(null)
        React.useEffect(()=>mountOrbit(ref.current,api,css,logo),[])
        return React.createElement('div',{ref,style:{height:'100%',width:'100%',minHeight:0,overflow:'hidden'}})
      }
      function Icon({size=18}){
        return React.createElement('span',{style:{display:'inline-flex',width:size,height:size},
          dangerouslySetInnerHTML:{__html:logo.replaceAll('#ffb33d','currentColor').replaceAll('#ffbd52','currentColor')}})
      }
      const ns='memory-orbit'
      ctx.effect(()=>ctx.locale.register(ns,{zh:{'panel.title':'记忆星盘'},en:{'panel.title':'Memory Orbit'}}),'memory-orbit: locale')
      const t=ctx.locale.bind(ns)
      ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:ns,locale:ns},Panel))
      ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({name:'sidebar.panellist',id:ns,order:48,locale:ns,label:()=>t('panel.title')},Icon))
    }}
  }
})
