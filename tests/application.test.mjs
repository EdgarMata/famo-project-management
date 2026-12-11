import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {crc32,deflateRawSync} from 'node:zlib';
import worker from '../dist/server/index.js';

const schema=await readFile(new URL('../drizzle/0000_storage.sql',import.meta.url),'utf8');
function environment(){
  const sql=new DatabaseSync(':memory:');sql.exec(schema.replaceAll('--> statement-breakpoint',''));
  const prepare=query=>{
    let args=[];const s={bind(...values){args=values;return s;},async run(){return sql.prepare(query).run(...args);},async all(){return {results:sql.prepare(query).all(...args)};},async first(key){const row=sql.prepare(query).get(...args);return key?row?.[key]:row;},sync(){return sql.prepare(query).run(...args);}};return s;
  };
  const blobs=new Map();
  return {DB:{prepare,async batch(queries){sql.exec('BEGIN');try{const result=queries.map(q=>q.sync());sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}},BUCKET:{async put(id,buffer,meta){blobs.set(id,{buffer:buffer.slice(0),meta});},async get(id){const x=blobs.get(id);return x?{body:new Blob([x.buffer]).stream(),size:x.buffer.byteLength,httpMetadata:x.meta.httpMetadata}:null;},async delete(id){blobs.delete(id);}}};
}
function request(path,options={}){
  return new Request('https://example.test'+path,{...options,headers:{'oai-authenticated-user-id':'user-one','oai-authenticated-user-email':'owner@example.test','oai-authenticated-user-full-name':'Edgar',...options.headers}});
}
const call=(env,path,options)=>worker.fetch(request(path,options),env);
test('serves the application HTML and parses its scripts',async()=>{
  const original=await readFile(new URL('../web/original.html',import.meta.url),'utf8');assert.ok(original.includes("Importar pasta de referências"));
  for(const match of original.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))new vm.Script(match[1]);
  const response=await call(environment(),'/');assert.equal(response.status,200);assert.equal(await response.text(),original.replace('<script>','<script src="/sites-runtime.js"></script>\n<script>'));
});
test('requires authentication and rejects cross-origin mutations',async()=>{
  const env=environment();assert.equal((await worker.fetch(new Request('https://example.test/api/snapshot'),env)).status,401);
  assert.equal((await call(env,'/api/docs/lojas/a',{method:'PUT',headers:{origin:'https://other.test'},body:'{}'})).status,403);
});
test('stores, synchronizes, updates and deletes original document IDs',async()=>{
  const env=environment(),item={nome:'Loja Águeda',itens:[{uid:'line-original',artigoId:'REF001',qtd:8}]};
  const first=await call(env,'/api/snapshot'),tag=first.headers.get('etag');assert.equal((await call(env,'/api/snapshot',{headers:{'if-none-match':tag}})).status,304);
  assert.equal((await call(env,'/api/docs/lojas/loja-original',{method:'PUT',body:JSON.stringify(item)})).status,200);
  const updated=await call(env,'/api/snapshot',{headers:{'if-none-match':tag}});assert.equal(updated.status,200);const data=await updated.json();assert.deepEqual(data.collections.lojas,[{id:'loja-original',data:item}]);
  item.itens[0].qtd=12;await call(env,'/api/docs/lojas/loja-original',{method:'PUT',body:JSON.stringify(item)});assert.equal((await (await call(env,'/api/snapshot')).json()).collections.lojas[0].data.itens[0].qtd,12);
  await call(env,'/api/docs/lojas/loja-original',{method:'DELETE'});assert.equal((await (await call(env,'/api/snapshot')).json()).collections.lojas.length,0);
});
test('imports linked records without changing compound IDs or component marks',async()=>{
  const env=environment(),records=[{collection:'artigos',id:'REF001',data:{ref:'REF001',codigos:[{uid:'piece-original'}]}},{collection:'lojas',id:'shop',data:{itens:[{uid:'line',artigoId:'REF001',qtd:8}]}},{collection:'picagens',id:'shop~line~corte',data:{lojaId:'shop',itemUid:'line',artigoId:'REF001',comps:{'piece-original':{por:'old-user',em:'2026-12-04T17:24Z'}}}},{collection:'envios',id:'dispatch',data:{lojaId:'shop',itemUid:'line',artigoId:'REF001',qtd:8}}];
  assert.equal((await call(env,'/api/import/docs',{method:'POST',body:JSON.stringify(records)})).status,200);
  const snapshot=await(await call(env,'/api/snapshot')).json();for(const r of records)assert.deepEqual(snapshot.collections[r.collection][0],{id:r.id,data:r.data});
  assert.equal((await call(env,'/api/import/docs',{method:'POST',body:JSON.stringify(Array(26).fill(records[0]))})).status,400);
  assert.equal((await call(env,'/api/docs/unknown/a',{method:'PUT',body:'{}'})).status,400);
  assert.equal((await call(env,'/api/docs/artigos/__proto__',{method:'PUT',body:'{}'})).status,400);
});
test('preserves PDF bytes and asset IDs and reports missing drawings',async()=>{
  const env=environment(),bytes=new TextEncoder().encode('%PDF-1.7\noriginal PDF bytes\n%%EOF');
  const response=await call(env,'/api/assets/asset-original',{method:'PUT',body:bytes,headers:{'x-file-name':encodeURIComponent('Desenho geral.pdf')}});assert.equal(response.status,200);assert.deepEqual(await response.json(),{id:'asset-original',sizeBytes:bytes.length});
  const download=await call(env,'/_blob/asset-original');assert.equal(download.headers.get('content-type'),'application/pdf');assert.deepEqual(new Uint8Array(await download.arrayBuffer()),bytes);
  assert.equal((await call(env,'/_blob/missing')).status,404);assert.equal((await call(env,'/api/assets/unsafe',{method:'PUT',body:'<script>alert(1)</script>',headers:{'content-type':'application/pdf'}})).status,415);
  await call(env,'/api/assets/asset-original',{method:'DELETE'});assert.equal((await call(env,'/_blob/asset-original')).status,404);
});
test('attributes new marks to the signed-in user and preserves historical authors',async()=>{
  const env=environment(),me=await(await call(env,'/api/me')).json();assert.equal(me.id,'user-one');
  const profiles=await(await call(env,'/api/profiles',{method:'POST',body:JSON.stringify(['user-one','old-user'])})).json();assert.equal(profiles['user-one'].name,'Edgar');assert.equal(profiles['old-user'].name,'Utilizador anterior');
});

function runtimeContext(){
  const context=vm.createContext({window:{DecompressionStream,addEventListener(){}},document:{addEventListener(){},hidden:false},console,TextDecoder,TextEncoder,Uint8Array,Uint32Array,DataView,Blob,Response,DecompressionStream,crypto,URL,setTimeout(){return 1;},clearTimeout(){},queueMicrotask,fetch:async()=>new Response('{}')});
  return context;
}
function zipFixture(name,body,method=8){
  const n=Buffer.from(name),raw=Buffer.from(body),packed=method===8?deflateRawSync(raw):raw,crc=crc32(raw),local=Buffer.alloc(30+n.length),central=Buffer.alloc(46+n.length),end=Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(method,8);local.writeUInt32LE(crc,14);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(raw.length,22);local.writeUInt16LE(n.length,26);n.copy(local,30);
  central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(method,10);central.writeUInt32LE(crc,16);central.writeUInt32LE(packed.length,20);central.writeUInt32LE(raw.length,24);central.writeUInt16LE(n.length,28);n.copy(central,46);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(central.length,12);end.writeUInt32LE(local.length+packed.length,16);
  return new Blob([local,packed,central,end]);
}
const runtimeSource=await readFile(new URL('../web/runtime.js',import.meta.url),'utf8');
test('sends CSRF on private writes and returns to login after session expiry', async () => {
  const context = runtimeContext();
  const requests = [];
  const redirects = [];
  context.document.querySelector = () => ({content: 'synthetic-csrf-token'});
  context.window.location = {replace: path => redirects.push(path)};
  context.fetch = async (path, options) => {
    requests.push({path, options});
    return path === '/api/snapshot' ? new Response(null, {status: 304}) : new Response('{}');
  };
  vm.runInContext(runtimeSource, context);
  const db = await context.window.claude.use('db');
  await db.doc('artigos/fixture').set({ref: 'ABC'});
  assert.equal(requests[0].options.headers['X-CSRF-Token'], 'synthetic-csrf-token');
  assert.equal(requests[0].options.headers['content-type'], 'application/json');
  assert.equal(requests[1].options.headers['X-CSRF-Token'], undefined);

  context.fetch = async () => new Response('{}', {status: 401});
  await assert.rejects(() => db.doc('artigos/fixture').delete(), {code: 'revoked'});
  assert.deepEqual(redirects, ['/login']);
});

test('preserves cutting list data and formatting in the new Excel exporter', async () => {
  const html = await readFile(new URL('../web/original.html', import.meta.url), 'utf8');
  const source = html.slice(html.indexOf('async function saveCorteXlsx('), html.indexOf('function prodSheets('));
  const exported = [];
  const saved = [];
  const blob = new Blob(['synthetic xlsx']);
  const context = vm.createContext({
    CORTE_XLSX_SRC: 'synthetic.js',
    loadScript: async () => {},
    downloads: {save: async options => saved.push(options)},
    writeXlsxFile(rows, options) {
      exported.push(JSON.parse(JSON.stringify({rows, options})));
      return {toBlob: async () => blob};
    },
  });
  vm.runInContext(source, context);
  const data = [['Peça', 'Quantidade'], ['Painel', 2], ['Prateleira', 3]];
  data.amarelo = [1];
  await context.saveCorteXlsx('fixture.xlsx', data, [20, 12]);
  assert.deepEqual(exported[0], {
    rows: [
      [{value: 'Peça', fontWeight: 'bold'}, {value: 'Quantidade', fontWeight: 'bold'}],
      [{value: 'Painel', backgroundColor: '#FFFF00'}, {value: 2, backgroundColor: '#FFFF00'}],
      [{value: 'Prateleira'}, {value: 3}],
    ],
    options: {sheet: 'Lista de corte', columns: [{width: 20}, {width: 12}]},
  });
  assert.equal(saved[0].data, blob);
  assert.equal(saved[0].filename, 'fixture.xlsx');
});

test('reads ZIP deflate and stored files, and exports re-importable original IDs',async()=>{
  const context=runtimeContext();vm.runInContext(runtimeSource.replace(/\}\)\(\);\s*$/,'globalThis.zipTest={openZip,zipStored};})();'),context);
  for(const method of [0,8]){const entries=await context.zipTest.openZip(zipFixture('dados/artigos/REF001.json','{"ref":"REF001","nome":"Peça"}',method));assert.equal(entries[0].name,'dados/artigos/REF001.json');assert.equal(new TextDecoder().decode(await entries[0].bytes()),'{"ref":"REF001","nome":"Peça"}');}
  const out=context.zipTest.zipStored([{name:'dados/picagens/shop~line~corte.json',bytes:new TextEncoder().encode('{"uid":"original"}')}]);const back=await context.zipTest.openZip(out);assert.equal(back[0].name,'dados/picagens/shop~line~corte.json');assert.equal(new TextDecoder().decode(await back[0].bytes()),'{"uid":"original"}');
});
test('rejects unsafe ZIP paths, corrupt entries and non-ZIP input',async()=>{
  const context=runtimeContext();vm.runInContext(runtimeSource.replace(/\}\)\(\);\s*$/,'globalThis.zipTest={openZip};})();'),context);
  await assert.rejects(()=>context.zipTest.openZip(zipFixture('../outside.json','{}')),/inseguro/);
  const damaged=new Uint8Array(await zipFixture('a.json','{}',0).arrayBuffer());damaged[36]^=1;const list=await context.zipTest.openZip(new Blob([damaged]));await assert.rejects(()=>list[0].bytes(),/Integridade/);
  await assert.rejects(()=>context.zipTest.openZip(new Blob(['not a zip'])),/ZIP inválido/);
});

test('folder import restores absent drawings under original IDs and skips present unchanged assets',async()=>{
  const html=await readFile(new URL('../web/original.html',import.meta.url),'utf8');
  const source=html.slice(html.indexOf('async function importPasta(files)'),html.indexOf('/* ---------- exports ---------- */'));
  const uploads=[],deletions=[],writes=[],messages=[];
  const original={id:'CLC001B1B',ref:'CLC001B1B',desenhosGerais:[{id:'missing-thumb',nome:'folder',tamanho:10,modificado:100},{id:'present-pdf',nome:'10.a',ficheiro:'10.a.pdf',tamanho:10,modificado:100}],componentes:[{id:'missing-component',nome:'P1',peca:'P1',ficheiro:'03.4 P1.pdf',tamanho:10,modificado:100}],codigos:[{uid:'original-piece',peca:'P1',processo:[]}]};
  const context=vm.createContext({S:{artigos:{CLC001B1B:original}},refFromFolder:n=>n.replace(/\s*-\s*\d+\s*UN$/i,'').trim(),idFromRef:n=>n,EXT_MAQ:{},isListaPdf:()=>false,confirmBox:async()=>true,assets:{available:async()=>new Set(['present-pdf']),upload:async(f,opts)=>{uploads.push([f.name,opts.id]);return {id:opts.id||'new',sizeBytes:f.size};},delete:async id=>deletions.push(id)},db:{doc:path=>({set:async d=>writes.push([path,d])})},clean:x=>JSON.parse(JSON.stringify(x)),openModal:html=>{messages.push(html);return {}},$:()=>({style:{}}),closeModal(){},render(){},toast:s=>messages.push(s),matchPeca:()=> 'P1',normPeca:x=>x,assetInUse:()=>false,esc:x=>x,rid:()=> 'new-piece'});
  vm.runInContext(source,context);
  const file=name=>({name,webkitRelativePath:'root/CLC001B1B - 2UN/'+name,lastModified:100,size:10});
  await context.importPasta([file('folder.jpg'),file('10.a.pdf'),file('03.4 P1.pdf')]);
  assert.deepEqual(uploads,[['folder.jpg','missing-thumb'],['03.4 P1.pdf','missing-component']]);
  assert.deepEqual(deletions,[]);assert.equal(writes.length,1);assert.equal(writes[0][1].codigos[0].uid,'original-piece');assert.match(messages.at(-1),/<b>2<\/b> ficheiros em falta recuperados/);
});
