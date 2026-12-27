// Isolated local test surface. No filesystem paths or DSH state are exposed.
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
const port=Number(process.env.PORT||42819)
createServer((req,res)=>{
  if (req.headers.host!=='127.0.0.1:'+port || !['/','/mobile'].includes(req.url)){
    res.writeHead(404);res.end();return
  }
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',"Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"})
  const html=readFileSync(new URL('../preview.html',import.meta.url),'utf8')
  res.end(req.url==='/'?html:html.replace('width=device-width','width=390').replace('<div id="orbit"','<div style="max-width:390px;height:844px;margin:auto" id="orbit"'))
}).listen(port,'127.0.0.1',()=>console.log('Preview http://127.0.0.1:'+port+'/ and /mobile'))
