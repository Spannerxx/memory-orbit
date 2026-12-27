import {searchable} from './model.js'
import {relationIndex} from './relations.js'

// Sparse local vectors. Aliases share a dimension; literal words and CJK
// bigrams keep identifiers searchable without a remote embeddings service.
const concepts=[
  '插件 扩展 插件包 plugin extension','部署 安装 装机 install deployment','卸载 移除 uninstall',
  '报错 故障 异常 排错 排查 调试 debug error troubleshooting','备份 备份包 backup','恢复 还原 restore',
  '预算 经费 费用 成本 花费 多少钱 开销 budget cost','进度 进展 状态 到哪了 progress status',
  '截止日期 交付日期 什么时候交付 期限 工期 deadline','任务 待办 代办 todo task','规划 计划 安排 plan',
  '偏好 喜好 喜欢 习惯 prefer preference','决策 决定 选定 定下来 decision','记忆 记住 回忆 memory',
  '会议 开会 例会 meeting','对话 会话 聊天 chat session','大模型 语言模型 llm','智能体 agent',
  '界面 交互 页面 ui','检索 搜索 查找 search','数据治理 元数据管理 data-governance',
  '网络 联网 连不上 连接 network','内存 ram','版本 发布 release','仓库 代码库 repo repository',
  '汽车 车辆 整车 vehicle','发动机 引擎 engine','变速箱 变速器 transmission','动力总成 动力系统 powertrain',
  '标定 校准 calibration','验证 测试 试验 test validation','电池 动力电池 battery',
  '旅行 出行 旅游 行程 travel trip','住宿 酒店 宾馆 hotel','出差 差旅','运动 锻炼 健身 exercise',
  '睡眠 休息 睡觉 sleep','骑行 自行车 骑车 cycling','跑步 慢跑 running','照片 相片 摄影 photo'
].map(s=>s.split(' '))
const stopTerms=new Set('之前 以前 怎么 如何 帮我 我们 这个 那个 现在 记得 继续 一下 一些 什么 还有 一个 那些 的是 你能 需要 是否 已经 可以 你说 我想 请问 今天 相关 内容 告诉 上次 最近 问题 想看'.split(' '))
function features(text){
  const clean=text.normalize('NFKC').toLowerCase()
  const tokens=new Set(clean.match(/[a-z0-9_][a-z0-9_.-]+/g)||[])
  const parts=clean.match(/[\u3400-\u9fff]+/g)||[]
  for(const s of parts)for(let i=1;i<s.length;i++){
    const key=s.slice(i-1,i+1)
    if(!stopTerms.has(key))tokens.add(key)
  }
  for(const names of concepts){
    if(names.some(n=>/^[a-z]/.test(n)?tokens.has(n):clean.includes(n)))tokens.add('@'+names[0])
  }
  return tokens
}
export function memoryWeight(r,now=Date.now()){
  const age=Math.max(0,now-Math.max(r.at,r.lastSeen||0))/86400000
  return .4+.6*Math.pow(.5,age/90)+(r.starred?.42:0)+(r.goal?.2:0)+Math.min(.25,Math.log1p(r.views||0)*.065)
}
export function buildSearch(rows){
  const docs=rows.filter(r=>!r.deleted&&!r.vault)
  const postings=new Map(),texts=[]
  docs.forEach((r,i)=>{
    const text=searchable(r)
    texts.push(text)
    const prominent=features([r.title,r.project,r.person,r.event,r.analysis?.topic,r.analysis?.summary].filter(Boolean).join(' '))
    for(const term of features(text)){
      if(!postings.has(term))postings.set(term,[])
      postings.get(term).push([i,prominent.has(term)?1:.7])
    }
  })
  return (query,{recall=false,now=Date.now()}={})=>{
    const q=query.trim().toLowerCase().slice(0,360)
    if(!q)return recall?[]:docs.map(row=>({row,score:1,reason:''}))
    const terms=features(q),scores=new Map()
    let total=0
    for(const t of terms){
      const list=postings.get(t)||[]
      const weight=(t.startsWith('@')?3:1)*(1+Math.log((docs.length+1)/(list.length+1)))
      total+=weight
      for(const [i,b] of list){
        if(!scores.has(i))scores.set(i,{n:0,overlap:0,reason:'',concept:false})
        const v=scores.get(i)
        v.n++;v.overlap+=weight*b
        if(t.startsWith('@')){v.reason=t.slice(1);v.concept=true}
        else if(!v.reason)v.reason=t
      }
    }
    const words=q.split(/\s+/)
    const hits=[]
    docs.forEach((row,i)=>{
      const v=scores.get(i)
      const exact=words.every(t=>texts[i].includes(t))
      const coverage=(v?.overlap||0)/Math.max(total,1)
      if(!exact&&!(v&&(v.concept||v.n>=2&&coverage>=.16)))return
      if(recall&&(!terms.size||(!exact&&!v?.concept&&coverage<.25)))return
      const score=((exact?1:0)+coverage+(v?.concept?.38:0))*(.7+.3*memoryWeight(row,now))
      hits.push({row,score,reason:exact?'原文匹配':'关联词 · '+v.reason})
    })
    return hits.sort((a,b)=>b.score-a.score||b.row.at-a.row.at)
  }
}

export function safeRecall(rows,sessionId){
  const available=rows.filter(r=>!r.private&&!r.vault&&!r.deleted)
  const skip=new Set()
  for(const c of relationIndex(available).conflicts.values()){
    if(!c.choice||c.choice==='newer')skip.add(c.old.row.id)
    if(!c.choice||c.choice==='older')skip.add(c.current.row.id)
  }
  return available.filter(r=>r.session!==sessionId&&!skip.has(r.id)&&
    !/-----BEGIN .*PRIVATE KEY|(?:密码|密钥|api[_ -]?key|password|token)\s*[:=：]|\b(?:sk-|ghp_|github_pat_)\S{10,}/i.test(r.body+' '+r.title))
}
export function recallMatches(rows,query){
  const result=[],seen=new Set()
  for(const {row} of buildSearch(rows)(query,{recall:true})){
    const abstract=(row.analysis?.summary||row.body.split('\n\nDSH 回复摘录')[0]).trim().slice(0,260)
    if(!abstract||seen.has(abstract))continue
    seen.add(abstract)
    result.push({title:row.title,at:row.at,abstract})
    if(result.length===3)break
  }
  return result
}
