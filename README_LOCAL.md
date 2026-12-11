# Desenvolvimento local Windows

A aplicação original continua em web/. O novo backend em backend/main.py serve a interface e implementa o contrato de API existente usando SQLite e ficheiros locais.

1. Na raiz do projeto: `\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000` (em PowerShell usar .\ no início).
2. Abrir http://127.0.0.1:8000.
3. Para parar, Ctrl+C.
4. Para testes, instalar httpx no ambiente virtual e executar `python -m unittest discover -s tests -p test_local_backend.py -v`.
5. Para importar dados, utilizar a opção Dados na aplicação. A pasta data/ é criada automaticamente e não deve ser enviada ao Git.

A identidade local é fixa e não existe autenticação multiutilizador. NÃO expor à rede nem instalar no VPS nesta fase. A utilização local está limitada a localhost. A futura versão de produção requer autenticação e PostgreSQL.
