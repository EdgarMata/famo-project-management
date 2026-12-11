const COLLECTIONS = new Set(['artigos','lojas','picagens','envios']);
const MAX_FILE = 20 * 1024 * 1024;
const MIME = new Set(['application/pdf','image/jpeg','image/png','image/webp','image/gif']);
const json = (body,status=200,extra={}) => new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...extra}});
function fail(status,message){const e=new Error(message);e.status=status;throw e;}
function validId(id){return typeof id==='string' && id.length>0 && id.length<=500 && !/[\x00-\x1f/\\]/.test(id) && !['__proto__','prototype','constructor','.','..'].includes(id);}
function docInput(x){
  if(!x||!COLLECTIONS.has(x.collection)||!validId(x.id)||!x.data||typeof x.data!=='object'||Array.isArray(x.data))fail(400,'Registo inválido.');
  if(JSON.stringify(x.data).length>2*1024*1024)fail(413,'Registo demasiado grande.');
  return x;
}
function identity(request){
  const id=request.headers.get('oai-authenticated-user-id');
  if(!id)fail(401,'Inicie sessão com a sua conta ChatGPT.');
  let name=request.headers.get('oai-authenticated-user-full-name')||request.headers.get('oai-authenticated-user-email')||'Utilizador';
  if(request.headers.get('oai-authenticated-user-full-name-encoding')==='percent-encoded-utf-8'){try{name=decodeURIComponent(name);}catch{}}
  return {id,email:request.headers.get('oai-authenticated-user-email')||'',name};
}
async function bodyJSON(request,limit=4*1024*1024){
  if(Number(request.headers.get('content-length'))>limit)fail(413,'Pedido demasiado grande.');
  const raw=await request.text();
  if(new TextEncoder().encode(raw).length>limit)fail(413,'Pedido demasiado grande.');
  try{return JSON.parse(raw);}catch{fail(400,'JSON inválido.');}
}
function mutationGuard(request,url){
  if(!['GET','HEAD'].includes(request.method)){
    const origin=request.headers.get('origin');
    if(origin && origin!==url.origin)fail(403,'Origem não autorizada.');
    if(request.headers.get('sec-fetch-site')==='cross-site')fail(403,'Pedido não autorizado.');
  }
}
async function writeDocs(env,records){
  const now=new Date().toISOString();
  const queries=records.map(docInput).map(x=>env.DB.prepare('INSERT INTO documents (collection,id,body,updated_at) VALUES (?,?,?,?) ON CONFLICT(collection,id) DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at').bind(x.collection,x.id,JSON.stringify(x.data),now));
  queries.push(env.DB.prepare("UPDATE metadata SET value=value+1 WHERE key='revision'"));
  await env.DB.batch(queries);
}
function fileKind(bytes){
  if(bytes[0]===0x25&&bytes[1]===0x50&&bytes[2]===0x44&&bytes[3]===0x46)return 'application/pdf';
  if(bytes[0]===0x89&&bytes[1]===0x50&&bytes[2]===0x4e&&bytes[3]===0x47)return 'image/png';
  if(bytes[0]===0xff&&bytes[1]===0xd8)return 'image/jpeg';
  if(String.fromCharCode(...bytes.slice(0,6)).startsWith('GIF8'))return 'image/gif';
  if(String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'image/webp';
  return null;
}
export default {
  async fetch(request,env){
    try{
      const url=new URL(request.url),path=url.pathname;
      mutationGuard(request,url);
      // Sites keeps this deployment owner-private. Never trust a browser-supplied identity.
      // Identity headers are supplied and validated by the hosting gateway.
      const me=identity(request);
      if((path==='/'||path==='/index.html')&&request.method==='GET')return new Response(APP_HTML,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'same-origin'}});
      if(path==='/sites-runtime.js'&&request.method==='GET')return new Response(CLIENT_JS,{headers:{'content-type':'text/javascript; charset=utf-8','cache-control':'no-cache','x-content-type-options':'nosniff'}});
      if(path==='/api/me'&&request.method==='GET'){
        await env.DB.prepare('INSERT INTO profiles (user_id,name) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET name=excluded.name').bind(me.id,me.name).run();
        return json(me);
      }
      if(path==='/api/profiles'&&request.method==='POST'){
        const ids=await bodyJSON(request,64000);
        if(!Array.isArray(ids)||ids.length>100||ids.some(x=>typeof x!=='string'))fail(400,'Utilizadores inválidos.');
        const result=Object.fromEntries(ids.map(id=>[id,{name:'Utilizador anterior'}]));
        if(ids.length){const rows=await env.DB.prepare(`SELECT user_id,name FROM profiles WHERE user_id IN (${ids.map(()=>'?').join(',')})`).bind(...ids).all();for(const row of rows.results)result[row.user_id]={name:row.name};}
        return json(result);
      }
      if(path==='/api/snapshot'&&request.method==='GET'){
        const revision=await env.DB.prepare("SELECT value FROM metadata WHERE key='revision'").first('value');
        const tag='"'+revision+'"';
        if(request.headers.get('if-none-match')===tag)return new Response(null,{status:304,headers:{etag:tag,'cache-control':'no-store'}});
        const rows=await env.DB.prepare('SELECT collection,id,body FROM documents ORDER BY collection,id').all();
        const data=Object.fromEntries([...COLLECTIONS].map(c=>[c,[]]));
        for(const row of rows.results)data[row.collection]?.push({id:row.id,data:JSON.parse(row.body)});
        return json({revision,collections:data},200,{etag:tag});
      }
      const docMatch=path.match(/^\/api\/docs\/([^/]+)\/([^/]+)$/);
      if(docMatch){
        const col=decodeURIComponent(docMatch[1]),id=decodeURIComponent(docMatch[2]);
        if(!COLLECTIONS.has(col)||!validId(id))fail(400,'Identificador inválido.');
        if(request.method==='PUT'){await writeDocs(env,[{collection:col,id,data:await bodyJSON(request)}]);return json({ok:true});}
        if(request.method==='DELETE'){await env.DB.batch([env.DB.prepare('DELETE FROM documents WHERE collection=? AND id=?').bind(col,id),env.DB.prepare("UPDATE metadata SET value=value+1 WHERE key='revision'")]);return json({ok:true});}
      }
      if(path==='/api/import/docs'&&request.method==='POST'){
        const items=await bodyJSON(request,8*1024*1024);
        if(!Array.isArray(items)||!items.length||items.length>25)fail(400,'Importe entre 1 e 25 registos por lote.');
        await writeDocs(env,items);return json({ok:true,count:items.length});
      }
      const assetMatch=path.match(/^\/(?:api\/assets|_blob)\/([^/]+)$/);
      if(assetMatch){
        const id=decodeURIComponent(assetMatch[1]);if(!validId(id))fail(400,'Ficheiro inválido.');
        if(request.method==='GET'){
          const asset=await env.BUCKET.get('assets/'+id);
          if(!asset)return json({error:'Este ficheiro não foi incluído na cópia importada.',assetId:id},404);
          return new Response(asset.body,{headers:{'content-type':asset.httpMetadata?.contentType||'application/octet-stream','content-length':String(asset.size),'cache-control':'private, max-age=3600','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; sandbox"}});
        }
        if(request.method==='PUT'&&path.startsWith('/api/')){
          if(Number(request.headers.get('content-length'))>MAX_FILE)fail(413,'Limite de 20 MB por ficheiro.');
          const buffer=await request.arrayBuffer();if(buffer.byteLength>MAX_FILE)fail(413,'Limite de 20 MB por ficheiro.');
          const mime=fileKind(new Uint8Array(buffer));if(!mime||!MIME.has(mime))fail(415,'Apenas PDF e imagens são aceites.');
          let name;try{name=decodeURIComponent(request.headers.get('x-file-name')||id);}catch{name=id;}
          await env.BUCKET.put('assets/'+id,buffer,{httpMetadata:{contentType:mime}});
          await env.DB.prepare('INSERT INTO asset_metadata (id,name,mime,size,available) VALUES (?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET name=excluded.name,mime=excluded.mime,size=excluded.size,available=1').bind(id,name,mime,buffer.byteLength).run();
          return json({id,sizeBytes:buffer.byteLength});
        }
        if(request.method==='DELETE'&&path.startsWith('/api/')){await env.BUCKET.delete('assets/'+id);await env.DB.prepare('DELETE FROM asset_metadata WHERE id=?').bind(id).run();return json({ok:true});}
      }
      if(path==='/api/assets'&&request.method==='GET'){
        const rows=await env.DB.prepare('SELECT id,name,mime,size FROM asset_metadata WHERE available=1 ORDER BY id').all();return json(rows.results);
      }
      return json({error:'Não encontrado.'},404);
    }catch(error){
      const status=error.status||500;
      if(status===500)console.error('Site request failed',error.message);
      return json({error:status===500?'Não foi possível concluir o pedido. Tente novamente.':error.message},status);
    }
  }
};
