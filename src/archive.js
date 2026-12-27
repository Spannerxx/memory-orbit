import {normalize,parseGoal,dayKey} from './model.js'

// Restore content, never trusted session identities, cross-links or model settings.
export function portableNote(row){
  if(!row||typeof row!=='object')throw Error('备份记录无效')
  return {...normalize(row),goal:parseGoal(row.goal)}
}
export function archiveJSON(data){
  return JSON.stringify({format:'memory-orbit/1',createdAt:new Date().toISOString(),
    notes:data.rows.filter(r=>!r.private).map(portableNote),
    sealed:(data.locked||[]).map(r=>r.vault)},null,2)
}
export function archiveMarkdown(rows){
  const plain=s=>s.replace(/[\\`*_{}[\]()<>#+.!|~&-]/g,'\\$&')
  return '# 记忆星盘\n\n'+rows.filter(r=>!r.private).map(r=>
    '## '+dayKey(new Date(r.at))+' · '+plain(r.title.replace(/[\r\n]/g,' '))+'\n\n'+
    [r.domain,r.project,r.person,r.event].filter(Boolean).map(plain).join(' · ')+'\n\n'+
    r.body.split('\n').map(line=>'> '+plain(line)).join('\n')
  ).join('\n\n')
}
export function parseArchive(input){
  if(typeof input!=='string'||input.length>12*1024*1024)throw Error('请选择 12 MB 以内的 JSON 备份')
  let doc
  try{doc=JSON.parse(input.replace(/^\uFEFF/,''))}catch{throw Error('无法解析 JSON 备份')}
  if(doc?.format!=='memory-orbit/1'||!Array.isArray(doc.notes)||!Array.isArray(doc.sealed)||
     doc.notes.length+doc.sealed.length>10000)throw Error('备份格式无效或超过 10000 条')
  return {notes:doc.notes.map(portableNote),sealed:doc.sealed}
}
