import {scrypt,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto'
import {promisify} from 'node:util'

const derive=promisify(scrypt)
const format='orbit-aes256gcm-1'
function checkPassword(pass){
  if(typeof pass!=='string'||pass.length<10||pass.length>256)throw Error('口令长度须为 10 至 256 个字符')
}
export function validateBox(box){
  if(box?.format!==format||typeof box.data!=='string'||box.data.length>200000||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(box.data)||Buffer.from(box.data,'base64').length<=44)
    throw Error('无效的加密记忆')
  return {format,data:box.data}
}
async function keyFor(pass,salt){
  checkPassword(pass)
  return derive(pass,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024})
}
export async function seal(record,pass){
  const salt=randomBytes(16),iv=randomBytes(12)
  const key=await keyFor(pass,salt)
  try{
    const cipher=createCipheriv('aes-256-gcm',key,iv)
    cipher.setAAD(Buffer.from(format))
    const body=Buffer.concat([cipher.update(JSON.stringify(record),'utf8'),cipher.final()])
    return validateBox({format,data:Buffer.concat([salt,iv,cipher.getAuthTag(),body]).toString('base64')})
  }finally{key.fill(0)}
}
export async function unseal(box,pass){
  const raw=Buffer.from(validateBox(box).data,'base64')
  const key=await keyFor(pass,raw.subarray(0,16))
  try{
    const cipher=createDecipheriv('aes-256-gcm',key,raw.subarray(16,28))
    cipher.setAAD(Buffer.from(format))
    cipher.setAuthTag(raw.subarray(28,44))
    return JSON.parse(Buffer.concat([cipher.update(raw.subarray(44)),cipher.final()]).toString('utf8'))
  }catch{throw Error('口令不正确或密文已损坏')}
  finally{key.fill(0)}
}
