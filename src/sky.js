import {memoryWeight} from './retrieval.js'
// Positions are derived from dates and stable note ids, never from array order.
function seeded(key) {
  let s=1779033703
  for (const c of key) s=Math.imul(s^c.charCodeAt(0),3432918353)
  return ()=>((s=(Math.imul(1664525,s)+1013904223)>>>0)/4294967296)
}
const tau = Math.PI*2
const pos = (angle,r) => [300+Math.sin(angle)*r,300-Math.cos(angle)*r]
const gold = '#ffb033'
const white = '#f7f8ff'

// A local calendar day is not necessarily 24 hours (DST).
export function dialDate(state, step=0) {
  const middle=Math.ceil(new Date(state.year,state.month,0).getDate()/2)
  const date=new Date(state.year,state.month-1,(state.day||middle)+step,12)
  if(date.getFullYear()<1970)return new Date(1970,0,1,12)
  if(date.getFullYear()>9999)return new Date(9999,11,31,12)
  return date
}

export function renderSky(canvas, rows, state, tint) {
  const mini=Boolean(tint)
  const month=mini ? 0 : state.month
  const size=mini?320:Math.min(1800,Math.max(960,Math.round(canvas.clientWidth*(devicePixelRatio||1)*1.25)))
  canvas.width=canvas.height=size
  const c=canvas.getContext('2d')
  c.scale(size/600,size/600)
  const dots=[], labels=[]
  const circle=(x,y,r,color,fill=true)=>{
    c.beginPath(); c.arc(x,y,r,0,tau)
    if (fill) {c.fillStyle=color;c.fill()}
    else {c.strokeStyle=color;c.stroke()}
  }
  const line=(a,b,width,color)=>{
    c.beginPath(); c.moveTo(...a); c.lineTo(...b)
    c.lineWidth=width; c.lineCap='round'; c.strokeStyle=color; c.stroke()
  }
  const glow=(x,y,r,color,amount)=>{
    const grad=c.createRadialGradient(x,y,0,x,y,r)
    grad.addColorStop(0,color);grad.addColorStop(1,color+'00')
    c.globalAlpha=amount
    circle(x,y,r,grad)
    c.globalAlpha=1
  }
  function label(s,x,y,px,color,weight=500) {
    c.fillStyle=color
    c.font=weight+' '+px+'px -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei","Segoe UI",sans-serif'
    c.textAlign='center'; c.textBaseline='middle'; c.fillText(s,x,y)
  }
  const days = new Date(state.year,month,0).getDate()
  const bins=Array(mini?48:month?days:96).fill(0)
  const center=month?dialDate(state).getDate():0
  const offset=state.offset||0
  const pitch=.0305
  const arc=(i,r)=>[300+Math.sin(i*pitch)*r,724-Math.cos(i*pitch)*r]
  for (const row of rows) {
    const date=new Date(row.at), m=date.getMonth(), d=date.getDate()-1
    const fraction=(d+.5)/new Date(state.year,m+1,0).getDate()
    const part=(m+fraction)/12
    const rand=seeded(row.id)
    bins[month?d:Math.floor(part*bins.length)]++
    const radial = (rand()+rand()+rand())/3
    let xy
    if (month) {
      const t=d+1-center+offset+(rand()-.5)*.64
      if(Math.abs(t)>15.55)continue
      xy=arc(t,260+rand()*240)
      xy[0]=300+(xy[0]-300)*480/(724-xy[1])
    } else {
      xy=pos(part*tau+(rand()-.5)*.042, (mini?125:74)+radial*(mini?96:155))
    }
    dots.push({row,x:xy[0],y:xy[1],dim:month&&state.day&&d+1!==state.day,color:tint||(row.kind==='fact'?white:gold),rand})
  }
  if (month) {
    label(state.year+' 年',300,18,16,'#a09fa7')
    label(month+' 月'+(state.day?' '+state.day+' 日':''),300,54,31,gold,650)
    for(const direction of [-1,1]) {
      const m=(month+direction+11)%12+1
      const x=300+direction*214
      label(m+' 月',x,72,20,'#acadb4')
      labels.push({x,y:72,m:month+direction})
    }
    const first=Math.ceil(-15.55-offset),last=Math.floor(15.55-offset)
    const peak=Math.max(...bins,1)
    for(let i=first;i<=last;i++){
      const date=new Date(state.year,month-1,center+i,12)
      if(date.getFullYear()<1970||date.getFullYear()>9999)continue
      const d=date.getDate(),local=date.getMonth()+1===month
      const count=local?bins[d-1]:0
      const p=r=>arc(i+offset,r)
      const current=state.day&&i===0
      const color=current?gold:local?'#c7c7cf':'#71717b'
      line(p(554),p(591),8,local?'#34343b':'#212127')
      if(count)line(p(554),p(554+37*Math.pow(count/peak,.72)),8,gold)
      if(current||((d===1||d%5===0&&!(d===30&&new Date(state.year,month-1,center+i+1).getDate()===1))&&(!state.day||Math.abs(i)>1))){
        label(String(d),...p(617),current?20:17,color,current?700:500)
      }
      if(current) {
        line(p(539),p(594),3,gold)
        circle(...p(538),5,gold)
      }
    }
    if(state.day) {
      glow(300,251,95,'#ffb033',.09)
      line([294,81],[306,81],3,gold)
    }
    for(const r of [235,345,455,550]) {
      c.lineWidth=1;c.beginPath();c.arc(300,724,r,-Math.PI/2-.495,-Math.PI/2+.495)
      c.strokeStyle='#ffffff0c';c.stroke()
    }
  } else if(!mini) {
    glow(300,300,253,'#623c16',.11)
    c.lineWidth=1
    for (const r of [94,142,190,234]) {
      c.setLineDash(r===234?[]:[1,5])
      circle(300,300,r,'#ffffff19',false)
    }
    c.setLineDash([])
    for(let i=0;i<12;i++){
      const a=tau*i/12
      line(pos(a,70),pos(a,235),.7,'#ffffff0e')
      const [x,y]=pos(a+tau/24,290)
      const now=new Date()
      const current=state.year===now.getFullYear() && i===now.getMonth()
      label(i+1+'月',x,y,18,current?gold:'#b8b8c0',current?650:450)
      labels.push({x,y,m:i+1})
    }
  }
  const max=Math.max(...bins,1)
  if(!month)bins.forEach((count,i)=>{
    const fraction=(i+.5)/bins.length
    const p=r=>pos(fraction*tau,r)
    const start=mini?241:244
    const height=mini?32:23
    const width=mini?10:6.6
    line(p(start),p(start+height),width,mini?'#39393f':'#2b2c31')
    if (count) line(p(start),p(start+height*Math.pow(count/max,.72)),width,tint||gold)
  })
  c.globalCompositeOperation='lighter'
  const now=Date.now()
  for (const {row,x,y,color,rand,dim} of dots) {
    if(dim) {
      glow(x,y,13,color,.07)
      circle(x,y,3,color+'62')
      continue
    }
    const power=Math.min(1,.42*rand()+.53*memoryWeight(row,now))
    const radius=(mini?4.5:month?4.6:1.2)+power**2*(mini?3:month?2:1.35)
    // Dim dust provides texture. Only the bright cores represent notes.
    if (!mini) {
      glow(x,y,month?32:21,color,month?.07:.028)
      for (let k=0;k<(month?22:15);k++){
        const dir=rand()*tau, spread=rand()**1.4*(month?36:17)
        const sx=x+Math.cos(dir)*spread,sy=y+Math.sin(dir)*spread
        c.globalAlpha=.14+rand()*.58
        circle(sx,sy,rand()*.85+.18,color)
      }
      c.globalAlpha=1
    }
    glow(x,y,radius*4.8,color,.20+power*.12)
    glow(x,y,radius*2.3,color,.33)
    circle(x,y,radius*.81,color)
    if (!mini && (row.starred||row.goal||power>.92)) {
      const n=radius*3.4
      line([x-n,y],[x+n,y],.6,color+'86')
      line([x,y-n],[x,y+n],.65,color+'86')
    }
    if (month) {c.lineWidth=1.2;circle(x,y,12,color+'45',false)}
  }
  c.globalCompositeOperation='source-over'
  if (!mini && !month) {
    c.lineWidth=1.2
    circle(300,300,62,'#101014')
    circle(300,300,62,'#ffffff1c',false)
    label(state.until||String(state.year),300,289,state.until?26:32,state.until?gold:'#fafafa',650)
    label('共 '+rows.length+' 条记忆',300,321,14,'#b1b1b8')
  }
  if (month) {
    label(state.day?'当天 '+bins[state.day-1]+' 条  ·  全月 '+rows.length+' 条':'共 '+rows.length+' 条记忆',300,538,19,'#d6d6dd')
    label('滚动切换日期  ·  点击刻度定位',300,572,17,'#9696a3')
  }
  return (x,y)=>{
    const found=labels.find(l=>Math.abs(l.x-x)<25&&Math.abs(l.y-y)<21)
    if (found) return found
    if(month){
      const radius=Math.hypot(x-300,724-y)
      const pos=Math.atan2(x-300,724-y)/pitch
      if(radius>=528&&radius<=634&&Math.abs(pos)<15.55){
        const step=Math.round(pos-offset)
        return {step,date:dialDate(state,step)}
      }
    }
    const r=Math.hypot(x-300,y-300)
    if (!month && r>235 && r<280) {
      return labels[Math.floor(((Math.atan2(x-300,300-y)+tau)%tau)*12/tau)]
    }
    let nearest=null,dist=month?18:12
    for(const point of dots){
      const gap=Math.hypot(x-point.x,y-point.y)
      if(gap<dist){dist=gap;nearest=point}
    }
    return nearest
  }
}
