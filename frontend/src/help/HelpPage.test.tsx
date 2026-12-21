import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';

import { HelpPage } from './HelpPage';
import { Markdown } from './markdown';

it.each([
  ['#loja-123', 'Projetos'],
  ['#artigo-123', 'Biblioteca de artigos'],
  ['#biblioteca/bom-e-revisoes', 'Páginas em preparação'],
  ['#fabrico', 'Fabrico e picagens'],
  ['#producao/lotes', 'Páginas em preparação'],
  ['#administracao/utilizadores', 'Administração de utilizadores'],
  ['#definicoes/clientes', 'Definições'],
])('associa a página %s ao tópico %s', (page, expected) => {
  render(<HelpPage origin={page} />);
  expect(screen.getByRole('heading', { name: expected })).toBeVisible();
});

it('abre o tópico contextual, pesquisa sem acentos e permite consultar outro tópico', async () => {
  const user = userEvent.setup();
  render(<HelpPage origin="#administracao/utilizadores" />);
  const dialog = within(screen.getByRole('region', { name: 'Manual de ajuda' }));
  expect(dialog.getByRole('heading', { name: 'Administração de utilizadores' })).toBeVisible();
  expect(dialog.getByRole('link', { name: 'Voltar à página anterior' })).toHaveAttribute('href', '#administracao/utilizadores');

  await user.click(dialog.getByRole('button', { name: 'Tópicos e pesquisa' }));
  expect(dialog.getByRole('button', { name: 'Fechar tópicos' })).toHaveAttribute('aria-expanded', 'true');
  const search = dialog.getByRole('searchbox', { name: 'Pesquisar na ajuda' });
  await user.type(search, 'administracao');
  expect(dialog.getByRole('button', { name: 'Administração' })).toBeVisible();
  await user.clear(search);
  await user.type(search, 'picagens');
  expect(dialog.getByRole('button', { name: 'Fabrico e picagens' })).toBeVisible();
  expect(dialog.queryByRole('button', { name: 'Administração' })).not.toBeInTheDocument();
  await user.click(dialog.getByRole('button', { name: 'Fabrico e picagens' }));
  expect(dialog.getByRole('heading', { name: 'Fabrico e picagens' })).toBeVisible();
  expect(dialog.getByRole('article', { name: 'Conteúdo da ajuda' })).toHaveFocus();

  fireEvent.change(search, { target: { value: 'xyz-inexistente' } });
  expect(dialog.getByRole('status')).toHaveTextContent('Nenhum tópico encontrado');
});

it('apresenta Markdown básico sem executar HTML nem ligações inseguras', () => {
  const { container } = render(<Markdown source={'# Título\n\n**Importante** e `código`.\n\n- Primeiro\n- Segundo\n\n[Seguro](https://example.test) [Inseguro](javascript:alert)\n\n<script>texto</script>'} />);
  expect(screen.getByRole('heading', { name: 'Título' })).toBeVisible();
  expect(screen.getByText('Importante').tagName).toBe('STRONG');
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByRole('link', { name: 'Seguro' })).toHaveAttribute('href', 'https://example.test');
  expect(screen.queryByRole('link', { name: 'Inseguro' })).not.toBeInTheDocument();
  expect(container.querySelector('script')).toBeNull();
});
