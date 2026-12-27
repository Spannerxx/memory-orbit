import {win32,posix} from 'node:path'

// DSH can serialize drive paths with either separator. Match the complete
// registered root, never a prefix. Do not guess when two roots differ by case.
function key(value){
  if(typeof value!=='string'||!value||value.includes('\0'))return
  if(/^[a-z]:[\\/]|^[\\/]{2}[^\\/]+[\\/][^\\/]+/i.test(value)){
    if(/^[\\/]{2}[?.][\\/]/.test(value))return
    const normalized=win32.normalize(value)
    const path=normalized.length>3?normalized.replace(/\\$/,''):normalized
    return {path,fold:path.toLowerCase()}
  }
  if(!value.startsWith('/'))return
  // POSIX names may contain a literal backslash and can be case-sensitive.
  const path=posix.normalize(value).replace(/\/$/,'')||'/'
  return {path,fold:path}
}

export function workspaceLookup(spaces){
  const exact=new Map(),folded=new Map()
  const add=(map,id,w)=>map.set(id,map.has(id)?null:w)
  for(const w of spaces){
    const k=key(w.path)
    if(!k)continue
    add(exact,k.path,w)
    add(folded,k.fold,w)
  }
  return cwd=>{
    const k=key(cwd)
    if(!k)return
    return (exact.has(k.path)?exact.get(k.path):folded.get(k.fold))||undefined
  }
}
