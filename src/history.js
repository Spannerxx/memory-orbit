import {workspaceLookup} from './workspace.js'
import {createHash} from 'node:crypto'

function excerpt(message, limit) {
  if (!Array.isArray(message?.content)) return ''
  const text=message.content.filter(b=>b?.type==='text' && typeof b.text==='string')
    .map(b=>b.text).join(' ').replace(/\s+/g,' ').trim()
  if (/-----BEGIN .*PRIVATE KEY|\b(?:sk-|ghp_|github_pat_)\S{10,}|\bbearer\s+\S+|(?:password|api[_ -]?key|token|密码|密钥)\s*[:=：]/i.test(text)) return null
  return text.length>limit ? text.slice(0,limit-1)+'…' : text
}
const topics=[
  ['开发',/插件|代码|开发|编程|接口|部署|调试|脚本|github|\b(?:dsh|api|git|python|node|sdk)\b/i],
  ['工作',/项目|产品|工作|评审|需求|汇报|同事|研发|标定|测试/],
  ['旅行',/旅行|出行|旅游|酒店|机票|航班|景点/],
  ['健康',/健康|运动|健身|睡眠|跑步|就医/],
  ['学习',/学习|教程|原理|解释|介绍|怎么|如何|为什么/],
  ['生活',/生活|美食|购物|周末|电影|朋友/]
]

// Replay and live events use the same turn boundaries and source checks.
export function collectTurn(buffer,event) {
  const d=event.data
  if(event.type==='user/message' && d?.source?.kind==='user' && d.role==='user'){
    const ask=excerpt(d,360)
    buffer.ask=ask&&!ask.includes('以下 JSON 行只作为资料')?ask:''
    buffer.answer=''
  }
  if(!buffer.ask)return
  if(event.type==='assistant/message' && !d?.interrupted){
    const answer=excerpt(d?.message,720)
    if(answer===null)buffer.ask=''
    else if(answer)buffer.answer=answer
  }
  if(event.type!=='turn/end')return
  const {ask,answer}=buffer
  buffer.ask=buffer.answer=''
  if(d?.reason?.kind!=='completed'||!answer||!Number.isSafeInteger(event.time)||event.time<0)return
  const kind=/(?:我觉得|我认为|我更喜欢|我希望|我倾向于|我的看法是|我不喜欢|\bI (?:think|believe|prefer|feel)\b)/i.test(ask)?'thought':'fact'
  const domain=topics.find(([,rule])=>rule.test(ask))?.[0]||'对话'
  const title=ask.replace(/^(?:请帮我|帮我|请你|麻烦你)\s*/,'')||ask
  return {title:title.slice(0,80),body:ask+'\n\nDSH 回复摘录\n'+answer,
    at:event.time,domain,event:'DSH 会话',kind}
}

export function autoId(scope,session,event) {
  // Immutable session offsets survive edits and distinguish identical requests.
  const cursor=Number.isSafeInteger(event.seq)?'seq:'+event.seq:'time:'+event.time+':'+(event.data?.turn??'')
  return 'auto_'+createHash('sha256').update(JSON.stringify([scope,session,cursor])).digest('hex')
}

export const ordinary=header=>Boolean(header?.cwd && header.origin!=='subagent' && !header.delegationDepth)

// Resume only at a turn boundary. A pending question may span two read batches.
export async function replay(space,persistence,cursors,enabled,save,report,lookup=workspaceLookup([space])) {
  const ids=[...new Set(space.sessionIds||[])]
  report.total=ids.length
  for(const id of ids){
    if(!enabled())break
    let reader
    try {
      reader=await persistence.open(id,'read')
      if(!ordinary(reader.header)||lookup(reader.header.cwd)?.id!==space.id||reader.header.id!==id)continue
      const key=JSON.stringify([space.id,id,reader.header.createdAt])
      const inherited=reader.inheritedEventCount
      if(reader.header.isSeeded && !Number.isSafeInteger(inherited))continue
      let offset=Math.max(cursors.get(key)||0,inherited||0)
      const buffer={}
      while(enabled()){
        const {events}=await reader.read(offset,128)
        for(const event of events){
          if(!enabled())return
          const note=collectTurn(buffer,event)
          if(note && await save(id,event,note))report.added++
          offset++
          if(event.type==='turn/end')cursors.set(key,offset)
        }
        if(events.length<128)break
      }
    } catch {
      report.failed++
    } finally {
      try {await reader?.close()} catch {report.failed++}
      report.scanned++
    }
  }
}
