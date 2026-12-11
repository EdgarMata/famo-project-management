/* Sites compatibility layer. The original HTML is preserved in original.html. */
(() => {
  'use strict';
  const cols=['artigos','lojas','picagens','envios'],listeners=new Map();
  const csrf = document.querySelector?.('meta[name="famo-csrf"]')?.content;
  let state=null,etag=null,polling=false,timer,mePromise,connected=true;
  const copy=x=>JSON.parse(JSON.stringify(x));
  function checkSession(response){
    if(csrf && response.status===401) window.location.replace('/login');
    return response;
  }
  async function api(path,options={}){
    if(csrf && options.method && !['GET','HEAD'].includes(options.method)){
      options={...options,headers:{...options.headers,'X-CSRF-Token':csrf}};
    }
    let response;
    try{response=checkSession(await fetch(path,{credentials:'same-origin',...options}));}
    catch{throw Object.assign(new Error('Ligação perdida. Verifique a rede e tente novamente.'),{code:'unavailable'});}
    if(!response.ok){let error;try{error=(await response.json()).error;}catch{}throw Object.assign(new Error(error||'Não foi possível concluir o pedido.'),{code:response.status===401?'revoked':response.status>=500?'unavailable':'invalid_argument'});}
    return response.status===204?null:response.json();
  }
  const jsonRequest=data=>({headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  function notify(col){
    const docs=(state?.collections[col]||[]).map(d=>({id:d.id,data:()=>copy(d.data)}));
    for(const l of listeners.get(col)||[]){try{l.next({docs,metadata:{fromCache:false}});}catch(e){console.error('Application render error',e);}}
  }
  async function poll(force=false){
    if(polling)return;
    polling=true;
    try{
      const response=checkSession(await fetch('/api/snapshot',{credentials:'same-origin',headers:!force&&etag?{'if-none-match':etag}:{}}));
      if(response.status===304){if(!connected){connected=true;for(const c of listeners.keys())notify(c);}return;}
      if(!response.ok)throw Object.assign(new Error('Ligação perdida'),{code:response.status===401?'revoked':'unavailable'});
      state=await response.json();etag=response.headers.get('etag');connected=true;
      for(const col of listeners.keys())notify(col);
    }catch(e){connected=false;for(const ls of listeners.values())for(const l of ls)l.error?.(e);}
    finally{polling=false;clearTimeout(timer);timer=setTimeout(()=>poll(),document.hidden?10000:2000);}
  }
  function doc(path){
    const i=path.indexOf('/'),collection=path.slice(0,i),id=path.slice(i+1);
    if(!cols.includes(collection)||!id)throw new Error('Documento inválido');
    const endpoint='/api/docs/'+collection+'/'+encodeURIComponent(id);
    return {id,
      async set(data){await api(endpoint,{method:'PUT',...jsonRequest(data)});etag=null;await poll(true);},
      async delete(){await api(endpoint,{method:'DELETE'});etag=null;await poll(true);}
    };
  }
  const db={doc,collection(collection){
    if(!cols.includes(collection))throw new Error('Coleção inválida');
    return {doc(id=crypto.randomUUID()){return doc(collection+'/'+id);},onSnapshot(next,error){
      const l={next,error};if(!listeners.has(collection))listeners.set(collection,new Set());listeners.get(collection).add(l);
      if(state)queueMicrotask(()=>notify(collection));else poll();
      return ()=>listeners.get(collection).delete(l);
    }};
  }};
  function saveFile(filename,data){
    const blob=data instanceof Blob?data:new Blob([data]);
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.hidden=true;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  const assets={async available(){return new Set((await api("/api/assets")).map(x=>x.id));},async upload(file,{id=crypto.randomUUID()}={}){
    if(file.size>20*1024*1024)throw Object.assign(new Error('Limite de 20 MB'),{code:'too_large'});
    return api('/api/assets/'+encodeURIComponent(id),{method:'PUT',headers:{'content-type':file.type||'application/octet-stream','x-file-name':encodeURIComponent(file.name)},body:file});
  },async delete(id){await api('/api/assets/'+encodeURIComponent(id),{method:'DELETE'});}};
  const me=()=>mePromise||(mePromise=api('/api/me').catch(e=>{mePromise=null;throw e;}));
  const user={id:async()=>(await me()).id,me,profiles:ids=>api('/api/profiles',{method:'POST',...jsonRequest(ids)})};
  const services={db,assets,downloads:{save:async({filename,data})=>saveFile(filename,data)},user};
  window.claude={async use(name){if(!(name in services))throw new Error('Serviço desconhecido');return services[name];}};
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){etag=null;poll(true);}});
  window.addEventListener('online',()=>{etag=null;poll(true);});

  const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
  function crc32(bytes){let n=0xffffffff;for(const b of bytes)n=crcTable[(n^b)&255]^(n>>>8);return (n^0xffffffff)>>>0;}
  async function openZip(file){
    if(file.size>300*1024*1024)throw new Error('O ZIP excede o limite de 300 MB.');
    const bytes=new Uint8Array(await file.arrayBuffer()),v=new DataView(bytes.buffer);
    let end=bytes.length-22;
    while(end>=Math.max(0,bytes.length-65557)&&v.getUint32(end,true)!==0x06054b50)end--;
    if(end<0||end<bytes.length-65557)throw new Error('ZIP inválido ou incompleto.');
    if(v.getUint16(end+4,true)!==0||v.getUint16(end+6,true)!==0)throw new Error('ZIP dividido não suportado.');
    const count=v.getUint16(end+10,true);let offset=v.getUint32(end+16,true),total=0;
    if(count===65535||count>10000)throw new Error('ZIP64 ou demasiados ficheiros.');
    const entries=[],decoder=new TextDecoder('utf-8',{fatal:true});
    for(let i=0;i<count;i++){
      if(offset+46>bytes.length||v.getUint32(offset,true)!==0x02014b50)throw new Error('Índice ZIP inválido.');
      const flags=v.getUint16(offset+8,true),method=v.getUint16(offset+10,true),crc=v.getUint32(offset+16,true),compressed=v.getUint32(offset+20,true),size=v.getUint32(offset+24,true),n=v.getUint16(offset+28,true),extra=v.getUint16(offset+30,true),comment=v.getUint16(offset+32,true),local=v.getUint32(offset+42,true);
      const name=decoder.decode(bytes.slice(offset+46,offset+46+n)).replaceAll('\\','/');
      if(flags&1)throw new Error('ZIP protegido por palavra-passe não suportado.');
      if(name.startsWith('/')||name.split('/').includes('..'))throw new Error('Caminho inseguro no ZIP.');
      total+=size;if(total>300*1024*1024)throw new Error('ZIP descomprimido demasiado grande.');
      entries.push({name,size,async bytes(){
        if(local+30>bytes.length||v.getUint32(local,true)!==0x04034b50)throw new Error('Entrada ZIP inválida: '+name);
        const start=local+30+v.getUint16(local+26,true)+v.getUint16(local+28,true);
        if(start+compressed>bytes.length)throw new Error('Ficheiro ZIP incompleto: '+name);
        const input=bytes.slice(start,start+compressed);
        let out;if(method===0)out=input;else if(method===8){
          if(!window.DecompressionStream)throw new Error('Este navegador não suporta descompressão ZIP. Use uma versão recente do Chrome ou Edge.');
          out=new Uint8Array(await new Response(new Blob([input]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
        }else throw new Error('Compressão ZIP não suportada: '+method);
        if(out.length!==size||crc32(out)!==crc)throw new Error('Integridade do ficheiro inválida: '+name);
        return out;
      }});
      offset+=46+n+extra+comment;
    }
    return entries;
  }
  function zipStored(entries){
    const encode=new TextEncoder(),locals=[],centrals=[];let offset=0,centralSize=0;
    for(const e of entries){
      const name=encode.encode(e.name),bytes=e.bytes,crc=crc32(bytes),local=new Uint8Array(30+name.length),l=new DataView(local.buffer);
      l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint32(14,crc,true);l.setUint32(18,bytes.length,true);l.setUint32(22,bytes.length,true);l.setUint16(26,name.length,true);local.set(name,30);
      const central=new Uint8Array(46+name.length),c=new DataView(central.buffer);c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint32(16,crc,true);c.setUint32(20,bytes.length,true);c.setUint32(24,bytes.length,true);c.setUint16(28,name.length,true);c.setUint32(42,offset,true);central.set(name,46);
      locals.push(local,bytes);centrals.push(central);offset+=local.length+bytes.length;centralSize+=central.length;
    }
    const end=new Uint8Array(22),d=new DataView(end.buffer);d.setUint32(0,0x06054b50,true);d.setUint16(8,entries.length,true);d.setUint16(10,entries.length,true);d.setUint32(12,centralSize,true);d.setUint32(16,offset,true);
    return new Blob([...locals,...centrals,end],{type:'application/zip'});
  }
  const text=bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  const safeId=id=>typeof id==='string'&&id.length>0&&id.length<=500&&!/[\x00-\x1f/\\]/.test(id)&&!['__proto__','constructor','prototype','.','..'].includes(id);
  function articleAssets(records){
    const map=new Map();
    for(const r of records.filter(x=>x.collection==='artigos'))for(const field of ['desenhosGerais','componentes'])for(const a of r.data[field]||[])if(a.id){if(!safeId(a.id))throw new Error('Identificador de ficheiro inválido.');if(!map.has(a.id))map.set(a.id,{assetId:a.id,artigoId:r.id,campo:field,nome:a.nome||a.peca||'',ficheiro:a.ficheiro||'',tipo:a.tipo||'',tamanhoRegistado:a.tamanho||null});}
    return map;
  }
  async function parseBackup(file){
    const entries=await openZip(file),records=[],files=[];
    for(const e of entries){
      const match=e.name.match(/(?:^|\/)dados\/(artigos|lojas|picagens|envios)\/([^/]+)\.json$/i);
      if(match){const data=JSON.parse(text(await e.bytes()));if(!safeId(match[2])||!data||typeof data!=='object'||Array.isArray(data))throw new Error('Registo inválido: '+e.name);records.push({collection:match[1].toLowerCase(),id:match[2],data});}
      else if(/(?:^|\/)ficheiros\/[^/]+\.[a-z0-9]+$/i.test(e.name))files.push(e);
    }
    if(!records.length)throw new Error('Não encontrei dados/artigos, dados/lojas, dados/picagens ou dados/envios neste ZIP.');
    const seen=new Set();for(const r of records){const k=r.collection+'/'+r.id;if(seen.has(k))throw new Error('Registo duplicado: '+k);seen.add(k);}
    const snapshot=await api('/api/snapshot'),all=new Map();
    for(const col of cols)for(const d of snapshot.collections[col])all.set(col+'/'+d.id,d.data);
    const existing=new Set(all.keys());for(const r of records)all.set(r.collection+'/'+r.id,r.data);
    for(const r of records){
      if(r.collection==='lojas')for(const it of r.data.itens||[])if(!all.has('artigos/'+it.artigoId))throw new Error('Artigo em falta: '+it.artigoId+' na loja '+r.id);
      if(['picagens','envios'].includes(r.collection)){
        const loja=all.get('lojas/'+r.data.lojaId);
        if(!loja||!(loja.itens||[]).some(x=>x.uid===r.data.itemUid&&x.artigoId===r.data.artigoId))throw new Error('Relação de fabrico inválida: '+r.id);
      }
    }
    const refs=articleAssets(records),available=new Set((await api('/api/assets')).map(x=>x.id));
    for(const e of files){e.id=e.name.split('/').pop().replace(/\.[^.]+$/,'');if(!safeId(e.id)||!refs.has(e.id))throw new Error('Ficheiro sem associação aos artigos: '+e.name);}
    const included=new Set([...available,...files.map(e=>e.id)]);
    return {records,files,refs,existing,missing:[...refs.keys()].filter(id=>!included.has(id))};
  }
  function openData(){
    const old=document.getElementById('sites-data');if(old)old.remove();
    const dialog=document.createElement('dialog');dialog.id='sites-data';dialog.className='card';dialog.style.cssText='max-width:660px;width:calc(100% - 32px);max-height:90vh;padding:24px;color:var(--ink);background:var(--surface);border:1px solid var(--line);border-radius:12px;';
    dialog.innerHTML='<div class="bar"><h2>Cópia de dados</h2><span class="grow"></span><button class="btn sm" id="sd-close">Fechar</button></div><p>Importe a exportação da aplicação original. Os identificadores de artigos, lojas, linhas, picagens, envios e ficheiros são preservados.</p><input class="in" type="file" accept=".zip,application/zip" id="sd-file"><p id="sd-status" role="status" aria-live="polite">Selecione o ZIP para verificar o conteúdo antes de importar.</p><label id="sd-option" hidden style="display:block;margin:16px 0"><input type="checkbox" id="sd-replace"> Substituir registos com o mesmo ID. Por defeito, os registos existentes são preservados.</label><div class="bar"><button class="btn pri" id="sd-import" disabled>Importar cópia</button><button class="btn" id="sd-export">Exportar cópia completa</button></div><p class="muted" style="font-size:13px;margin-bottom:0">Um ficheiro ausente no ZIP não pode ser recuperado a partir do seu ID. A importação pode ser repetida para acrescentar os ficheiros restantes.</p>';
    document.body.append(dialog);dialog.showModal();
    const find=s=>dialog.querySelector(s),status=find('#sd-status'),input=find('#sd-file'),go=find('#sd-import'),exportBtn=find('#sd-export');let parsed,busy=false;
    find('#sd-close').onclick=()=>{if(!busy){dialog.close();dialog.remove();}};dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
    input.onchange=async()=>{
      parsed=null;go.disabled=true;if(!input.files.length)return;status.textContent='A verificar o ZIP e as relações entre registos…';
      try{parsed=await parseBackup(input.files[0]);const counts=cols.map(c=>parsed.records.filter(x=>x.collection===c).length+' '+c).join(' · '),collisions=parsed.records.filter(r=>parsed.existing.has(r.collection+'/'+r.id)).length;status.textContent=counts+'. '+parsed.files.length+' ficheiros incluídos; '+parsed.missing.length+' ficheiros referenciados em falta. '+collisions+' registos já existem.';find('#sd-option').hidden=!collisions;go.disabled=false;}
      catch(e){status.textContent=e.message;}
    };
    go.onclick=async()=>{
      if(!parsed||busy)return;busy=true;go.disabled=true;exportBtn.disabled=true;input.disabled=true;find('#sd-replace').disabled=true;
      try{
        // Validate every included file before changing any data.
        for(let i=0;i<parsed.files.length;i++){status.textContent='A verificar ficheiro '+(i+1)+' de '+parsed.files.length+'…';await parsed.files[i].bytes();}
        const records=parsed.records.filter(r=>find('#sd-replace').checked||!parsed.existing.has(r.collection+'/'+r.id));
        for(let i=0;i<records.length;i+=25){status.textContent='A importar registos '+Math.min(i+25,records.length)+' de '+records.length+'…';await api('/api/import/docs',{method:'POST',...jsonRequest(records.slice(i,i+25))});}
        for(let i=0;i<parsed.files.length;i++){const f=parsed.files[i];status.textContent='A importar ficheiro '+(i+1)+' de '+parsed.files.length+'…';await api('/api/assets/'+encodeURIComponent(f.id),{method:'PUT',headers:{'content-type':'application/octet-stream','x-file-name':encodeURIComponent(parsed.refs.get(f.id).ficheiro||f.name.split('/').pop())},body:await f.bytes()});}
        etag=null;await poll(true);status.textContent='Importação concluída: '+records.length+' registos e '+parsed.files.length+' ficheiros. '+parsed.missing.length+' ficheiros continuam em falta na exportação de origem.';parsed=null;
      }catch(e){status.textContent='Importação interrompida: '+e.message+' Os lotes concluídos ficaram guardados. Pode repetir o ZIP para continuar.';go.disabled=false;}
      finally{busy=false;exportBtn.disabled=false;input.disabled=false;find('#sd-replace').disabled=false;}
    };
    exportBtn.onclick=async()=>{
      if(busy)return;busy=true;go.disabled=true;exportBtn.disabled=true;input.disabled=true;
      try{
        status.textContent='A preparar a cópia completa…';const snapshot=await api('/api/snapshot'),entries=[],records=[],enc=new TextEncoder();
        const add=(name,data)=>entries.push({name,bytes:enc.encode(typeof data==='string'?data:JSON.stringify(data,null,2))});
        for(const collection of cols)for(const d of snapshot.collections[collection]){records.push({collection,id:d.id,data:d.data});add('dados/'+collection+'/'+d.id+'.json',d.data);}
        const refs=articleAssets(records),manifest=[];let i=0;
        for(const [id,m]of refs){
          status.textContent='A recolher ficheiro '+(++i)+' de '+refs.size+'…';const response=checkSession(await fetch('/_blob/'+encodeURIComponent(id),{credentials:'same-origin'}));
          if(response.status===404){manifest.push({...m,resultado:'nao_disponivel',erro:'Ficheiro ausente na cópia importada',caminhoNoZip:null});continue;}
          if(!response.ok)throw new Error('Não foi possível exportar o ficheiro '+id+'.');
          const bytes=new Uint8Array(await response.arrayBuffer()),mime=response.headers.get('content-type'),ext=mime?.includes('pdf')?'pdf':mime?.includes('png')?'png':mime?.includes('webp')?'webp':mime?.includes('gif')?'gif':'jpg',path='ficheiros/'+id+'.'+ext;
          entries.push({name:path,bytes});const hash=await crypto.subtle.digest('SHA-256',bytes);manifest.push({...m,tamanhoDescarregado:bytes.length,sha256:[...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join(''),resultado:'ok',erro:null,caminhoNoZip:path});
        }
        add('manifesto.json',manifest);add('ids_em_falta.txt',manifest.filter(x=>x.resultado!=='ok').map(x=>x.assetId).join('\n'));
        add('LEIAME.txt','Exportação da aplicação Gestão de Projectos no Sites.\nData: '+new Date().toISOString()+'\nOs IDs e relações originais foram preservados. Os ficheiros ausentes estão identificados no manifesto.');
        saveFile('gestao-projectos_'+new Date().toISOString().slice(0,10)+'.zip',zipStored(entries));status.textContent='Cópia exportada. '+manifest.filter(x=>x.resultado==='ok').length+' ficheiros incluídos; '+manifest.filter(x=>x.resultado!=='ok').length+' em falta.';
      }catch(e){status.textContent='Exportação interrompida: '+e.message;}
      finally{busy=false;go.disabled=!parsed;exportBtn.disabled=false;input.disabled=false;}
    };
  }
  document.addEventListener('DOMContentLoaded',()=>{
    const sync=document.getElementById('sync');if(!sync)return;
    const button=document.createElement('button');button.type='button';button.className='btn sm';button.textContent='Dados';button.title='Importar e exportar a cópia completa';button.style.cssText='margin-left:auto;background:rgba(255,255,255,.1);color:var(--top-ink);border-color:rgba(255,255,255,.2)';button.onclick=openData;sync.before(button);
    if(csrf){
      const logout=document.createElement('button');
      logout.type='button';
      logout.className='btn sm';
      logout.textContent='Terminar sessão';
      logout.onclick=async()=>{
        logout.disabled=true;
        try{await api('/api/logout',{method:'POST'});window.location.replace('/login');}
        catch(error){window.alert(error.message);}
        finally{logout.disabled=false;}
      };
      sync.before(logout);
    }
  });
})();
