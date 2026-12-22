import { backupFileUrl, collections, jsonRequest, type Collection, type CustomerSettings, type ExchangeRecord, type LegacyArticleSnapshot, type Platform, type ProjectTypeSettings, type Snapshot } from './platform';
import type { ArticleRevision } from '../catalogue/api';
import { decodeText, readZip, safeId, zipStored, type ZipEntry } from './zip';

interface BackupRecord extends ExchangeRecord { collection: Collection }
interface AssetRef {
  assetId: string; artigoId: string; campo: string; nome: unknown; ficheiro: string;
  tipo: unknown; tamanhoRegistado: unknown;
}

export interface Backup {
  records: BackupRecord[];
  projectTypeSettings?: Pick<ProjectTypeSettings, "types">;
  customerSettings?: Pick<CustomerSettings, "customers">;
  revisions?: ArticleRevision[];
  legacySnapshots?: LegacyArticleSnapshot[];
  files: { id: string; entry: ZipEntry }[];
  refs: Map<string, AssetRef>;
  existing: Set<string>;
  missing: string[];
}

function array(value: unknown): Record<string, unknown>[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || !value.every(item => item && typeof item === 'object' && !Array.isArray(item))) {
    throw new Error('Um registo tem uma lista inválida.');
  }
  return value;
}

function articleAssets(records: BackupRecord[], revisions: ArticleRevision[] = [], legacy: LegacyArticleSnapshot[] = []) {
  const refs = new Map<string, AssetRef>();
  const history = [...revisions, ...legacy].flatMap((row): BackupRecord[] => row.snapshot
    ? [{ collection: 'artigos', id: row.article_id, data: row.snapshot.workspace }] : []);
  for (const record of [...records, ...history]) {
    if (record.collection !== 'artigos') continue;
    for (const field of ['desenhosGerais', 'componentes']) {
      for (const asset of array(record.data[field])) {
        if (!safeId(asset.id)) throw new Error('Identificador de ficheiro inválido.');
        if (refs.has(asset.id)) continue;
        refs.set(asset.id, {
          assetId: asset.id, artigoId: record.id, campo: field,
          nome: asset.nome ?? asset.peca ?? '',
          ficheiro: typeof asset.ficheiro === 'string' ? asset.ficheiro : '',
          tipo: asset.tipo, tamanhoRegistado: asset.tamanho ?? null,
        });
      }
    }
  }
  return refs;
}

export async function previewBackup(platform: Platform, file: File): Promise<Backup> {
  const entries = await readZip(file);
  const records: BackupRecord[] = [];
  const included: ZipEntry[] = [];
  const unique = new Set<string>();
  let projectTypeSettings: Backup["projectTypeSettings"];
  let customerSettings: Backup["customerSettings"];
  let revisions: Backup["revisions"];
  let legacySnapshots: Backup["legacySnapshots"];
  for (const entry of entries) {
    if (/(?:^|\/)dados\/capturas-historicas\.json$/i.test(entry.name)) {
      if (legacySnapshots) throw new Error('A cópia tem capturas históricas repetidas.');
      const saved = JSON.parse(decodeText(await entry.bytes()));
      if (!Array.isArray(saved) || !saved.every(row => row && safeId(row.id)
          && safeId(row.article_id) && row.snapshot?.workspace)) {
        throw new Error('Capturas históricas inválidas.');
      }
      legacySnapshots = saved;
      continue;
    }
    if (/(?:^|\/)dados\/revisoes\.json$/i.test(entry.name)) {
      if (revisions) throw new Error('A cópia tem históricos de revisões repetidos.');
      const saved = JSON.parse(decodeText(await entry.bytes()));
      if (!Array.isArray(saved) || !saved.every(row => row && typeof row === 'object'
          && typeof row.id === 'string' && typeof row.article_id === 'string')) {
        throw new Error('Histórico de revisões inválido.');
      }
      revisions = saved;
      continue;
    }
    if (/(?:^|\/)definicoes\/tipos-de-projeto\.json$/i.test(entry.name)) {
      if (projectTypeSettings) throw new Error("A cópia tem configurações de tipos repetidas.");
      const config = JSON.parse(decodeText(await entry.bytes()));
      if (!config || !Array.isArray(config.types)) throw new Error("Configuração de tipos inválida.");
      projectTypeSettings = { types: config.types };
      continue;
    }
    if (/(?:^|\/)definicoes\/clientes\.json$/i.test(entry.name)) {
      if (customerSettings) throw new Error("A cópia tem configurações de clientes repetidas.");
      const config = JSON.parse(decodeText(await entry.bytes()));
      if (!config || !Array.isArray(config.customers)) throw new Error("Configuração de clientes inválida.");
      customerSettings = { customers: config.customers };
      continue;
    }
    const match = /(?:^|\/)dados\/(artigos|lojas|picagens|envios)\/([^/]+)\.json$/i.exec(entry.name);
    if (match) {
      const data = JSON.parse(decodeText(await entry.bytes()));
      const collection = match[1].toLowerCase() as Collection;
      const id = match[2];
      if (!safeId(id) || !data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Registo inválido: ' + entry.name);
      }
      const key = collection + '/' + id;
      if (unique.has(key)) throw new Error('Registo duplicado: ' + key);
      unique.add(key);
      if (collection === 'lojas' && array(data.itens).some(row => !safeId(row.uid) || !safeId(row.artigoId))) {
        throw new Error('Linha de projeto inválida: ' + id);
      }
      if ((collection === 'picagens' || collection === 'envios') && ![data.lojaId, data.artigoId, data.itemUid].every(safeId)) {
        throw new Error('Relação de fabrico inválida: ' + id);
      }
      records.push({ collection, id, data });
    } else if (/(?:^|\/)ficheiros\/[^/]+\.[a-z0-9]+$/i.test(entry.name)) included.push(entry);
  }
  if (!records.length) throw new Error('Não encontrei dados/artigos, dados/lojas, dados/picagens ou dados/envios neste ZIP.');

  const [snapshot, available] = await Promise.all([
    platform.api<Snapshot>('/backup/snapshot'), platform.assets.available(),
  ]);
  const existing = new Set(collections.flatMap(collection =>
    snapshot.collections[collection].map(record => collection + '/' + record.id)));
  const refs = articleAssets(records, revisions, legacySnapshots);
  const files = included.map(entry => {
    const id = (entry.name.split('/').pop() ?? '').replace(/\.[^.]+$/, '');
    if (!safeId(id) || !refs.has(id)) throw new Error('Ficheiro sem associação aos artigos: ' + entry.name);
    return { id, entry };
  });
  const archived = new Set(files.map(item => item.id));
  if (archived.size !== files.length) throw new Error('A cópia contém identificadores de ficheiro repetidos.');
  const missing = [...refs.keys()].filter(id => !available.has(id) && !archived.has(id));
  return { records, projectTypeSettings, customerSettings, revisions, legacySnapshots, files, refs, existing, missing };
}

export async function restoreBackup(platform: Platform, backup: Backup, replace: boolean, status: (text: string) => void) {
  for (const [index, file] of backup.files.entries()) {
    status('A verificar ficheiro ' + (index + 1) + ' de ' + backup.files.length + '…');
    await file.entry.bytes();
  }
  const available = await platform.assets.available();
  let uploaded = 0;
  for (const [index, file] of backup.files.entries()) {
    if (available.has(file.id) && !replace) continue;
    status('A importar ficheiro ' + (index + 1) + ' de ' + backup.files.length + '…');
    const filename = backup.refs.get(file.id)?.ficheiro || file.entry.name.split('/').pop() || 'Desenho';
    await platform.assets.upload(new File([await file.entry.bytes()], filename), { id: file.id, backup: true });
    uploaded++;
  }
  const result = await platform.api<{ written: number; skipped: number }>('/import/docs', {
    method: 'POST', ...jsonRequest({
      records: backup.records,
      project_type_settings: backup.projectTypeSettings,
      customer_settings: backup.customerSettings,
      revisions: backup.revisions,
      legacy_snapshots: backup.legacySnapshots,
      replace,
    }),
  });
  await platform.poll(true);
  return { ...result, uploaded };
}

export async function exportBackup(platform: Platform, status: (text: string) => void) {
  status('A preparar a cópia completa…');
  const snapshot = await platform.api<Snapshot>('/backup/snapshot');
  const records = collections.flatMap(collection => snapshot.collections[collection].map(row => ({ ...row, collection })));
  const entries: { name: string; bytes: Uint8Array<ArrayBuffer> }[] = [];
  const encoder = new TextEncoder();
  const add = (name: string, value: unknown) =>
    entries.push({ name, bytes: encoder.encode(typeof value === 'string' ? value : JSON.stringify(value, null, 2)) });
  if (snapshot.project_type_settings) add("definicoes/tipos-de-projeto.json", { types: snapshot.project_type_settings.types });
  if (snapshot.customer_settings) add("definicoes/clientes.json", { customers: snapshot.customer_settings.customers });
  if (snapshot.revisions) add('dados/revisoes.json', snapshot.revisions);
  if (snapshot.legacy_snapshots?.length) add('dados/capturas-historicas.json', snapshot.legacy_snapshots);
  for (const record of records) add('dados/' + record.collection + '/' + record.id + '.json', record.data);

  const refs = articleAssets(records, snapshot.revisions, snapshot.legacy_snapshots);
  const manifest: (AssetRef & { resultado: string; erro: string | null; caminhoNoZip: string | null; sha256?: string; tamanhoDescarregado?: number })[] = [];
  const extensions: Record<string, string> = {
    'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
  };
  let index = 0;
  for (const [id, info] of refs) {
    status('A recolher ficheiro ' + (++index) + ' de ' + refs.size + '…');
    const response = platform.checkSession(await fetch(backupFileUrl(id), { credentials: 'same-origin' }));
    if (response.status === 404) {
      manifest.push({ ...info, resultado: 'nao_disponivel', erro: 'Ficheiro ausente na cópia importada', caminhoNoZip: null });
      continue;
    }
    if (!response.ok) throw new Error('Não foi possível exportar o ficheiro ' + id + '.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    const filename = 'ficheiros/' + id + '.' + (extensions[response.headers.get('content-type') || ''] || 'jpg');
    entries.push({ name: filename, bytes });
    const sha = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    manifest.push({
      ...info, tamanhoDescarregado: bytes.length, sha256: Array.from(sha, value => value.toString(16).padStart(2, '0')).join(''),
      resultado: 'ok', erro: null, caminhoNoZip: filename,
    });
  }
  const missing = manifest.filter(item => item.resultado !== 'ok');
  add('manifesto.json', manifest);
  add('ids_em_falta.txt', missing.map(item => item.assetId).join('\n'));
  add('LEIAME.txt', 'Exportação da aplicação Gestão de Projectos da FAMO.\nOs IDs e relações originais foram preservados.\nA reposição de revisões requer as contas dos respetivos autores.');
  platform.saveFile('gestao-projectos_' + new Date().toISOString().slice(0, 10) + '.zip', zipStored(entries));
  return { included: manifest.length - missing.length, missing: missing.length };
}
