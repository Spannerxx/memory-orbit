const examples=[
  ['搭好第一版记忆星盘','把一年的记录放到一张星盘上，终于能看清哪些日子留下了最多的片段。','工作','产品设计','小林'],
  ['留一点空白给自己','散步时没戴耳机，才发现河边能听到那么多种鸟鸣。慢下来，反而想清楚了几个问题。','生活','散步',''],
  ['冬日的西湖骑行','沿着湖边骑了 18 公里，在北山街停下来晒了会儿太阳。','健康','骑行','阿哲'],
  ['想去看看冬天的海','比起打卡很多景点，我更想在一个安静的小镇住上几天。','旅行','海边','小林'],
  ['校准台架测试数据','复核了低温段的三组数据，补齐了环境温度和采样频率的标注。','工作','台架试验','陈工'],
  ['凌晨的第一班车','六点出发，抵达车站时天刚亮。路边的早餐铺已经冒出了热气。','旅行','出发',''],
  ['把讨论变成草图','一起画十分钟流程图，比反复解释一次接口更容易发现彼此理解的差异。','工作','团队讨论','小林'],
  ['试了新的手冲配方','水温调到 91 度，粉水比 1 比 15。这次入口的果香更明显。','生活','咖啡',''],
  ['完成五公里慢跑','跑完绕湖的一圈，最后一公里的心率比上周稳定。','健康','跑步','阿哲'],
  ['一张老照片','翻出旅行时拍的照片，最喜欢的还是大家在车站等车时的那张。','生活','摄影','小林'],
  ['重新整理需求文档','给每条需求补上验证方法，保留了评审时提到的三个边界条件。','工作','评审','陈工'],
  ['做减法的周末','把周末的时间留给做饭和读书，无需把日程排满。','生活','阅读',''],
  ['和伙伴一起爬山','翻过最后一段石阶，云雾刚好散开，远处的山脊露了出来。','旅行','徒步','阿哲'],
  ['开始记录睡眠','把手机留在客厅，连续几天都比平时早睡了半小时。','健康','睡眠',''],
  ['让工具记住选择','重复的配置应该由工具在本地保存，下一次打开时就能接着做。','工作','产品设计','']
]
let rows=[]
const currentYear=new Date().getFullYear()
const random=seeded('winter-archive')
const counts=[27,20,24,14,15,28,21,13,17,19,22,26]
for(let m=11;m>=0;m--){
  for(let i=0;i<counts[m];i++){
    const idx=rows.length
    const [title,body,domain,event,person]=examples[idx<5?idx:Math.floor(random()*examples.length)]
    const day=m===11&&i<4?[26,26,25,24][i]:1+Math.floor(random()*(m===11?23:27))
    const at=new Date(currentYear,m,day,idx===0?18:idx===1?9:8+Math.floor(random()*14),idx===0?32:Math.floor(random()*60)).getTime()
    rows.push({title,body,domain,event,person,id:'demo-'+idx,at,kind:idx===0?'fact':idx===1?'thought':idx===2?'fact':idx===3?'thought':random()<.6?'fact':'thought',starred:idx===0||idx%11===0})
  }
}
for(const [i,amount] of [[0,12],[1,10]]){
  Object.assign(rows[i],{project:'星盘计划',body:'预算为'+amount+'万元。'+rows[i].body})
}
let serial=0
const demo={demo:true,async call(action,payload){
  const row=rows.find(r=>r.id===payload.id)
  if(action==='review'){
    const result=reviewedNote(relationIndex(rows),payload)
    rows.find(r=>r.id===result.id).reviews=result.reviews
  }
  if(action==='create') rows.push({...payload.note,id:'new-'+serial++,parent:payload.parent})
  if(action==='edit') Object.assign(row,payload.note,{reviews:[],version:'revision-'+serial++})
  if(action==='delete') rows=rows.filter(r=>r!==row)
  if(action==='goal')row.goal=parseGoal(payload.goal)
  if(action==='star') row.starred=!row.starred
  return {rows:rows.sort((a,b)=>b.at-a.at),scope:'sample',spaces:[{id:'sample',title:'个人空间'}],settings:defaults}
}}
mountOrbit(document.getElementById('orbit'),demo,css,logo)
