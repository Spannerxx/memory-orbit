import {archiveJSON,archiveMarkdown,parseArchive} from './archive.js'
import {reviewView,reviewRange} from './review.js'
import {buildSearch,memoryWeight} from './retrieval.js'
import {networkView} from './network.js'
import {relationIndex} from './relations.js'
import {clusters, searchable, dayKey, filterRows, fields, kinds, groups, summary, normalize, insightDraft, pad} from './model.js'
import {renderSky,dialDate} from './sky.js'

const glyphs={
  play:'M6 4v16l13-8Z',pause:'M8 5v14m8-14v14',
  plus:'M12 5v14M5 12h14', close:'M6 6l12 12M18 6 6 18',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  settings:'M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0Zm6 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z',
  prev:'m15 6-6 6 6 6', next:'m9 6 6 6-6 6',down:'m6 9 6 6 6-6',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
  star:'m12 3 2.8 5.7 6.3.9-4.55 4.44 1.07 6.26L12 17.35 6.38 20.3l1.07-6.26L2.9 9.6l6.3-.9Z',
  spark:'M10 4Q11 12 18 13Q11 14 10 21Q9 14 2 13Q9 12 10 4ZM19 2v6M16 5h6',
  folder:'M3 6a1 1 0 0 1 1-1h6l2 2h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z',
  expand:'M6 18 18 6H8m10 0v10',trash:'M4 6h16M9 6V3h6v3m-9 0 1 15h10l1-15M10 10v7m4-7v7',
  edit:'M14 6l4 4M4 20l5-1L21 7l-4-4L5 15Z',
  copy:'M9 9h11v12H9zM5 16H3V3h11v2',
  refresh:'M20 9a8.5 8.5 0 1 0 0 6m0-11v5h-5',
}
const ico=(name,size=18)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="${glyphs[name]}"/></svg>`
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))
const shortTime=d=>pad(d.getHours())+':'+pad(d.getMinutes())
const palette=['#91b9ff','#f59caa','#72dcc4','#c2a4ff','#ffbe79','#8bd3f8']
const button=(act,label,body,cls='',extra='')=>`<button type="button" data-do="${act}" title="${esc(label)}" aria-label="${esc(label)}" class="${cls}" ${extra}>${body}</button>`
const choice=(name,value,active,label)=>button(name,label,esc(label),active?'active':'',`data-value="${esc(value)}" aria-pressed="${active}"`)
const tagLine=r=>[r.category,r.domain,r.project,r.event==='DSH 会话'?'':r.event,r.person].filter(Boolean).map(v=>`<span class="tag">${esc(v)}</span>`).join('')
const initial=()=>({year:new Date().getFullYear(),month:0,day:0,category:'',source:'',kind:'',tag:'',field:'domain',starred:false,search:''})
const issueText=error=>error?.message||'连接异常，请重试'

export function mountOrbit(host, api, css, logo) {
  const root=host.shadowRoot || host.attachShadow({mode:'open'})
  const $=selector=>root.querySelector(selector)
  let state=initial(), data, filtered=[], facets=[], pick, active, limit=60
  let stopped=false, busy=false, loading=false, timer, seq=0, switching=false, draftParent=''
  const mac=/mac|iphone|ipad/i.test(globalThis.navigator?.userAgentData?.platform||globalThis.navigator?.platform||'')
  root.innerHTML=`<style>${css}</style><div class="app"><header>
    <div class="brand">${logo}<h1>记忆星盘</h1></div><div id="spaces"></div>
    <div class="tools">${api.demo?'<span class="demo">示例数据</span>':''}
    ${button('search','搜索记忆',ico('search',17)+'<span>搜索记忆</span><kbd>'+(mac?'⌘ K':'Ctrl K')+'</kbd>','search')}
    ${button('settings','记忆设置',ico('settings',19),'round')}
    ${button('new','新建记忆',ico('plus')+'<span>新建记忆</span>','primary')}</div>
    </header><main><div class="loading" role="status">正在读取记忆…</div></main>
    <dialog aria-labelledby="dialogTitle"></dialog><div class="toast" role="status" hidden></div></div>`
  const dialog=$('dialog')
  function toast(message) {
    if(dialog.open && $('.error')) { $('.error').textContent=message; return }
    clearTimeout(timer)
    $('.toast').textContent=message
    $('.toast').hidden=false
    timer=setTimeout(()=>{$('.toast').hidden=true},3500)
  }
  const newView=()=>({enabled:false,anchor:'',group:'',section:'fusion',page:0})
  let view=newView(),graph,graphData
  const journal={enabled:false,anchor:Date.now(),range:'month',tab:'report'}
  function relationships(){
    if(graphData!==data){
      graph=relationIndex(data.rows)
      graphData=data
    }
    return graph
  }
  function selectTopic(topic,section='fusion',anchor){
    journal.enabled=false
    view={enabled:true,group:topic?.id||'',anchor:anchor||topic?.rows.at(-1).id||'',section,page:0}
    if(anchor&&topic)view.page=Math.floor((topic.rows.length-1-topic.rows.findIndex(r=>r.id===anchor))/8)
    dialog.close()
    render()
  }
  let merged=true,hiddenCount=0
  const space=()=>data.spaces.find(s=>s.id===data.scope)
  const period=()=>state.year+' 年'+(state.month?' '+state.month+' 月':'')
  function reset() {
    state={...initial(),year:state.year,month:state.month,field:state.field}
    limit=60
  }
  function focusDate(at) {
    const date=new Date(at)
    state.year=date.getFullYear()
    if(state.month) state.month=date.getMonth()+1
  }
  async function read(scope, poll=false) {
    if (busy || loading && poll) return
    const current=++seq
    switching=!!(data && scope && scope!==data.scope)
    loading=true
    try {
      const next=await api.call('read',{scope:scope||'',sync:!poll,...(poll?{revision:data.revision,catalog:JSON.stringify(data.spaces)}:{})})
      if(stopped || current!==seq || next.unchanged || dialog.open) return
      if(data?.scope!==next.scope) {
        state=initial()
        view=newView()
        if(next.rows.length) focusDate(next.rows[0].at)
      }
      if(poll&&!data.rows.length&&next.rows.length&&!state.month)focusDate(next.rows[0].at)
      data=next

      render(poll)
    } catch(error) {
      if(stopped || current!==seq) return
      if(!data&&scope&&!stopped){void read();return}
      if(!data) $('main').innerHTML=`<div class="loading">${esc(issueText(error))} ${button('reload','重新加载','重新加载','secondary')}</div>`
      else if(!poll) {toast(issueText(error));render(true)}
    } finally { if(current===seq){loading=false;switching=false} }
  }
  async function change(action,payload,message) {
    if (busy || !data) return
    busy=true;seq++;loading=false
    try {
      const next=await api.call(action,{scope:data.scope,...payload})
      if(stopped)return
      data=next
      if(action==='lock'){
        graph=graphData=searchIndex=active=pick=null
        filtered=[];facets=[]
        state.search=state.tag=''
      }
      if(payload.note){journal.enabled=false;view=newView();reset();focusDate(payload.note.at)}
      dialog.close()
      render(action==='star'||action==='settings'||action==='review')
      if(action==='restore')toast('已恢复 '+next.added+' 条，重复记录已跳过')
      else if(message) toast(message)
    } catch(e){toast(issueText(e))}
    finally {busy=false}
  }
  let frame=0,rotation=0,wheelDelta=0,wheelTime=0
  function cancelRotation(){
    if(frame) cancelAnimationFrame(frame)
    frame=rotation=0
  }
  let replayTimer,playback
  function stopReplay(){
    clearTimeout(replayTimer)
    playback=null
  }
  function toggleReplay(){
    const control=$('[data-do=replay]')
    const label=(icon,name)=>{
      control.innerHTML=ico(icon,14)+name
      control.setAttribute('aria-label',name)
      control.setAttribute('title',name)
    }
    if(playback?.playing){
      playback.playing=false
      clearTimeout(replayTimer)
      label('play','继续')
      return
    }
    if(!playback){
      const days=groups([...filtered].reverse(),r=>dayKey(new Date(r.at)))
      playback={days,index:0,visible:[],playing:false}
    }
    const series=playback
    series.playing=true
    label('pause','暂停')
    function advance(){
      if(stopped||series!==playback||!series.playing)return
      if(document.hidden||dialog.open){replayTimer=setTimeout(advance,300);return}
      const frame=series.days[series.index++]
      if(!frame){
        stopReplay()
        paintDial()
        label('play','回放')
        return
      }
      const [day,rows]=frame
      series.visible.push(...rows)
      pick=renderSky($('.sky'),series.visible,{...state,until:day.slice(5).replace('-',' / ')})
      replayTimer=setTimeout(advance,Math.min(1050,Math.max(100,16000/series.days.length)))
    }
    advance()
  }
  function render(keep=false) {
    stopReplay()
    cancelRotation()
    const scroll=keep?$('.feed')?.scrollTop:0
    const page=keep?$('.app').scrollTop:0
    const left=keep?$('.tiles')?.scrollLeft:0
    const current=space()
    $('#spaces').innerHTML=`<label class="scope" title="${esc(current.path||current.title)}">${ico('folder',17)}
      <span>${esc(current.title)}</span>${ico('down',14)}
      <select aria-label="切换工作区" id="scope">${data.spaces.map(s=>`<option value="${esc(s.id)}" ${s.id===data.scope?'selected':''}>${esc(s.title)}${s.path?' · '+esc(s.path):''}</option>`).join('')}</select></label>`
    const switches=`<div class="switch modes">${choice('view','year',!journal.enabled&&!view.enabled&&!state.month,'全年')}${choice('view','month',!journal.enabled&&!view.enabled&&!!state.month,'月份')}${choice('view','network',view.enabled,'关系')}${choice('view','journal',journal.enabled,'回顾')}</div>`
    if(journal.enabled){
      resize.disconnect()
      $('main').innerHTML=reviewView(data,journal,switches,{esc,button,choice,ico})
      $('.feed').scrollTop=scroll||0
      $('.app').scrollTop=page
      return
    }
    if(view.enabled){
      resize.disconnect()
      $('main').innerHTML=networkView(relationships(),view,switches,{esc,button,choice,ico})
      if($('.feed'))$('.feed').scrollTop=scroll||0
      $('.app').scrollTop=page
      return
    }
    const global=data.scope==='all'
    const ranked=state.related&&state.search?buildSearch(data.rows)(state.search).map(x=>x.row):data.rows
    const raw=filterRows(ranked,{...state,search:state.related?'':state.search,tag:''}).sort((a,b)=>b.at-a.at)
    const base=merged?clusters(raw):raw
    const tagged=rows=>state.tag?rows.filter(r=>r[state.field]===state.tag):rows
    filtered=tagged(base)
    hiddenCount=tagged(raw).length-filtered.length
    facets=groups(base,r=>r[state.field]).sort((a,b)=>b[1].length-a[1].length)
    const stats=summary(filtered)
    const local=state.month?'本月':'全年'
    const chip=state.category || state.search || state.tag || state.kind || state.starred || state.source
    const empty=!data.rows.length
    const automatic=(global||current.path) && !api.demo && data.settings.capture
    const report=data.sync
    const aiRows=data.stats?.some(s=>s.ai)?data.rows.filter(r=>r.session&&!r.private&&!r.edited&&data.stats.some(s=>s.ai&&s.id===r.scope)):[]
    const progress=aiRows.length?' '+aiRows.filter(r=>r.analysis).length+'/'+aiRows.length:''
    const status=data.stats?.some(s=>s.error)?'AI 提炼已暂停'+progress:data.stats?.some(s=>s.generating)?'AI 提炼中'+progress:!automatic?'自动生成已关闭':report?.running?'正在读取会话 '+report.scanned+'/'+report.total:
      report?.failed?'有 '+report.failed+' 项读取失败，点刷新重试':global?'已同步 '+(data.stats||[]).filter(s=>s.capture).length+' 个工作区':'自动生成已开启'

    $('main').innerHTML=`<section class="visual">
      <div class="controls">
        ${switches}
        <div class="datePicker">${button('prev','上一'+(state.month?'月':'年'),ico('prev',16))}
        <label>${period()}${ico('down',14)}<select id="period" aria-label="选择时间">${periodOptions()}</select></label>
        ${button('next','下一'+(state.month?'月':'年'),ico('next',16))}</div>
      </div>
      <div class="skybox"><div class="map ${state.month?'monthly':''}">
        <canvas class="sky" ${state.month?'role="slider" tabindex="0" aria-label="滚动选择日期"':'role="img" aria-label="'+period()+'，共 '+filtered.length+' 条记忆。可在右侧时间线浏览每条记录"'}></canvas>
        <div class="tip" hidden></div></div></div>
      <div class="legend">${Object.entries(kinds).map(([k,v])=>button('kind',v,`<i class="point ${k}"></i>${v}`,state.kind===k?'on':'',`data-value="${k}" aria-pressed="${state.kind===k}"`)).join('')}
      ${!state.month&&filtered.length?button('replay','按日回放星盘',ico('play',14)+'回放','replay'):''}
      ${chip?button('clear','清除筛选',esc(state.category||state.search||state.tag||'清除筛选')+ico('close',13),'chip'):''}</div>
      <section class="facet">
        <div class="facetTop"><div class="switch">${Object.entries(fields).map(([k,v])=>choice('field',k,k===state.field,v)).join('')}</div>
        <div class="arrows">${button('back','上一组',ico('prev',15),'round')}${button('forward','下一组',ico('next',15),'round')}</div></div>
        <div class="tiles">${facets.map(([name,list],i)=>button('tag',name,`<canvas aria-hidden="true"></canvas><b>${esc(name)}</b><small>${list.length} 条</small>`,'tile'+(name===state.tag?' selected':''),`style="--tint:${palette[i%palette.length]}" data-index="${i}" aria-pressed="${name===state.tag}"`)).join('')||`<div class="hint">${empty?'创建记忆后，这里会按'+fields[state.field]+'聚合星点。':'暂无相关'+fields[state.field]+'，可在编辑记忆时添加。'}</div>`}</div>
      </section>
    </section>
    <aside><section class="overview">
      <div class="row"><h2>${ico('spark',20)}${state.month?'月度':'年度'}洞察</h2>${button('insight','AI 深度洞察','AI 深度洞察'+ico('expand',14),'insight',filtered.length?'':'disabled')}</div>
      <div class="stats">${[[filtered.length,'记忆总数'],[stats.days,'记录天数'],[stats.ranked.length,'涉及领域']].map(([n,k])=>`<div><strong>${n}</strong><small>${k}</small></div>`).join('')}</div>
      <div class="ratio"><i style="width:${100*stats.facts/(filtered.length||1)}%"></i><i style="width:${100*(filtered.length-stats.facts)/(filtered.length||1)}%"></i></div>
      <div class="row amounts"><span>客观事实 · ${stats.facts}</span><span>主观认知 · ${filtered.length-stats.facts}</span></div>
    </section>
    <div class="row timeline"><h2>${ico('clock',19)}时间线</h2><div class="actions">${button('starred','只看收藏',ico('star',15)+'收藏',state.starred?'on':'',`aria-pressed="${state.starred}"`)}${button('reload','刷新记忆',ico('refresh',16))}</div></div>
    ${(global||current.path)&&!api.demo?`<div class="sources row">
      <div class="switch">${choice('sourceFilter','',!state.source,'全部')}${choice('sourceFilter','auto',state.source==='auto','会话')}${choice('sourceFilter','manual',state.source==='manual','手写')}</div>
      ${button('settings',status,status,'sync'+(automatic?' enabled':'')+(report?.failed?' warn':''))}</div>`:''}
    ${!api.demo?`<div class="organize row">
      <div class="categories">${['事实','观点','偏好','决策'].map(k=>choice('category',k,state.category===k,k)).join('')}</div>
      ${button('merge',merged?'取消相似合并':'合并相似记忆',merged?(hiddenCount?'已合并 '+hiddenCount:'相似合并'):'逐条查看',merged?'merging':'',`aria-pressed="${merged}"`)}
    </div>`:''}
    <div class="feed">${state.day?dailyFeed():filtered.length?timeline():`<div class="blank">${ico('spark',34)}<h3>${empty&&automatic&&report?.running?'正在生成记忆':empty?'点亮第一颗星':chip?'没有匹配的记忆':local+'还没有记忆'}</h3>
      <p>${empty&&automatic?'完成一轮 DSH 对话后会自动生成记忆，也可以手动记录。':empty?'写下今天发生的事，或是此刻的想法。':'换个时间或调整筛选条件。'}</p>
      ${chip?button('clear','清除筛选','清除筛选','secondary'):button('new','新建记忆','新建记忆','primary')}
      ${empty&&current.path&&!api.demo&&!automatic?button('settings','设置自动生成','设置自动生成','link'):''}</div>`}</div>
    </aside>`
    paintDial()
    root.querySelectorAll('.tile canvas').forEach((el,i)=>{
      const list=facets[i][1]
      renderSky(el,list,state,palette[i%palette.length])
    })
    const tiles=$('.tiles')
    tiles.scrollLeft=left||0
    const arrows=()=>{
      const overflow=tiles.scrollWidth-tiles.clientWidth
      $('.arrows').style.visibility=overflow>2?'visible':'hidden'
      $('[data-do=back]').disabled=tiles.scrollLeft<2
      $('[data-do=forward]').disabled=tiles.scrollLeft>=overflow-2
    }
    arrows()
    tiles.onscroll=arrows
    resize.disconnect();resize.observe(tiles)
    $('.feed').scrollTop=scroll||0
    $('.app').scrollTop=page
    function periodOptions() {
      const y=state.year
      const years=[...new Set([y,y-1,y+1,new Date().getFullYear(),...data.rows.map(r=>new Date(r.at).getFullYear())])].filter(n=>n>=1970&&n<=9999).sort((a,b)=>b-a)
      return (state.month?Array.from({length:12},(_,i)=>i+1):years).map(n=>`<option value="${n}" ${n===(state.month||y)?'selected':''}>${state.month?y+'年 '+n+'月':n+'年'}</option>`).join('')
    }
  }
  const resize=new ResizeObserver(()=>{
    if(!stopped) $('.tiles')?.onscroll?.()
  })
  function dailyFeed(){
    const rows=filtered.filter(r=>new Date(r.at).getDate()===state.day)
    return `<div class="row dayFocus"><b>${state.month}月${state.day}日 · ${rows.length} 条</b>${button('wholeMonth','查看整月','查看整月','link')}</div>`+
      (rows.length?timeline(rows):'<div class="blank"><h3>当天没有匹配的记忆</h3><p>滚动星盘查看相邻日期，或返回整月。</p></div>')
  }
  function timeline(list=filtered) {
    const days=groups(list.slice(0,limit),r=>dayKey(new Date(r.at)))
    return days.map(([day,rows])=>{
      const d=new Date(rows[0].at)
      return `<section class="day"><h3>${day===dayKey(new Date())?'今天 · ':''}${d.getMonth()+1}月${d.getDate()}日 <span>星期${'日一二三四五六'[d.getDay()]}</span></h3>
        ${rows.map(r=>`<div class="entry ${r.kind}"><i class="point ${r.kind}"></i>
          ${button('open',r.title,`<div class="entryTitle"><b>${esc(r.title)}</b><time>${shortTime(new Date(r.at))}</time></div>
          <p>${esc(r.analysis?.summary||r.body)}</p><div class="tags">${r.similar?.length?`<span class="tag origin">相似 × ${r.similar.length+1}</span>`:''}<span class="tag origin">${data.scope==='all'?esc(r.workspace)+' · ':''}${r.analysis?'AI':r.session?'会话':'手写'}</span>${tagLine(r)}</div>`,'card',`data-id="${esc(r.id)}"`)}
          ${button('star',r.starred?'取消收藏':'收藏记忆',ico('star',16),'favorite'+(r.starred?' on':''),`data-id="${esc(r.id)}"`)}
        </div>`).join('')}</section>`
    }).join('')+(list.length>limit?button('more','显示更多','显示更多','secondary more'):'')
  }
  function show(title,body) {
    clearTimeout(secretTimer)
    dialog.innerHTML=`<div class="row modalTitle"><h2 id="dialogTitle">${esc(title)}</h2>${button('close','关闭',ico('close',19),'round')}</div>${body}<p class="error" role="alert"></p>`
    if(!dialog.open) dialog.showModal()
    dialog.scrollTop=0
    dialog.querySelector('[autofocus]')?.focus()
  }
  function editor(row,parent) {
    active=row
    draftParent=parent?.id||''
    const d=new Date(row?.at??Date.now())
    const kind=row?.kind||(parent?'thought':'fact')
    const seed=row||parent
    show(row?'编辑记忆':parent?'补写感想':'新建记忆',`<form id="edit">
      ${parent?`<div class="quote">关于「${esc(parent.title)}」</div>`:''}
      ${data.scope==='all'&&!seed?`<label>保存到<select class="destination" name="target">${data.spaces.filter(s=>s.path||s.id==='personal').map(s=>`<option value="${esc(s.id)}" ${s.id==='personal'?'selected':''}>${esc(s.title)}</option>`).join('')}</select></label>`:''}
      ${row?.analysis?'<p>保存手工修改后将以你的内容为准，并移除这条 AI 摘要。</p>':''}
      <div class="types">${Object.entries(kinds).map(([k,v])=>`<label><input type="radio" name="kind" value="${k}" ${k===kind?'checked':''} ${parent && k==='fact'?'disabled':''}><i class="point ${k}"></i>${v}</label>`).join('')}</div>
      <label>标题<input name="title" required autofocus maxlength="80" placeholder="给这段记忆起个名字" value="${esc(row?.title)}"></label>
      <label>内容<textarea name="body" rows="5" required maxlength="4000" placeholder="发生了什么？你有什么感受？">${esc(row?.body)}</textarea></label>
      <div class="attrs">${Object.entries(fields).map(([k,v],i)=>`<label>${v}<input name="${k}" list="list-${k}" maxlength="24" placeholder="${['日常','项目名称','例如，旅行','例如，小林'][i]}" value="${esc(seed?.[k])}"><datalist id="list-${k}">${groups(data.rows,r=>r[k]).map(([n])=>`<option value="${esc(n)}"></option>`).join('')}</datalist></label>`).join('')}</div>
      <label>记录时间<input name="at" type="datetime-local" required min="1970-01-01T00:00" max="9999-12-30T23:59" value="${dayKey(d)}T${shortTime(d)}"></label>
      ${!api.demo?`<label class="check"><input type="checkbox" name="private" ${row?.private||parent?.private?'checked':''}>仅本机保存明文，排除模型调用和导出</label>`:''}
      <div class="row foot"><label class="check"><input name="starred" type="checkbox" ${row?.starred?'checked':''}>收藏记忆</label><button class="primary">保存记忆</button></div>
    </form>`)
  }
  function goalEditor(row){
    active=row
    show('长期目标',`<h3>${esc(row.title)}</h3><form id="goal">
      <label>完成度（0–100%）<input name="progress" type="number" min="0" max="100" required value="${row.goal?.progress||0}"></label>
      <label>截止日期（可选）<input type="date" name="due" value="${esc(row.goal?.due)}"></label>
      <div class="actions foot">${row.goal?button('untrack','停止跟踪','停止跟踪','secondary'):''}<button class="primary push">保存目标</button></div></form>`)
  }
  function detail(row) {
    if(!row)return
    active=row
    if(!api.demo)void api.call('visit',{scope:data.scope,id:row.id}).catch(()=>{})
    const date=new Date(row.at)
    const peers=filtered.find(r=>r.id===row.id||r.similar?.includes(row.id))
    const sources=peers?.similar?.length?data.rows.filter(r=>r.id!==row.id&&(r.id===peers.id||peers.similar.includes(r.id))):[]
    const related=data.rows.filter(r=>r.id===row.parent||r.parent===row.id)
    show('记忆详情',`<div class="meta"><i class="point ${row.kind}"></i>${row.session?'会话生成':'手动记录'} · ${kinds[row.kind]} · ${dayKey(date)} ${shortTime(date)}</div>
      <h3 class="textTitle">${esc(row.title)}</h3>
      ${row.workspace?`<small>${esc(row.workspace)}</small>`:''}
      ${row.analysis?`<div class="quote">AI · ${esc(row.analysis.summary)}</div>`:''}
      <p class="body">${esc(row.body)}</p><div class="tags">${tagLine(row)}</div>
      ${button('goal',row.goal?'更新目标':'设为目标',row.goal?'目标进度 · '+row.goal.progress+'%':'设为目标','link',`data-id="${esc(row.id)}"`)}
      ${!api.demo?button('lock','加密记忆',row.private?'仅本机 · 加密记忆':'加密记忆','link',`data-id="${esc(row.id)}"`):''}
      ${button('connections','查看记忆关系','查看记忆关系'+ico('next',14),'related',`data-id="${esc(row.id)}"`)}
      ${related.map(r=>button('open',r.title,esc(kinds[r.kind]+' · '+r.title)+ico('next',16),'related',`data-id="${esc(r.id)}"`)).join('')}
      ${row.session?button('source','打开原会话','打开原会话'+ico('expand',14),'link'):''}
      ${sources.length?`<details class="other"><summary>另外 ${sources.length} 条相似记忆</summary>${sources.map(r=>button('open',r.title,esc(dayKey(new Date(r.at))+' · '+r.title)+ico('next',14),'related',`data-id="${esc(r.id)}"`)).join('')}</details>`:''}
      <div class="foot actions">
        ${button('remove','删除',ico('trash'),'round danger')}
        ${button('edit','编辑',ico('edit'),'round')}
        ${button('star',row.starred?'取消收藏':'收藏记忆',ico('star'),'round'+(row.starred?' on':''),`data-id="${esc(row.id)}"`)}
        ${row.kind==='fact'?button('reflect','补写感想','补写感想','primary push'):''}</div>`)
  }
  let searchIndex,semantic=true
  function searchBox() {
    searchIndex=buildSearch(data.rows)
    show('搜索记忆',`<input type="search" aria-label="搜索所有年份" id="query" placeholder="搜索标题、内容、工作区、项目、人物或日期" maxlength="120" value="${esc(state.search)}" autofocus><div id="searchMode" class="actions"></div><div id="matches"></div>`)
    matches()
  }
  function matches() {
    const query=$('#query').value.trim().toLowerCase()
    $('#searchMode').innerHTML=button('semantic','切换关联搜索',semantic?'关联搜索已开启':'仅按原文搜索',semantic?'link':'secondary')+'<small>本机检索 · 全部年份</small>'
    const results=semantic?searchIndex(query):data.rows.filter(r=>query.split(/\s+/).every(w=>searchable(r).includes(w))).map(row=>({row,reason:''}))
    const found=results.map(x=>x.row)
    $('#matches').innerHTML=`<div class="row searchCount">${found.length} 条结果${button('applySearch','在星盘中筛选','筛选当前时段','link')}</div>`+found.slice(0,60).map((r,i)=>button('open',r.title,`<i class="point ${r.kind}"></i><span>${esc(r.title)}</span><small>${esc(results[i].reason)}</small><time>${dayKey(new Date(r.at))}</time>`,'match',`data-id="${esc(r.id)}"`)).join('')+(found.length>60?'<p>仅列出前 60 条，请细化关键词。</p>':'')
  }
  function settings() {
    const tools=api.demo?'':button('archive','私密记忆与备份','私密记忆与备份 · 已加密 '+(data.locked?.length||0)+' 条'+ico('next',14),'related')
    if(data.scope==='all'){
      const count=id=>data.rows.filter(r=>r.scope===id).length
      return show('全局记忆星盘',`${tools}<p>汇总各工作区和个人笔记。收藏只在原工作区召回。选择工作区可配置自动生成与 AI 提炼。</p>
        <div class="syncInfo">${data.rows.length} 条原始记忆 · 最近扫描 ${data.sync.scanned}/${data.sync.total} 个会话 · 失败 ${data.sync.failed} 项</div>
        ${data.stats.some(s=>s.error)?`<p class="warn">${[...new Set(data.stats.map(s=>s.error).filter(Boolean))].map(esc).join('<br>')}</p>${button('retry','重试 AI 提炼','重试 AI 提炼','secondary')}`:''}
        ${data.spaces.filter(s=>s.id!=='all').map(s=>{
          const stat=data.stats.find(w=>w.id===s.id)
          return button('jump','查看 '+s.title,`<b>${esc(s.title)}</b><small>${stat?(stat.capture?(stat.running?'同步中':'自动'):'已暂停')+(stat.ai?' · AI '+data.rows.filter(r=>r.scope===s.id&&r.analysis).length+(stat.error?'（暂停）':''):''):''}　${count(s.id)} 条</small>${ico('next',16)}`,'related spaceRow',`data-value="${esc(s.id)}"`)
        }).join('')}
        <p>相似合并只折叠同一工作区内的相近会话，不修改原文。点击时间线上方的「相似合并」可切换为逐条查看。</p>`)
    }
    const enabled=space().path && !api.demo
    const aiError=data.stats?.[0]?.error||''
    const pending=data.rows.filter(r=>r.session&&!r.private&&!r.analysis&&!r.edited).length
    show('记忆设置',`${tools}<h3>${esc(space().title)}</h3>
      <p>${api.demo?'此页使用独立示例数据，改动仅在当前页面生效。刷新可重置，不连接 DSH。':enabled?'仅对这个工作区生效。未加密的记忆以明文保存在 DSH 宿主，删除星盘记录不会删除原会话。':'个人笔记支持手动记录。请切换至已注册的 DSH 工作区以配置对话功能。'}</p>
      ${enabled?`<div class="syncInfo">会话生成 ${data.rows.filter(r=>r.session).length} 条 · 手写 ${data.rows.filter(r=>!r.session).length} 条
        ${data.sync?`<br>最近同步 · 已扫描 ${data.sync.scanned}/${data.sync.total} 个会话，新增 ${data.sync.added} 条，失败 ${data.sync.failed} 项`:''}</div>`:''}
      <form id="settings">${[['capture','从会话自动生成记忆','打开工作区时补录历史，新对话完成后自动追加。只在本机提取问题和回复片段，按关键词分类。重新开启会补录关闭期间的会话。'],['recall','新会话引用收藏','将本工作区最近 3 条收藏的标题和内容节选加入新会话。发送消息时，所选模型会收到这些内容。']].map(([key,name,desc])=>`<label class="setting"><span><b>${name}</b><small>${desc}</small></span><input type="checkbox" name="${key}" ${data.settings[key]?'checked':''} ${enabled?'':'disabled'}></label>`).join('')}
      ${enabled?`<label class="setting"><span><b>按提问自动召回</b><small>每次提问时，最多将 3 条同工作区的相关历史会话提供给 ${esc(data.model||'当前无可用模型')}。排除手写、手改、私密和有待确认冲突的记忆。切换模型后暂停。</small></span><input type="checkbox" name="smart" ${data.settings.smartModel&&data.settings.smartModel===data.model?'checked':''} ${data.model?'':'disabled'}></label>`:''}
      ${enabled?`<label class="setting"><span><b>AI 提炼事实、观点、偏好和决策</b>
      <small>${data.model?'开启后会把本工作区 '+pending+' 条待处理的会话摘录及后续新摘录分批发送给 '+esc(data.model)+'，可能产生模型费用。手写内容不发送。':'当前没有可用的 DSH 默认模型。'}</small>
      ${aiError?`<small class="warn">${esc(aiError)}</small>`:''}</span>
      <input name="ai" type="checkbox" ${data.settings.aiModel&&data.settings.aiModel===data.model?'checked':''} ${!data.model?'disabled':''}></label>`:''}
      ${enabled?'<div class="actions foot"><button class="primary push">保存设置</button></div>':''}</form>
      <p>点月份或外圈刻度可放大。月视图中滚动鼠标或用方向键逐日浏览，点击刻度定位，点「查看整月」返回。白星代表事实，橙星代表认知。选择一条事实可以补写感想。</p>`)
  }
  let archiveDraft='',secretTimer
  function backupPanel(){
    archiveDraft=''
    const locked=data.locked||[]
    show('私密记忆与备份',`<h3>已加密 · ${locked.length}</h3>
      <p>打开记忆详情可加密单条记录。口令交由 DSH 宿主处理，不保存在插件内。查看后 60 秒自动关闭。原始会话不随星盘副本加密。</p>
      ${locked.map((r,i)=>button('peek','查看加密记忆 '+(i+1),'加密记忆 '+(i+1)+' · '+dayKey(new Date(r.at))+ico('next',14),'related',`data-index="${i}"`)).join('')}
      <h3 class="subheading">导出当前范围</h3>
      <p>包含当前工作区全部年份，全局模式包含所有工作区。明文记录 ${data.rows.filter(r=>!r.private).length} 条，排除仅本机记录。JSON 另含加密记录的密文，可用于恢复。Markdown 仅供阅读。</p>
      <div class="actions exports">${button('exportJSON','导出 JSON','导出 JSON','secondary')}${button('exportMD','导出 Markdown','Markdown','secondary')}${button('copyJSON','复制 JSON','复制 JSON','secondary')}</div>
      <h3 class="subheading">恢复 JSON 备份</h3><p>导入至${esc(data.scope==='all'?'个人笔记':space().title)}，跳过重复项。普通记录恢复为仅本机手写副本，无会话链接，不参与后续导出。密文仍需原口令。</p>
      <input type="file" accept=".json,application/json" id="importFile" aria-label="选择备份文件">
      <textarea id="importJSON" aria-label="粘贴 JSON 备份" placeholder="或在此粘贴 JSON" rows="3"></textarea>
      ${button('previewImport','预览恢复','预览恢复','primary')}`)
  }
  function saveFile(text,ext){
    const url=URL.createObjectURL(new Blob([text],{type:ext==='json'?'application/json':'text/markdown;charset=utf-8'}))
    const a=document.createElement('a')
    a.download='memory-orbit-'+dayKey(new Date())+'.'+ext
    a.href=url;root.append(a);a.click();a.remove()
    setTimeout(()=>URL.revokeObjectURL(url),60000)
  }
  function passForm(row,locking){
    active=row
    show(locking?'加密记忆':'打开加密记忆',`<p>${locking?'加密后不再显示于普通列表、搜索和模型提炼中。原始会话、以往引用和已发送请求不受影响。忘记口令将无法恢复此副本。':'仅查看不会解除加密。解除加密后将作为仅本机记录保存。'}</p>
      <form id="secret" autocomplete="off"><label>独立口令（至少 10 位）<input type="password" name="pass" required minlength="10" maxlength="256" autocomplete="new-password"></label>
      ${locking?'<label>再次输入口令<input type="password" name="again" required minlength="10" maxlength="256" autocomplete="new-password"></label>':''}
      <div class="actions foot">${locking?'<button class="primary" value="lock">确认加密</button>':'<button class="primary" value="peek">仅查看</button><button class="secondary" value="unseal">解除加密</button>'}</div></form>`)
  }
  async function openSecret(payload){
    const marker=active
    const {note}=await api.call('peek',{...payload,scope:data.scope})
    if(!dialog.open||marker!==active||!$('#secret'))return
    show('加密记忆',`<h3>${esc(note.title)}</h3><p class="body">${esc(note.body)}</p><small>60 秒后自动关闭</small>`)
    secretTimer=setTimeout(()=>dialog.close(),60000)
  }
  function insight() {
    const info=summary(filtered)
    const count=Math.min(20,filtered.filter(r=>!r.private).length)
    const factIds=new Set(filtered.filter(r=>r.kind==='fact').map(r=>r.id))
    const linked=filtered.filter(r=>factIds.has(r.parent)).length
    const canDraft=space().path&&!api.demo
    show('AI 深度洞察',`<p>${period()} · 当前筛选</p><h3>${esc(info.ranked[0][0])}是记录最多的领域</h3>
    <p>在 ${info.days} 个记录日里，你写下了 ${info.facts} 条事实和 ${filtered.length-info.facts} 条认知，其中 ${linked} 条感想关联了具体事实。</p>
    ${info.ranked.slice(0,5).map(([name,rows],i)=>`<div class="ranking"><span>${esc(name)}</span><div><i style="width:${rows.length*100/filtered.length}%;background:${palette[i]}"></i></div>${rows.length}</div>`).join('')}
    <p>以上为本地统计。${canDraft?'将在当前工作区的新会话中加入草稿，请检查后再发送给模型。':'可复制提问，粘贴至 DSH 会话后自行发送。'}草稿包含最近 ${count} 条匹配记忆的节选。</p>
    <details><summary>预览提问</summary><p class="body">${esc(insightDraft(filtered,period()))}</p></details>
    <div class="actions foot">${button('copy','复制提问',ico('copy',16)+'复制提问','secondary')}${canDraft?button('draft','在 DSH 中起草','在 DSH 中起草'+ico('expand',15),'primary push'):''}</div>`)
  }
  function paintDial(){
    const canvas=$('.sky')
    pick=renderSky(canvas,filtered,{...state,offset:rotation})
    if(!state.month)return
    const now=dialDate(state)
    // Value is a continuous calendar ordinal, including across DST and year changes.
    canvas.setAttribute('aria-valuemin','0')
    canvas.setAttribute('aria-valuemax',String(Date.UTC(9999,11,31)/86400000))
    canvas.setAttribute('aria-valuenow',String(Date.UTC(state.year,state.month-1,now.getDate())/86400000))
    canvas.setAttribute('aria-valuetext',period()+(state.day?' '+state.day+' 日':' · 整月'))
  }
  function turnDial(step){
    const date=dialDate(state,step)
    const changed=date.getMonth()+1!==state.month
    const focused=root.activeElement===$('.sky')
    const carry=rotation
    cancelRotation()
    state.day=date.getDate()
    limit=60
    if(changed){
      focusDate(date.getTime())
      render(true)
      if(focused)$('.sky').focus({preventScroll:true})
    }else{
      $('.feed').innerHTML=dailyFeed()
    }
    $('.feed').scrollTop=0
    $('.tip').hidden=true
    if(!step||typeof requestAnimationFrame==='undefined'||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
      paintDial()
      return
    }
    const start=performance.now(),from=Math.max(-16,Math.min(16,carry+step))
    const animate=t=>{
      const progress=Math.max(0,Math.min(1,(t-start)/190))
      rotation=from*(1-progress)**3
      paintDial()
      frame=progress===1?0:requestAnimationFrame(animate)
    }
    animate(start)
  }
  function shift(step) {
    state.day=0
    if(!state.month) state.year+=step
    else {
      state.month+=step
      if(state.month===0){state.month=12;state.year--}
      if(state.month===13){state.month=1;state.year++}
    }
    state.year=Math.max(1970,Math.min(9999,state.year))
  }
  function hit(event) {
    const rect=event.target.getBoundingClientRect()
    const x=event.clientX-rect.left,y=event.clientY-rect.top
    const target=pick(600*x/rect.width,600*y/rect.height)
    return {x,y,target,rect}
  }
  function pointAt(event) {
    if(!event.target.matches('.sky')) return
    const {x,y,target,rect}=hit(event)
    const map=$('.map')
    map.style.setProperty('--x',x+'px');map.style.setProperty('--y',y+'px')
    map.style.cursor=target?'pointer':'default'
    const tip=$('.tip')
    tip.hidden=!target
    if(!target) return
    tip.textContent=target.row?target.row.title:target.date?(target.date.getMonth()+1)+' 月 '+target.date.getDate()+' 日':((target.m+11)%12+1)+'月'
    tip.style.left=Math.max(0,Math.min(rect.width-tip.offsetWidth,x-tip.offsetWidth/2))+'px'
    tip.style.top=(y<40?y+14:y-38)+'px'
  }
  async function click(e) {
    if(busy || switching || !e.target.closest) return
    if(e.target===dialog) {
      const r=dialog.getBoundingClientRect()
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()
      return
    }
    if(e.target.matches('.sky')) {
      const {target}=hit(e)
      if(target?.date)return turnDial(target.step)
      if(target?.row) detail(target.row)
      if(target?.m!=null) {
        if(state.month) shift(target.m-state.month)
        else state.month=target.m
        render()
      }
      return
    }
    const el=e.target.closest('[data-do]')
    if(!el || el.disabled)return
    const {do:act,value,id,index}=el.dataset
    const row=id?data?.rows.find(r=>r.id===id):active
    if(act==='reload')return read(data?.scope)
    if(!data)return
    switch(act) {
      case 'replay':return toggleReplay()
      case 'reviewTab':journal.tab=value;return render()
      case 'range':journal.range=value;journal.tab='report';return render()
      case 'calendar':journal.anchor=Number(value);journal.range='day';journal.tab='report';return render()
      case 'today':journal.anchor=Date.now();journal.range='day';journal.tab='report';return render()
      case 'periodBack':case 'periodNext':
        journal.anchor=+reviewRange(journal.anchor,journal.range,act==='periodNext'?1:-1).from
        journal.tab='report';return render()
      case 'goal':return goalEditor(row)
      case 'untrack':return change('goal',{id:active.id,version:active.version,goal:null},'已停止跟踪，记忆保留')
      case 'connections':{
        const links=relationships().lookup.get(row.id)
        return selectTopic(links.find(t=>t.id===view.group)||links[0],'fusion',row.id)
      }
      case 'topic':return selectTopic(relationships().groups[Number(index)])
      case 'pending':return selectTopic(relationships().groups.find(g=>g.pending),'conflicts')
      case 'section':view.section=value;render();return
      case 'graphPrev':case 'graphNext':view.page+=act==='graphNext'?1:-1;render(true);return
      case 'review':{
        const c=relationships().groups.find(t=>t.id===view.group)?.changes[Number(index)]
        if(!c)return
        return change('review',{conflict:c.id,before:c.old.row.version,after:c.current.row.version,choice:value},
          value?'已更新融合结果，原文保留':'已撤销确认')
      }
      case 'archive':return backupPanel()
      case 'exportJSON':return saveFile(archiveJSON(data),'json')
      case 'exportMD':return saveFile(archiveMarkdown(data.rows),'md')
      case 'copyJSON':await navigator.clipboard.writeText(archiveJSON(data));$('.error').textContent='已复制，请妥善保管';return
      case 'previewImport':{
        archiveDraft=$('#importJSON').value
        const backup=parseArchive(archiveDraft)
        return show('确认恢复',`<p>目标为${esc(data.scope==='all'?'个人笔记':space().title)}。将检查 ${backup.notes.length} 条普通记录和 ${backup.sealed.length} 条密文，已有记录不会被覆盖。</p>
          ${button('restore','确认导入','确认导入','primary')}`)
      }
      case 'restore':return change('restore',{archive:archiveDraft})
      case 'lock':return passForm(row,true)
      case 'peek':return passForm(data.locked[Number(index)],false)
      case 'settings':return settings()
      case 'retry':return change('retry',{},'已重试采用当前模型的工作区')
      case 'jump':dialog.close();return read(value)
      case 'merge':merged=!merged;break
      case 'category':state.category=state.category===value?'':value;break
      case 'search':return searchBox()
      case 'semantic':semantic=!semantic;return matches()
      case 'applySearch':journal.enabled=false;view.enabled=false;state.search=$('#query').value.trim();state.related=semantic;dialog.close();break
      case 'new':return editor()
      case 'edit':return editor(active)
      case 'reflect':return editor(null,active)
      case 'open':return detail(row)
      case 'close':return dialog.close()
      case 'star':return change('star',{id:row.id,version:row.version},row.starred?'已取消收藏':'已收藏')
      case 'remove':return show('删除记忆',`<p>确认删除「${esc(active.title)}」？关联的其他记忆会保留。此操作无法撤销。</p><div class="actions foot">${button('open','取消','取消','secondary')}${button('confirm','确认删除','确认删除','delete push')}</div>`)
      case 'confirm':return change('delete',{id:active.id,version:active.version},'记忆已删除')
      case 'wholeMonth':state.day=0;break
      case 'view':
        view.enabled=value==='network'
        journal.enabled=value==='journal'
        if(view.enabled||journal.enabled)return render()
        state.day=0;state.month=value==='month'?(state.month||new Date(filtered[0]?.at??Date.now()).getMonth()+1):0;break
      case 'prev':case 'next':shift(act==='next'?1:-1);break
      case 'sourceFilter':state.source=value;state.tag='';break
      case 'field':state.field=value;state.tag='';break
      case 'tag':state.tag=state.tag===facets[index][0]?'':facets[index][0];limit=60;render(true);$('.feed').scrollTop=0;return
      case 'kind':state.kind=state.kind===value?'':value;break
      case 'starred':state.starred=!state.starred;break
      case 'clear':reset();break
      case 'more':limit+=60;return render(true)
      case 'forward':case 'back':return $('.tiles').scrollBy({left:$('.tiles').clientWidth*(act==='back'?-.88:.88),behavior:'smooth'})
      case 'insight':return insight()
      case 'copy':await navigator.clipboard.writeText(insightDraft(filtered,period()));return toast('已复制提问')
      case 'draft':await api.draft(data.scope,insightDraft(filtered,period()));return dialog.close()
      case 'source':await api.source(active.session);return dialog.close()
      default:return
    }
    limit=60
    render()
  }
  function submit(e) {
    e.preventDefault()
    if(busy)return
    const input=Object.fromEntries(new FormData(e.target))
    if(e.target.id==='secret'){
      const action=e.submitter?.value
      if(!action)return
      if(action==='lock'&&input.pass!==input.again){$('.error').textContent='两次输入的口令不一致';return}
      const payload={id:active.id,version:active.version,pass:input.pass}
      e.target.reset()
      if(action==='peek')void openSecret(payload).catch(e=>toast(issueText(e)))
      else void change(action,payload,action==='lock'?'已加密':'已解除加密，仍限本机')
      return
    }
    if(e.target.id==='goal'){
      void change('goal',{id:active.id,version:active.version,goal:{progress:Number(input.progress),due:input.due||''}},'目标已更新')
      return
    }
    if(e.target.id==='settings') {
      void change('settings',{capture:!!input.capture,recall:!!input.recall,smartModel:input.smart?data.model:'',aiModel:input.capture&&input.ai?data.model:''},'设置已保存')
      return
    }
    try {
      const note=normalize({...input,at:new Date(input.at).getTime(),starred:!!input.starred})
      note.private=!!input.private
      void change(active?'edit':'create',{note,...(active?{id:active.id,version:active.version}:{parent:draftParent,target:input.target||'personal'})},'记忆已保存')
    } catch(err){$('.error').textContent=issueText(err)}
  }
  const events=new AbortController()
  function on(target,name,handler){target.addEventListener(name,handler,{signal:events.signal})}
  on(root,'submit',submit)
  if(dialog.addEventListener)on(dialog,'close',()=>{
    if(!dialog.open){dialog.innerHTML='';clearTimeout(secretTimer);archiveDraft='';active=null}
  })
  on(root,'click',e=>click(e).catch(err=>toast(issueText(err))))
  on(root,'input',e=>{if(e.target.id==='query')matches()})
  on(root,'change',e=>{
    if(e.target.id==='importFile'){
      const file=e.target.files[0],target=$('#importJSON')
      if(file&&file.size<=12*1024*1024)void file.text().then(text=>target.value=text).catch(()=>toast('读取失败'))
      else if(file)toast('备份超过 12 MB')
      return
    }
    if(e.target.id==='topic')return selectTopic(relationships().groups[Number(e.target.value)])
    if(e.target.id==='scope')void read(e.target.value)
    if(e.target.id==='period') {state.day=0;state[state.month?'month':'year']=Number(e.target.value);render()}
  })
  root.addEventListener('wheel',event=>{
    if(view.enabled||!state.month||dialog.open||busy||switching||event.ctrlKey||event.metaKey||
       !event.target.matches('.sky')||!event.deltaY||Math.abs(event.deltaX)>Math.abs(event.deltaY))return
    event.preventDefault()
    const dy=event.deltaY
    if(event.timeStamp-wheelTime>180||wheelDelta*dy<0)wheelDelta=0
    wheelTime=event.timeStamp
    // Normalize discrete mouse notches and accumulate small trackpad movements.
    wheelDelta+=event.deltaMode||Math.abs(dy)>=50?Math.sign(dy)*50:dy
    if(Math.abs(wheelDelta)<50)return
    const step=Math.sign(wheelDelta)
    wheelDelta-=step*50
    turnDial(step)
  },{passive:false,signal:events.signal})
  on(root,'keydown',e=>{
    // Chromium consumes Escape to clear a native search field first.
    if(dialog.open&&e.target.id==='query'&&e.key==='Escape'&&!e.isComposing&&e.keyCode!==229){
      e.preventDefault()
      e.stopPropagation()
      dialog.close()
      return
    }
    if(view.enabled||!state.month||dialog.open||busy||switching||!e.target.matches('.sky'))return
    const step={ArrowRight:1,ArrowLeft:-1,ArrowUp:-1,ArrowDown:1}[e.key]
    if(step){e.preventDefault();turnDial(step)}
  })
  on(root,'pointermove',pointAt)
  on(root,'pointerout',e=>{if(e.target.matches('.sky')&&$('.tip'))$('.tip').hidden=true})
  on(window,'keydown',e=>{
    if(data && !switching && !dialog.open && !e.altKey && !e.isComposing && host.getClientRects().length && (e.metaKey||e.ctrlKey) && e.key.toLowerCase()==='k'){
      e.preventDefault();searchBox()
    }
  })
  const refresh=()=>{if(!playback?.playing&&!document.hidden&&data&&!busy&&!loading&&!dialog.open)void read(data.scope,true)}
  let last=0
  const poll=api.demo?null:setInterval(()=>{
    if(data?.sync?.running||Date.now()-last>=15000){last=Date.now();refresh()}
  },1000)
  on(window,'focus',refresh)
  void read(api.demo?'':'all')
  return ()=>{stopped=true;stopReplay();cancelRotation();events.abort();clearTimeout(secretTimer);clearInterval(poll);clearTimeout(timer);resize.disconnect();dialog.close();root.replaceChildren()}
}
