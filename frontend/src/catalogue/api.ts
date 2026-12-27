import type { Bom } from '../lacoste/bom';
import type { RoutingSettings } from '../lacoste/routingRules';
import type { CustomerSettings, ProjectTypeSettings } from '../lacoste/platform';

const api = '/api/v1';

export interface Identity {
  can_write_articles: boolean;
  is_superadmin: boolean;
  must_change_password?: boolean;
  access_pending?: boolean;
  profile_actions?: string[];
  profile_names?: string[];
  scoped_actions?: string[];
  user: { id: string; username: string; display_name: string };
}

export type AdminUser = Identity['user'] & {
  active: boolean;
  is_superadmin: boolean;
  assignments: Assignment[];
  is_current: boolean;
  deletion_blocked_reason: string | null;
  email?: string | null;
};

export interface AdminUserUpdate {
  display_name: string;
  email: string;
  assignments: Assignment[];
}

export interface PasswordResetResult {
  user: AdminUser;
  temporary_password: string;
}

export type Role =
  | 'superadmin'
  | 'admin'
  | 'manager'
  | 'technical'
  | 'production'
  | 'operator'
  | 'logistics'
  | 'installation'
  | 'viewer';
export interface Assignment { role: Role; project: string; pole: string; sector: string }
export interface Matrix {
  roles: Record<Role, string>;
  history: { id: string; role: Role; action: string; allowed: boolean; changed_by: string; changed_at: string }[];
  actions: { key: string; area: string; label: string; state: 'fixed' | 'available' | 'pending'; allowed: Record<Role, boolean>; editable_roles: Role[] }[];
}
export interface ProjectOptions {
  projects: { id: string; name: string; pole: string }[];
  sectors: Record<string, string>;
  poles?: Record<string, string>;
}
type MatrixChange = { role: Role; action: string; allowed: boolean; previous: boolean };

export interface Invitation {
  id: string;
  email: string;
  status: 'pending' | 'expired' | 'revoked' | 'accepted';
  delivery: 'pending' | 'sent' | 'failed';
  expires_at: string;
}

export interface Drawing {
  id: string;
  component_id: string | null;
  kind: 'thumbnail' | 'general' | 'component';
  name: string;
  media_type: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | 'application/pdf';
}

export interface ArticleCard {
  id: string;
  workspace_id?: string;
  project_id?: string | null;
  reference: string;
  name: string;
  category: string;
  description: string;
  thumbnail: Drawing | null;
  component_count: number;
  search_terms: string[];
}

export interface Component {
  id: string;
  code: string;
  notes: string;
  quantity: number;
  material: { name: string; cut_group: string; kind: string };
  final_length: number;
  final_width: number;
  final_thickness: number;
  cut_length: number;
  cut_width: number;
  cut_thickness: number;
  cnc_program: string;
  cnc_module: string;
  cnc: boolean;
  edge_c1: string;
  edge_c2: string;
  edge_l1: string;
  edge_l2: string;
  grain: string;
  steps: string[];
}

export interface ArticleFields {
  reference: string;
  project_id?: string | null;
  name: string;
  category: string;
  description: string;
  dimensions: string;
}

export interface Article extends ArticleFields {
  id: string;
  furniture_quantity: number;
  list_date: string | null;
  revision: string;
  updated_on: string;
  assembly_steps: string[];
  components: Component[];
  documents: Drawing[];
}

export interface ArticleRevision {
  id: string;
  article_id: string;
  revision_code: string;
  status: 'draft' | 'approved' | 'obsolete';
  supersedes_id: string | null;
  created_by: string | null;
  created_at: string;
  approved_by: string | null;
  approved_at: string | null;
  snapshot: { article: Article; workspace: Record<string, unknown> } | null;
}

export class ApiError extends Error {
  status: number;

  constructor(status: number, message?: string) {
    super(message ?? 'Falha no pedido');
    this.status = status;
  }
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(api + path, { ...init, credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) {
    const body = await response.json().catch(() => undefined);
    const message = body?.error?.message;
    throw new ApiError(response.status, typeof message === 'string' ? message : undefined);
  }
  return response;
}

async function readJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await request(path, { signal });
  return response.json();
}

async function csrfHeaders() {
  const { csrf_token } = await readJson<{ csrf_token: string }>('/auth/csrf');
  return { 'X-CSRF-Token': csrf_token };
}

async function mutate(path: string, method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', body?: object): Promise<Response> {
  return request(path, {
    method,
    headers: { ...await csrfHeaders(), 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
}

export const whoAmI = (signal?: AbortSignal) => readJson<Identity>('/auth/me', signal);
export async function login(username: string, password: string): Promise<Identity> {
  return (await mutate('/auth/login', 'POST', { username, password })).json();
}
export const logout = () => mutate('/auth/logout', 'POST');
export async function changePassword(password: string, passwordConfirmation: string): Promise<Identity> {
  return (await mutate('/auth/change-password', 'POST', { password, password_confirmation: passwordConfirmation })).json();
}
export const listAdminUsers = (signal: AbortSignal) => readJson<AdminUser[]>('/admin/users', signal);
export async function createAdminUser(email: string, password: string): Promise<AdminUser> {
  return (await mutate('/admin/users', 'POST', { email, password })).json();
}
export const loadMatrix = (signal: AbortSignal) => readJson<Matrix>('/admin/permissions', signal);
export const loadProjectOptions = (signal: AbortSignal) => readJson<ProjectOptions>('/admin/projects', signal);
export async function saveMatrix(changes: MatrixChange[]): Promise<Matrix> {
  return (await mutate('/admin/permissions', 'PUT', { changes })).json();
}
export async function saveProjectPole(project: string, pole: string): Promise<ProjectOptions> {
  return (await mutate('/admin/projects/' + encodeURIComponent(project) + '/pole', 'PUT', { pole })).json();
}
export async function saveUserAccess(
  id: string, access: { assignments: Assignment[] },
): Promise<AdminUser> {
  return (await mutate('/admin/users/' + encodeURIComponent(id) + '/access', 'PUT', access)).json();
}
export async function updateAdminUser(id: string, update: AdminUserUpdate): Promise<AdminUser> {
  return (await mutate('/admin/users/' + encodeURIComponent(id), 'PUT', update)).json();
}
export async function resetAdminUserPassword(id: string): Promise<PasswordResetResult> {
  return (await mutate('/admin/users/' + encodeURIComponent(id) + '/password-reset', 'POST')).json();
}
export async function setUserActive(id: string, active: boolean): Promise<AdminUser> {
  return (await mutate(`/admin/users/${encodeURIComponent(id)}/status`, 'PATCH', { active })).json();
}
export const deleteUser = (id: string) => mutate('/admin/users/' + encodeURIComponent(id), 'DELETE');
export const deleteInvitation = (id: string) => mutate('/admin/invitations/' + encodeURIComponent(id), 'DELETE');
export const listInvitations = (signal: AbortSignal) => readJson<Invitation[]>('/admin/invitations', signal);
export async function inviteUser(email: string): Promise<Invitation> {
  return (await mutate('/admin/invitations', 'POST', { email })).json();
}
export async function changeInvitation(id: string, action: 'resend' | 'revoke'): Promise<Invitation> {
  return (await mutate(`/admin/invitations/${encodeURIComponent(id)}/${action}`, 'POST')).json();
}
export async function acceptInvitation(payload: {
  token: string; username: string; display_name: string; password: string; password_confirmation: string;
}): Promise<{ username: string }> {
  return (await mutate('/auth/invitations/accept', 'POST', payload)).json();
}
export const listArticles = (signal: AbortSignal) => readJson<ArticleCard[]>('/articles', signal);
export const listArticleRevisions = (id: string, signal: AbortSignal) =>
  readJson<ArticleRevision[]>('/articles/' + encodeURIComponent(id) + '/revisions', signal);
export async function createArticleRevision(id: string, revisionCode: string): Promise<ArticleRevision> {
  return (await mutate('/articles/' + encodeURIComponent(id) + '/revisions', 'POST', { revision_code: revisionCode })).json();
}
const bomUrl = (id: string, revisionId: string) => '/articles/' + encodeURIComponent(id)
  + '/revisions/' + encodeURIComponent(revisionId) + '/bom';
export const loadBom = (id: string, revisionId: string, signal?: AbortSignal) =>
  readJson<Bom>(bomUrl(id, revisionId), signal);
export async function saveBom(id: string, revisionId: string, { version, lines }: Bom): Promise<Bom> {
  return (await mutate(bomUrl(id, revisionId), 'PUT', { version, lines })).json();
}
export async function approveArticleRevision(id: string, revisionId: string, version: number): Promise<ArticleRevision> {
  return (await mutate('/articles/' + encodeURIComponent(id) + '/revisions/' + encodeURIComponent(revisionId) + '/approve?bom_version=' + version, 'POST')).json();
}
export const revisionDocumentUrl = (articleId: string, revisionId: string, documentId: string) =>
  api + '/articles/' + encodeURIComponent(articleId) + '/revisions/' + encodeURIComponent(revisionId)
    + '/documents/' + encodeURIComponent(documentId);
export const readArticle = (id: string, signal: AbortSignal) =>
  readJson<Article>('/articles/' + encodeURIComponent(id), signal);

export const listCategories = (signal: AbortSignal) => readJson<string[]>('/articles/categories', signal);
export async function createArticle(fields: ArticleFields): Promise<Article> {
  return (await mutate('/articles', 'POST', fields)).json();
}

export async function updateArticle(id: string, fields: ArticleFields): Promise<Article> {
  return (await mutate('/articles/' + encodeURIComponent(id), 'PUT', fields)).json();
}

export async function copyArticle(id: string, fields: ArticleFields): Promise<Article> {
  return (await mutate('/articles/' + encodeURIComponent(id) + '/duplicate', 'POST', fields)).json();
}

export const removeArticle = (id: string) => mutate('/articles/' + encodeURIComponent(id), 'DELETE');

export type DrawingGroup = 'general' | 'component';

function drawingsPath(articleId: string) {
  return '/articles/' + encodeURIComponent(articleId) + '/documents';
}

export function drawingUrl(articleId: string, drawing: Drawing) {
  return api + drawingsPath(articleId) + '/' + encodeURIComponent(drawing.id);
}

export async function uploadDrawing(articleId: string, group: DrawingGroup, file: File): Promise<Article> {
  const response = await request(drawingsPath(articleId) + '?kind=' + group, {
    method: 'POST',
    headers: {
      ...await csrfHeaders(),
      'Content-Type': file.type || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
    },
    body: file,
  });
  return response.json();
}

export async function renameDrawing(articleId: string, id: string, name: string): Promise<Article> {
  return (await mutate(drawingsPath(articleId) + '/' + encodeURIComponent(id), 'PATCH', { name })).json();
}

export async function moveDrawingForward(articleId: string, id: string): Promise<Article> {
  return (await mutate(drawingsPath(articleId) + '/' + encodeURIComponent(id) + '/move-forward', 'POST')).json();
}

export async function removeDrawing(articleId: string, id: string): Promise<Article> {
  return (await mutate(drawingsPath(articleId) + '/' + encodeURIComponent(id), 'DELETE')).json();
}
export interface PilotOperation {
  sector: string;
  sector_label: string;
  pole: string | null;
  pole_label: string | null;
  eligible_poles: { id: string; name: string }[];
  components: { id: string; name: string }[];
  completed: string[];
  version: string;
  can_export: boolean;
  can_record: boolean;
  can_record_all: boolean;
  can_correct: boolean;
  can_annul_all: boolean;
  can_flag: boolean;
  flagged: boolean;
  flag_reason: string | null;
}

export interface PilotItem {
  id: string;
  article_id: string;
  revision_id: string | null;
  reference: string;
  name: string;
  description: string;
  category: string;
  dimensions: string;
  editable: boolean;
  drawings: { id: string; name: string }[];
  operations: PilotOperation[];
}

export interface PilotWork {
  awaiting_scope: boolean;
  projects: { id: string; name: string; pole: string | null; items: PilotItem[]; can_export: boolean; project_type?: { id: string; name: string; active: boolean } | null }[];
}

const pilotProject = (project: string) => '/pilot/projects/' + encodeURIComponent(project);
export const getPilotWork = (signal: AbortSignal) => readJson<PilotWork>('/pilot/work', signal);
export const cutListUrl = (project: string, pole?: string) =>
  api + pilotProject(project) + '/cut-list' + (pole ? '?pole=' + encodeURIComponent(pole) : '');
const pilotMarks = (project: string, item: string) => pilotProject(project) + '/items/' + encodeURIComponent(item) + '/marks';
export const getPilotMarks = (project: string, item: string, signal?: AbortSignal) =>
  readJson<PilotOperation[]>(pilotMarks(project, item), signal);
export type PilotMarkAction = 'record' | 'record_all' | 'flag' | 'correct' | 'annul' | 'annul_all';
export const savePilotMark = (project: string, item: string, sector: string, payload: {
  action: PilotMarkAction; components?: string[]; reason?: string; version: string;
}) => mutate(pilotMarks(project, item) + '/' + encodeURIComponent(sector), 'POST', payload);

export const loadRoutingSettings = (signal?: AbortSignal) => readJson<RoutingSettings>('/routing/settings', signal);
export const loadProjectTypes = (signal?: AbortSignal) => readJson<ProjectTypeSettings>('/lacoste/project-types', signal);
export async function saveProjectTypes(settings: ProjectTypeSettings): Promise<ProjectTypeSettings> {
  return (await mutate('/lacoste/project-types', 'PUT', settings)).json();
}
export const loadCustomers = (signal?: AbortSignal) => readJson<CustomerSettings>('/lacoste/customers', signal);
export async function saveCustomers(settings: CustomerSettings): Promise<CustomerSettings> {
  return (await mutate('/lacoste/customers', 'PUT', settings)).json();
}
export const loadWorkspaceSnapshot = (signal?: AbortSignal) =>
  readJson<{ collections?: { lojas?: { id: string; data: Record<string, unknown> }[] } }>('/lacoste/snapshot', signal);
export async function saveWorkspaceProject(id: string, data: Record<string, unknown>): Promise<void> {
  await mutate('/lacoste/docs/lojas/' + encodeURIComponent(id), 'PUT', data);
}
export async function saveRoutingSettings(settings: RoutingSettings): Promise<RoutingSettings> {
  return (await mutate('/routing/settings', 'PUT', settings)).json();
}
export const assignOperationPole = (project: string, item: string, sector: string, pole: string) =>
  mutate(pilotProject(project) + '/items/' + encodeURIComponent(item) + '/operations/' + encodeURIComponent(sector) + '/pole',
    'PUT', { pole });
