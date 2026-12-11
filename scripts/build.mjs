import {readFile,mkdir,writeFile,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const original=await readFile(resolve(root,'web/original.html'),'utf8');
const runtime=await readFile(resolve(root,'web/runtime.js'),'utf8');
const server=await readFile(resolve(root,'worker/server.js'),'utf8');
if(!original.includes('claude.use("db")')) throw new Error('Original HTML contract missing');
// Keep the original application intact, including styles, labels and workflows.
const html=original.replace('<script>','<script src="/sites-runtime.js"></script>\n<script>');
const manifest=JSON.parse(await readFile(resolve(root,'.openai/hosting.json'),'utf8'));
if(!manifest.project_id||manifest.static)throw new Error('Worker hosting manifest required');
await mkdir(resolve(root,'dist/server'),{recursive:true});
await mkdir(resolve(root,'dist/.openai'),{recursive:true});
await writeFile(resolve(root,'dist/server/index.js'),`const APP_HTML=${JSON.stringify(html)};\nconst CLIENT_JS=${JSON.stringify(runtime)};\n${server}`);
await writeFile(resolve(root,'dist/.openai/hosting.json'),JSON.stringify(manifest,null,2)+'\n');
// Sites packaging copies tracked migrations to dist/.openai/drizzle.
// Do not publish a duplicate copy under dist/drizzle.
await rm(resolve(root,'dist/drizzle'),{recursive:true,force:true});
console.log(JSON.stringify({built:'dist/server/index.js',original_sha256:createHash('sha256').update(original).digest('hex'),original_bytes:Buffer.byteLength(original),embedded_runtime:true}));
