// The graph is a projection, never a new note. Only user text is evidence for a change.
const keyOf=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s，。！？、,!?：:；;]+/gu,'')
const userText=r=>r.body.split('\n\nDSH 回复摘录')[0].trim()
const realProject=r=>keyOf(r.project)!==keyOf(r.workspace)?r.project:''
const byTime=(a,b)=>a.at-b.at||a.id.localeCompare(b.id)
const stamp=r=>r.contentVersion||r.version
export const reviewLabels={older:'以早期为准',newer:'以近期为准',both:'两者并存'}

export function claims(row){
  const values=new Map()
  const add=(field,value,quote)=>{
    if(!keyOf(value)||value.length>60||/^(?:更新|调整|修改|改变|设置|设定|切换)$/.test(value.trim()))return
    values.set(keyOf(field),{field,value:value.trim(),quote})
  }
  for(const raw of userText(row).split(/[。！；;\n]|(?<=[?？])/)){
    if(/[?？]|是否|如果|假如|比如|例如|怎么|要不要|能否|吗$|可能|暂定|计划|建议|应该|考虑|假设|据说/.test(raw.trim()))continue
    for(const part of raw.split(/[，,]/)){
      const text=part.trim().replace(/^(?:我现在|现在|目前|现已|这次|以后|最新|本次|已经|最终|我决定把|把|将)\s*/,'')
      let m=text.match(/^(.{0,20}?)(预算|负责人|项目经理|截止日期|交付日期|上线时间|发布日期|默认模型|默认语言|首选语言|部署方式|项目状态|版本号|数据库|技术栈|主题色|上限|目标日期|数量|单价|所在地|居住地|工作地点|会议时间)\s*(?:调整为|更新为|改成|改为|确定为|设为|变成|是|为|[:：=])?\s*(.{1,60})$/)
      if(m){
        const prefix=m[1].replace(/的$/,'').trim()
        if(/^(不|没有|未|待|未知|多少|什么|应该|需要|可以|怎么|建议)/.test(m[3]))continue
        if(/请|帮忙|查看|查询|检查|讨论|分析|计算|帮我/.test(prefix))continue
        m[3]=m[3].replace(/^(?:从|由).+?(?:改为|调整为|改成)/,'')
        if(/^(从|由)/.test(m[3]))continue
        add((keyOf(prefix)===keyOf(realProject(row))||/^(本项目|项目|我|我的)$/.test(prefix)?'':prefix)+m[2],m[3],text)
        continue
      }
      m=text.match(/^(?:我|我们)?(?:现在|已经|决定|明确)?(不再喜欢|不喜欢|更喜欢|喜欢|不再使用|不使用|使用|不用|采用|不采用|支持|反对|禁止|允许|启用|关闭|开启|禁用)(.{1,32})$/)
      if(m){
        const verb=m[1], subject=m[2].trim()
        const type=/喜欢/.test(verb)?'喜好':/启用|关闭|开启|禁用/.test(verb)?'开关':/支持|反对/.test(verb)?'立场':/禁止|允许/.test(verb)?'权限':'使用'
        add(type+' · '+subject,/^(不|反对|禁止|关闭|禁用)/.test(verb)?'否':'是',text)
        continue
      }
      m=text.match(/^(.{1,20}?)\s*(?:改为|改成|调整为|设置为|[:：=])\s*([^:：=]{1,45})$/)
      if(m&&!/https?|请|帮我|提问|举例|说明|示例|回复|摘要|问题/.test(m[1]))add(m[1],m[2],text)
    }
  }
  return values
}

// Short acknowledgments stay in history. Repeated words in the whole exchange
// are navigation hints only. They never create assertions or resolve conflicts.
const filler=s=>/^(?:继续|接着|在吗|在不在|有人吗|你好呀|您好|嗨|收到没|好的?|嗯+|是的?|可以|对的?|你好|知道了|没问题|按你说的来|就这样|明白了|收到|谢谢|测试|hi|hello|ok|yes|no|test)+$/i.test(keyOf(s))
function contextWords(rows){
  const counts=new Map()
  for(const r of rows){
    const tokens=r.body.match(/插件|安装|启用|设置|配置|打包|重启|加载|记忆|模型|测试|网络|代理|内存|报告|分析|浏览器|API|导出|项目|调试|架构|开发|功能|系统|会话|本地|服务|文档|版本|数据|连接|兼容|桌宠|脚本|可视化|工作区|应用|注册|下载|GitHub|登录|搜索|授权|方案|部署|预算|需求|旅行|设计|标定|验证|控制器|动力总成|软件|硬件|仿真|日记|健康/g)||[]
    for(const term of new Set(tokens))counts.set(term,(counts.get(term)||0)+1)
  }
  return [...counts].filter(([,n])=>n>=2).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([term])=>term)
}
function candidates(r,a){
  const list=[]
  const push=(type,label,key=label)=>{if(keyOf(key))list.push([type,label,keyOf(key)])}
  if(r.parent)push('感想',r.title,'source-'+r.parent)
  if(realProject(r))push('项目',r.project)
  if(r.event&&r.event!=='DSH 会话')push('经历',r.event)
  if(r.analysis?.topic)push('主题',r.analysis.topic)
  for(const c of a.values()){
    if(!realProject(r)&&(c.field.includes(' · ')||/^(默认模型|默认语言|首选语言|居住地|所在地|工作地点)$/.test(c.field)||c.field.length>=5))push('议题',c.field)
  }
  if(r.session)push('会话',r.title,r.session)
  if(r.person)push('人物',r.person)
  if(keyOf(r.title).length>=2&&!filler(r.title))push('同题',r.title)
  for(const term of new Set(userText(r).match(/(?:[\w.-]{3,}(?:插件|项目|平台|系统)|记忆星盘|数据治理|知识图谱|模型切换|模型测试|插件开发|网络环境|内存大小|流水分析|网络连接|离线部署|项目管理|软件架构|自动驾驶|智能体|人工智能|深度学习|本地模型|大模型|桌面宠物|桌宠|[\w-]{4,})/gi)||[])){
    if(!/^\d+$|^(?:http|https|www|this|that|with|help|please|from|what|about|have|test)$/i.test(term))push('关键词',term.slice(0,28))
  }
  return list
}

export function relationIndex(rows){
  const buckets=new Map(),lookup=new Map(),facts=new Map(),groups=[],seen=new Map()
  const sorted=rows.filter(r=>!r.deleted).sort(byTime)
  for(const r of sorted){
    lookup.set(r.id,[])
    const a=claims(r)
    facts.set(r.id,a)
    for(const [type,label,key] of candidates(r,a)){
      const id=JSON.stringify([r.scope,type,type==='会话'?r.session:type==='感想'?r.parent:key])
      if(!buckets.has(id))buckets.set(id,{id,type,label,scope:r.scope,rows:[]})
      const list=buckets.get(id).rows
      if(list.at(-1)!==r)list.push(r)
    }
  }
  const originals=new Map(sorted.map(r=>[r.id,r]))
  for(const g of buckets.values()){
    if(g.type==='感想'){
      const parent=originals.get(g.rows[0].parent)
      if(parent&&parent.scope===g.scope){g.rows.push(parent);g.rows.sort(byTime);g.label=parent.title}
    }
    if(g.rows.length<2)continue
    if(g.type==='会话'){
      const terms=contextWords(g.rows)
      const meaningful=g.rows.filter(r=>!filler(r.title))
      const label=g.rows.find(r=>r.analysis?.topic)?.analysis.topic
      g.terms=terms
      g.label=label||terms.slice(0,3).join(' · ')||meaningful.sort((a,b)=>b.title.length-a.title.length)[0]?.title||'简短对话'
    }
    const signature=JSON.stringify(g.rows.map(r=>r.id))
    const duplicate=seen.get(signature)
    if(duplicate){if(!duplicate.reasons.includes(g.type))duplicate.reasons.push(g.type);continue}
    g.reasons=[g.type]
    seen.set(signature,g)
    groups.push(g)
    for(const r of g.rows)lookup.get(r.id).push(g)
  }
  for(const r of sorted){
    if(lookup.get(r.id).length)continue
    const g={id:JSON.stringify([r.scope,'单条',r.id]),type:'单条',label:r.title,scope:r.scope,rows:[r],reasons:['单条']}
    groups.push(g)
    lookup.get(r.id).push(g)
  }
  const conflicts=new Map()
  for(const g of groups){
    const last=new Map()
    g.changes=[]
    for(const row of g.rows){
      for(const [k,c] of facts.get(row.id)){
        const fieldKey=JSON.stringify([keyOf(realProject(row)),k])
        const prev=last.get(fieldKey)
        last.set(fieldKey,{row,...c})
        if(!prev||keyOf(prev.value)===keyOf(c.value))continue
        // An ambiguous keyword/name alone is insufficient evidence.
        if(!g.reasons.some(t=>!['人物','关键词'].includes(t)))continue
        const id=JSON.stringify([prev.row.id,row.id,k])
        const choice=row.reviews?.find(x=>x.other===prev.row.id&&x.field===k&&x.stamp===stamp(prev.row))?.choice
        const change={id,key:k,field:c.field,old:prev,current:{row,...c},choice}
        conflicts.set(id,change)
        g.changes.push(change)
      }
    }
    g.pending=g.changes.filter(c=>!c.choice).length
  }
  const ranked=g=>g.rows.length<2?0:g.label==='简短对话'?1:['同题','关键词'].includes(g.type)?2:3
  groups.sort((a,b)=>b.pending-a.pending||ranked(b)-ranked(a)||b.rows.length-a.rows.length||b.rows.at(-1).at-a.rows.at(-1).at)
  return {groups,lookup,conflicts,facts}
}

// Keep the selected source, never replace either original. Edits invalidate reviews.
export function reviewedNote(index,payload){
  const c=index.conflicts.get(payload.conflict)
  if(!c||payload.before!==c.old.row.version||payload.after!==c.current.row.version)
    throw Error('关联记忆已变化，请刷新后重新确认')
  if(payload.choice!==''&&!Object.hasOwn(reviewLabels,payload.choice))throw Error('无效的确认选项')
  const row=c.current.row,other=c.old.row.id
  const reviews=(row.reviews||[]).filter(x=>x.other!==other||x.field!==c.key)
  if(payload.choice)reviews.push({field:c.key,other,stamp:stamp(c.old.row),choice:payload.choice})
  return {id:row.id,reviews}
}

export function fusedTopic(group,index){
  const issues=new Set(),lines=new Map(),combined=new Map()
  const denied=new Map(),accepted=new Set()
  const fieldId=(r,k)=>JSON.stringify([r.id,k])
  // Treat repeated identical statements as a single run. A stale duplicate
  // must not silently restore a superseded value in the fused summary.
  const runs=new Map(),runFor=new Map()
  for(const r of group.rows){
    for(const [k,c] of index.facts.get(r.id)){
      const key=JSON.stringify([keyOf(realProject(r)),k])
      let run=runs.get(key)
      if(!run||run.value!==keyOf(c.value)){
        run={value:keyOf(c.value),ids:[]}
        runs.set(key,run)
      }
      const id=fieldId(r,k)
      run.ids.push(id)
      runFor.set(id,run)
    }
  }
  function flag(r,k,mode){
    const id=fieldId(r,k)
    for(const other of runFor.get(id)?.ids||[id]){
      if(mode==='accept')accepted.add(other)
      else if(!denied.has(other)||mode==='pending')denied.set(other,mode)
    }
  }
  for(const c of index.conflicts.values()){
    if(!c.choice){
      flag(c.old.row,c.key,'pending');flag(c.current.row,c.key,'pending')
    }else if(c.choice!=='both'){
      flag(c.old.row,c.key,c.choice==='older'?'accept':'hide')
      flag(c.current.row,c.key,c.choice==='newer'?'accept':'hide')
    }
  }
  for(const r of group.rows){
    if(r.session&&filler(userText(r))&&!r.analysis?.summary)continue
    let partial=false,confirmed=false
    const quotes=[]
    for(const [k,c] of index.facts.get(r.id)){
      const id=fieldId(r,k)
      if(denied.has(id)){
        partial=true
        if(denied.get(id)==='pending')issues.add(r.id)
        continue
      }
      if(accepted.has(id))confirmed=true
      quotes.push(c.quote)
      const key=JSON.stringify([keyOf(realProject(r)),k])
      if(!combined.has(key))combined.set(key,{field:c.field,values:new Map()})
      combined.get(key).values.set(keyOf(c.value),c.value)
    }
    if(partial&&!quotes.length)continue
    const text=partial?quotes.join('，'):r.analysis?.summary||userText(r)||r.title
    const key=keyOf(text)
    const prev=lines.get(key)
    lines.set(key,{text,row:r,count:(prev?.count||0)+1,confirmed:confirmed||prev?.confirmed})
  }
  const items=[...lines.values()].sort((a,b)=>byTime(a.row,b.row))
  const current=items.filter(x=>x.confirmed).at(-1)||items.at(-1)
  const milestones=[items[0],...['决策','偏好','观点','事实'].map(k=>items.filter(x=>x.row.category===k).at(-1)),items.at(-1)]
  const highlights=[...new Set(milestones)].filter(x=>x&&x!==current).sort((a,b)=>byTime(a.row,b.row))
  const brief=s=>s.length>50?s.slice(0,49)+'…':s
  const fields=[...combined.values()].map(c=>c.field+'为'+[...c.values.values()].join('、'))
  const first=items[0],last=items.at(-1)
  const distinct=[...new Set(items.map(x=>x.row.analysis?.topic||x.row.event).filter(t=>t&&t!=='DSH 会话'&&t!==group.label))]
  const sentences=[]
  if(group.terms?.length)sentences.push('对话关键词包括'+group.terms.join('、'))
  if(distinct.length)sentences.push('涉及'+distinct.slice(0,4).join('、'))
  if(fields.length)sentences.push(fields.slice(0,6).join('，'))
  if(items.length>1&&!fields.length){
    sentences.push('最早记录「'+brief(first.text)+'」，最近记录「'+brief(last.text)+'」')
  }else if(items.length===1&&!fields.length)sentences.push(brief(first.text))
  const digest=sentences.join('。')
  return {current,items,highlights,digest,waiting:group.rows.filter(r=>issues.has(r.id)).length}
}
