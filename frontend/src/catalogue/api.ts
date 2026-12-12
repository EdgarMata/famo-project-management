const api = '/api/v1';

export interface Identity {
  can_write_articles: boolean;
  user: { username: string; display_name: string };
}

export interface Drawing {
  id: string;
  component_id: string | null;
  kind: 'thumbnail' | 'general' | 'component';
  name: string;
  media_type: 'image/png' | 'application/pdf';
}

export interface ArticleCard {
  id: string;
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

export class ApiError extends Error {
  status: number;

  constructor(status: number) {
    super('Falha no pedido');
    this.status = status;
  }
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(api + path, { ...init, credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) throw new ApiError(response.status);
  return response;
}

async function readJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await request(path, { signal });
  return response.json();
}

async function mutate(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: object): Promise<Response> {
  const { csrf_token } = await readJson<{ csrf_token: string }>('/auth/csrf');
  return request(path, {
    method,
    headers: { 'X-CSRF-Token': csrf_token, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
}

export const whoAmI = (signal?: AbortSignal) => readJson<Identity>('/auth/me', signal);
export async function login(username: string, password: string): Promise<Identity> {
  return (await mutate('/auth/login', 'POST', { username, password })).json();
}
export const logout = () => mutate('/auth/logout', 'POST');
export const listArticles = (signal: AbortSignal) => readJson<ArticleCard[]>('/articles', signal);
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

export function drawingUrl(articleId: string, drawing: Drawing) {
  return [api, 'articles', encodeURIComponent(articleId), 'documents', encodeURIComponent(drawing.id)].join('/');
}
