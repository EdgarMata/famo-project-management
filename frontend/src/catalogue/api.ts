const api = '/api/v1';

export interface Identity {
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

export interface Article {
  id: string;
  reference: string;
  name: string;
  category: string;
  description: string;
  dimensions: string;
  furniture_quantity: number;
  list_date: string;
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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(api + path, { ...init, credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) throw new ApiError(response.status);
  return response.json();
}

async function sessionChange<T>(action: 'login' | 'logout', body?: object): Promise<T> {
  const { csrf_token } = await request<{ csrf_token: string }>('/auth/csrf');
  return request<T>('/auth/' + action, {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrf_token, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
}

export const whoAmI = (signal?: AbortSignal) => request<Identity>('/auth/me', { signal });
export const login = (username: string, password: string) => sessionChange<Identity>('login', { username, password });
export const logout = () => sessionChange('logout');
export const listArticles = (signal: AbortSignal) => request<ArticleCard[]>('/articles', { signal });
export const readArticle = (id: string, signal: AbortSignal) =>
  request<Article>('/articles/' + encodeURIComponent(id), { signal });

export function drawingUrl(articleId: string, drawing: Drawing) {
  return [api, 'articles', encodeURIComponent(articleId), 'documents', encodeURIComponent(drawing.id)].join('/');
}
