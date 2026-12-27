import {dayKey} from './model.js'
import {fusedTopic,reviewLabels} from './relations.js'

export function networkView(index,view,controls,ui){
  const {esc,button,choice,ico}=ui
  const groups=index.groups
  const g=groups.find(t=>t.rows.some(r=>r.id===view.anchor)&&(!view.group||t.id===view.group))||
    groups.find(t=>t.rows.some(r=>r.id===view.anchor))||groups[0]
  const date=r=>dayKey(new Date(r.at))
  const when=r=>date(r)+' '+new Date(r.at).toTimeString().slice(0,5)
  const sameDay=date(g.rows[0])===date(g.rows.at(-1))
  const open=(r,content,cls)=>button('open',r.title,content,cls,`data-id="${esc(r.id)}"`)
  const clip=(text,n)=>text.length>n?text.slice(0,n)+'…':text
  const intro='<p class="hint">按工作区分别关联，涵盖所有年份。点击星点查看原文。</p>'
  if(!g)return `<section class="visual">${controls}<div class="blank">写下第一条记忆后，这里会显示关系星图。</div></section><aside>${intro}</aside>`
  view.group=g.id
  view.anchor=g.rows.at(-1).id
  const summary=fusedTopic(g,index)
  const pages=Math.ceil(g.rows.length/8)
  view.page=Math.max(0,Math.min(view.page,pages-1))
  const rows=g.rows.slice().reverse().slice(view.page*8,view.page*8+8)
  const points=new Map(rows.map((r,i)=>{
    const a=i*Math.PI*2/rows.length+(rows.length===2?Math.PI/2:0)
    return [r.id,[280+Math.sin(a)*195,222-Math.cos(a)*159]]
  }))
  const line=(p,q,cls)=>`<line class="${cls}" x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}"/>`
  const links=[],alerts=new Set()
  for(const [i,r] of rows.entries()){
    const p=points.get(r.id)
    links.push(line([280,222],p,'ray'))
    for(const s of rows.slice(i+1)){
      if(r.parent===s.id||s.parent===r.id||index.lookup.get(r.id).some(t=>t!==g&&index.lookup.get(s.id).includes(t)))
        links.push(line(p,points.get(s.id),'shared'))
    }
  }
  for(const c of g.changes.filter(x=>!x.choice)){
    const a=c.old.row.id,b=c.current.row.id
    alerts.add(a);alerts.add(b)
    if(points.has(a)&&points.has(b))links.push(line(points.get(a),points.get(b),'dispute'))
  }
  const allPending=[...index.conflicts.values()].filter(c=>!c.choice).length
  const options=groups.map((t,i)=>`<option value="${i}" ${t===g?'selected':''}>${t.pending?'● ':''}${esc([t.rows[0].workspace,t.type,t.label,t.rows.length+' 条'].filter(Boolean).join(' · '))}</option>`).join('')
  const peers=[...new Set(g.rows.flatMap(r=>index.lookup.get(r.id)))].filter(t=>t!==g)
  const info=summary.current
  const citation=(item,label)=>open(item.row,`<small>${label} · ${when(item.row)}${item.count>1?' · 同一表述 × '+item.count:''}</small><span>${esc(item.text)}</span>`,'evidence')
  function fusion(){
    const facts=summary.highlights.map(x=>citation(x,x.row.category||'补充')).join('')
    const other=summary.items.filter(x=>x!==info&&!summary.highlights.includes(x))
    return `<div class="synthesis"><div class="row"><h3>自动融合</h3><small>${g.rows.length} 条来源</small></div>
      ${summary.digest?`<p class="digest">${esc(summary.digest)}</p>`:''}
      ${summary.waiting?`<p class="danger">有 ${summary.waiting} 条含待核对的变化，相关字段暂不采纳。</p>`:''}
      ${info?citation(info,info.confirmed?'已确认':'最近记录'):summary.waiting?'<p>暂无可采纳的内容，请先核对冲突。</p>':'<p class="hint">仅有简短回复，可在演化中查看完整记录。</p>'}
      ${facts}
      ${other.length?`<details><summary>其余 ${other.length} 个要点</summary>${other.map(x=>citation(x,'补充')).join('')}</details>`:''}
      </div>
      ${peers.length?`<h3 class="subheading">相交主题</h3>${peers.map(t=>button('topic',t.label,esc(t.type+' · '+clip(t.label,18))+ico('next',14),'related',`data-index="${groups.indexOf(t)}"`)).join('')}`:''}
      <p class="hint">按主题提取要点，折叠重复表述和简短应答。点击要点查看来源，全部原文保留在演化时间线。</p>`
  }
  function evolution(){
    const timeline=g.rows.map((r,i)=>{
      const changes=g.changes.filter(c=>c.current.row===r)
      const delta=changes.map(c=>`<p class="${c.choice?'':'danger'}">${esc(c.field)} · ${esc(c.old.value)} → ${esc(c.current.value)} · ${c.choice?reviewLabels[c.choice]:'待核对'}</p>`).join('')
      const previous=g.rows[i-1]
      const phase=!i?'起点':changes.length?'变化':userSnippet(previous)===userSnippet(r)?'再次提及':r.category!==previous.category&&r.category?'转为'+esc(r.category):'补充'
      return `<section class="step"><small>${when(r)} · ${phase}</small>${delta}
        ${open(r,`<b>${esc(r.title)}</b><span>${esc(userSnippet(r))}</span>`,'evidence')}</section>`
    })
    return '<div class="history">'+timeline.join('')+'</div>'
  }
  function userSnippet(r){return r.analysis?.summary||r.body.split('\n\nDSH 回复摘录')[0]}
  function conflicts(){
    return '<p class="hint">仅比较明确表述。数值变化也可能是正常更新，请核对原文。选择只影响融合展示，可随时撤销。</p>'+
      (g.changes.length?g.changes.map((c,i)=>{
        const compare=(x,name)=>open(x.row,`<small>${name} · ${when(x.row)}</small><span>${esc(x.quote)}</span>`,'evidence')
        const decide=(key,label)=>button('review',label,label,'secondary',`data-index="${i}" data-value="${key}"`)
        return `<article class="case"><div class="row"><h3>${esc(c.field)}</h3><small class="${c.choice?'':'danger'}">${c.choice?reviewLabels[c.choice]:'待确认'}</small></div>
          ${compare(c.old,'早期')}${compare(c.current,'近期')}
          <div class="actions">${c.choice?decide('','撤销确认'):Object.entries(reviewLabels).map(([key,label])=>decide(key,label)).join('')}</div></article>`
      }).join(''):'<div class="blank">当前主题没有检测到明确冲突</div>')
  }
  return `<section class="visual network">${controls}
    <div class="row topicControls"><label>${ico('folder',16)}<span>${esc(g.type+' · '+g.label)}</span>${ico('down',16)}<select id="topic" aria-label="选择关系主题">${options}</select></label>
    ${allPending?button('pending','查看待确认冲突','待确认 '+allPending,'danger'):''}</div>
    <div class="constellation"><div class="orbitGraph">
      <svg viewBox="0 0 560 444" aria-hidden="true">
        ${[.6,1,1.18].map(scale=>`<ellipse cx="280" cy="222" rx="${195*scale}" ry="${159*scale}"/>`).join('')}
        ${links.join('')}
      </svg>
      <div class="core"><small>${esc(g.type)}</small><b>${esc(clip(g.label,12))}</b><small>${g.rows.length} 条记忆</small></div>
      ${rows.map(r=>{
        const [x,y]=points.get(r.id)
        return button('open',r.title,`<i></i><b>${esc(clip(r.title,9))}</b><time>${sameDay?when(r).slice(-5):date(r).slice(5)}</time>`,'sun '+(alerts.has(r.id)?'alert':r.kind),`data-id="${esc(r.id)}" style="left:${x/5.6}%;top:${y/4.44}%"`)
      }).join('')}
    </div></div>
    <div class="graphKey"><span>主题关系</span><span>多重关联</span><span>待确认</span></div>
    ${pages>1?`<div class="actions">${button('graphPrev','上一组记忆',ico('prev'),'round',view.page?'':'disabled')} ${view.page+1} / ${pages} ${button('graphNext','下一组记忆',ico('next'),'round',view.page+1===pages?'disabled':'')}</div>`:''}
    ${intro}</section>
    <aside class="story">
      <div class="overview"><small>${esc(g.rows[0].workspace||'个人笔记')} · ${esc([...new Set(g.reasons)].join(' / '))}</small>
      <h2>${esc(clip(g.label,40))}</h2><small>${sameDay?date(g.rows[0])+' · '+g.rows.length+' 条记忆':date(g.rows[0])+' — '+date(g.rows.at(-1))}</small></div>
      <div class="switch">${[['fusion','融合'],['evolution','演化'],['conflicts','冲突'+(g.pending?' '+g.pending:'')]].map(([k,label])=>choice('section',k,k===view.section,label)).join('')}</div>
      <div class="feed">${view.section==='fusion'?fusion():view.section==='evolution'?evolution():conflicts()}</div>
    </aside>`
}
