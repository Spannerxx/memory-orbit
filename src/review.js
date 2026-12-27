import {dayKey,groups,summary} from './model.js'
import {memoryWeight} from './retrieval.js'

export function reviewRange(anchor,period,step=0){
  const date=new Date(anchor),y=date.getFullYear(),m=date.getMonth(),d=date.getDate()
  const offset=period==='week'?(date.getDay()+6)%7:0
  const bound=n=>period==='year'?new Date(y+n,0,1):period==='month'?new Date(y,m+n,1):
    new Date(y,m,d-offset+n*(period==='week'?7:1))
  const from=bound(step),end=bound(step+1)
  return {from,end,label:period==='year'?from.getFullYear()+' 年':period==='month'?dayKey(from).slice(0,7):
    dayKey(from)+(period==='week'?' 至 '+dayKey(new Date(+end-1)):'')}
}
export function reviewData(all,options,now=new Date()){
  const {range,anchor}=options
  const span=reviewRange(anchor,range)
  const rows=all.filter(r=>!r.deleted&&!r.vault).sort((a,b)=>b.at-a.at)
  const recent=rows.filter(r=>r.at>=+span.from&&r.at<+span.end)
  const onThisDay=rows.filter(r=>{
    const d=new Date(r.at)
    return d.getFullYear()<now.getFullYear()&&d.getDate()===now.getDate()&&d.getMonth()===now.getMonth()
  })
  const projects=groups(rows,r=>r.project?JSON.stringify([r.scope,r.project]):null)
  const goals=rows.filter(r=>r.goal)
  const content=r=>r.body.split('\n\nDSH 回复摘录')[0]
  const suggestions=rows.filter(r=>!r.goal&&/(?:我的目标|我计划|我打算|争取在|计划在|目标是|下一步要|需要完成)/.test(content(r)))
  const profile=[
    ['职业与职责',rows.filter(r=>/(?:我负责|我从事|我的工作是|我的职业|我是.{0,8}(?:师|员|经理|主管|负责人))/.test(content(r)))],
    ['偏好与习惯',rows.filter(r=>r.category==='偏好'||/我喜欢|我习惯|我倾向|我更愿意/.test(content(r)))],
    ['决策记录',rows.filter(r=>r.category==='决策'||/我决定|最终选定/.test(content(r)))],
    ['经常查看',rows.filter(r=>r.views>=2).sort((a,b)=>b.views-a.views)],
    ['低频记忆',rows.filter(r=>!r.starred&&!r.goal&&memoryWeight(r,+now)<.72)]
  ]
  return {span,recent,onThisDay,projects,goals,suggestions,profile,stats:summary(recent)}
}

export function reviewView(data,v,modes,ui){
  const {esc,button,choice,ico}=ui
  const {span,recent,onThisDay,projects,goals,suggestions,profile,stats}=reviewData(data.rows,v)
  const title=r=>esc(r.analysis?.summary||r.body.split('\n\nDSH 回复摘录')[0])
  const open=r=>button('open',r.title,`<small>${dayKey(new Date(r.at))} · ${esc(r.workspace||r.domain)}${r.category?' · '+esc(r.category):''}</small>
    <b>${esc(r.title)}</b><span>${title(r)}</span>`,'evidence reportRow',`data-id="${esc(r.id)}"`)
  const empty=text=>`<p class="hint quiet">${text}</p>`
  const list=(rows,text='这个时段还没有记录')=>rows.length?rows.map(open).join(''):empty(text)
  const rangeBar=`<div class="switch ranges">${[['day','日'],['week','周'],['month','月'],['year','年']].map(([k,l])=>choice('range',k,v.range===k,l)).join('')}</div>`
  const nav=`<div class="row reviewNav">${button('periodBack','前一期',ico('prev'))}<b>${span.label}</b>${button('periodNext','后一期',ico('next'))}${button('today','回到今天','今天','on')}</div>`
  const counts=new Map(groups(data.rows,r=>dayKey(new Date(r.at))).map(([k,l])=>[k,l.length]))
  const base=new Date(v.anchor),year=base.getFullYear(),month=base.getMonth()
  const n=new Date(year,month+1,0).getDate()
  const days=Array.from({length:n},(_,i)=>{
    const d=new Date(year,month,i+1,12),key=dayKey(d),count=counts.get(key)||0
    const selected=d>=span.from&&d<span.end
    const start=i===0?'grid-column:'+((d.getDay()+6)%7+1)+';':''
    return button('calendar',key+' · '+count+' 条',String(i+1),'calDay'+(selected?' selected':'')+(count?' has':''),`data-value="${+d}" style="${start}--amount:${Math.min(.58,.09*count)}"`)
  }).join('')
  const calendar=`<section class="overview calendar"><div class="row"><h2>${year} 年 ${month+1} 月</h2><small>色块越亮，记录越多</small></div><div class="calGrid">${[...'一二三四五六日'].map(l=>'<small>'+l+'</small>').join('')}${days}</div></section>`
  const tabs=[['report','回顾'],['profile','画像'],['projects','项目'],['goals','目标'],['anniversary','那年今日']]
  const section=(name,rows)=>`<details open class="reviewGroup"><summary>${esc(name)} · ${rows.length}</summary>${rows.map(open).join('')}</details>`
  function breakdown(){
    const {ranked}=summary(data.rows)
    return `<h3>关注领域</h3>${ranked.slice(0,8).map(([k,r])=>`<div class="ranking"><span>${esc(k)}</span><div><i style="background:var(--gold);width:${Math.round(100*r.length/ranked[0][1].length)}%"></i></div>${r.length}</div>`).join('')}
      <p class="hint">从已有记录归纳的线索，可点击查看原文。旧记录只降低检索权重，始终保留。</p>`+
      profile.filter(([,r])=>r.length).map(([label,r])=>section(label,r)).join('')
  }
  function projectPanel(){
    if(!projects.length)return empty('编辑记忆并填写项目名称，即可按项目回顾。')
    return projects.map(([,items])=>{
      const first=items[0],decisions=items.filter(r=>r.category==='决策')
      const actions=items.filter(r=>r.goal&&r.goal.progress<100||/待办|下一步|计划在/.test(r.body.split('\n\nDSH 回复摘录')[0]))
      return `<details class="reviewGroup" ${first===projects[0][1][0]?'open':''}><summary>${esc(first.project)} · ${items.length} 条</summary>
        <small>${esc(first.workspace)} · ${decisions.length} 条决策 · ${actions.length} 项跟进</small>
        <h3>最早记录</h3>${open(items.at(-1))}${items.length>1?'<h3>最近进展</h3>'+open(first):''}
        ${decisions.length?section('决策',decisions):''}${actions.length?section('跟进',actions):''}
        <details><summary>全部记录</summary>${items.map(open).join('')}</details></details>`
    }).join('')
  }
  function goalPanel(){
    const progress=r=>`<article class="case">${open(r)}<div class="row"><span>${r.goal.progress}% · ${r.goal.progress===100?'已完成':r.goal.due&&r.goal.due<dayKey(new Date())?'已逾期':'进行中'}</span>
      ${button('goal','更新目标','更新目标','secondary',`data-id="${esc(r.id)}"`)}</div>
      <progress max="100" value="${r.goal.progress}"></progress><small>${esc(r.goal.due||'未设期限')}</small></article>`
    return (goals.length?goals.map(progress).join(''):empty('从任意记忆详情选择「设为目标」，即可跟踪进度。'))+
      (suggestions.length?section('可能的目标，点击核对',suggestions):'')
  }
  const decisions=recent.filter(r=>r.category==='决策')
  const report=()=>recent.length?`<div class="synthesis"><h3>${span.label}</h3>
    <p class="digest">${stats.days} 天共 ${recent.length} 条记忆，涉及 ${stats.ranked.length} 个领域。记录最多的是${esc(stats.ranked[0][0])}（${stats.ranked[0][1].length} 条），有 ${decisions.length} 条决策，${recent.filter(r=>r.goal&&r.goal.progress<100).length} 个进行中的目标。</p>
    ${stats.ranked.slice(0,3).map(([k,items])=>'<h3>'+esc(k)+'</h3>'+open(items[0])).join('')}</div>
    ${decisions.length?section('期间决策',decisions):''}${section('期间记录',recent)}`:empty('这段时间没有记忆。点选日历中亮起的日期查看当天记录。')
  const panels={profile:breakdown,projects:projectPanel,goals:goalPanel,report,anniversary:()=>list(onThisDay,'往年今天还没有记忆。')}
  return `<section class="visual reviewVisual">${modes}${rangeBar}${nav}${calendar}
    <p class="hint">点选日期查看日报 · 画像、项目和目标涵盖全部年份</p></section>
    <aside class="story reviewAside"><div class="switch">${tabs.map(([k,l])=>choice('reviewTab',k,v.tab===k,l)).join('')}</div>
    <div class="feed">${panels[v.tab]()}</div></aside>`
}
