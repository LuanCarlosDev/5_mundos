# 5 Mundos — Backend de Worldbuilding para RPG

Backend colaborativo em tempo real construído com **NestJS 11 + Fastify + TypeScript + Prisma + PostgreSQL (Supabase) + Redis + BullMQ + Socket.IO + Yjs (CRDT) + S3/MinIO + Sharp**.

## Arquitetura do Universo
Cada **Projeto** contém exatamente **6 Mundos** criados automaticamente:
- **1 Mundo `UNIVERSE`** (`orderIndex = 0`): cosmogonia, deuses, eras e eventos cósmicos globais.
- **5 Mundos `PLANET`** (`orderIndex = 1..5`): planetas independentes com calendário customizado, timeline, mapas hierárquicos, marcadores polimórficos, documentos, personagens e entidades próprias.
- Isolamento estrito entre mundos em todas as rotas (`WorldAccessGuard`), com vínculos explícitos permitidos entre Planetas e o mundo `UNIVERSE`.

## Módulos Implementados
- `health`: `GET /api/v1/health` (status de DB, Redis e Storage).
- `auth` & `users`: Argon2id, JWT access + refresh rotativo com detecção de reuso por família, brute-force lockout, rate limiting, verificação de e-mail, reset/troca de senha, perfil e cor de cursor.
- `projects` & `worlds`: papéis (`OWNER > ADMIN > EDITOR > VIEWER > PLAYER`), convites (e-mail/link com expiração e `maxUses`), geração automática dos 6 mundos, calendário customizado validado via Zod e visão geral (`/overview`).
- `access-control`: visibilidade por item (`PRIVATE` estritamente autor, `TEAM` equipe/VIEWER+, `REVEALED` jogadores) aplicada em todas as rotas HTTP e eventos WebSocket.
- `timeline`: eras e eventos com anos negativos, trilhas paralelas, validação no calendário do mundo, filtros por intervalo com paginação por cursor e vínculos `COSMIC_LINK` com o mundo Universo.
- `files` & `maps`: upload validado por magic bytes, S3/MinIO (com fallback local em dev), mapas hierárquicos (`parentMarkerId`), camadas e geração assíncrona de thumbnails e tiles WebP (`sharp` + BullMQ).
- `markers`: pins, polígonos e linhas (coordenadas normalizadas `0..100%`), múltiplos vínculos polimórficos (`DOCUMENT`, `ENTITY`, `TIMELINE_EVENT`, `MAP`, `FREE_TEXT`) e consulta inversa (`/markers/appearances`).
- `documents`: pastas hierárquicas, conteúdo TipTap/ProseMirror JSON, histórico de versões com restauração, anexos, `[[wiki-links]]`/backlinks e edição colaborativa em tempo real via **Yjs** (`ws://.../yjs/:documentId?token=...`).
- `entities`: personagens (`/characters`) e entidades genéricas (`/entities` — Casas, Facções, Raças, Criaturas, Locais, Itens, Religiões/Deuses, Custom) com atributos em JSONB, templates de campos (`/entity-schemas`) e árvore genealógica/grafo (`/graph?familyOnly=true&depth=3`).
- `search`: busca Full-Text nativa PostgreSQL (`tsvector` + `pg_trgm`) respeitando visibilidade.
- `comments`: threads e `@menções` com notificação em tempo real.
- `activity`: log de atividades, **relatório legível de auditoria** (`/activity/report?format=json|text`), lixeira com restauração (`/trash`, `/trash/restore`), favoritos e recentes.
- `import-export`: exportação em JSON `1.0` e Markdown com frontmatter YAML (`/export`), e importação transacional (`/import`).
- `realtime`: Socket.IO (`/realtime`) para presença online e broadcast por visibilidade + Yjs (`/yjs/:documentId`) para edição colaborativa de documentos.

## Como Executar Localmente
1. Copie `.env.example` para `.env` e preencha `DATABASE_URL` e `DIRECT_URL` com a senha do projeto Supabase `5-mundos` (`dqtqwqalclkwcshfscrf`).
   - Para rodar sem Docker localmente, defina `REDIS_ENABLED=false` e `STORAGE_ENABLED=false`.
2. Instale dependências e gere o Prisma Client:
   ```powershell
   npm.cmd install
   npx.cmd prisma generate
   ```
3. (Opcional) Popule dados iniciais de demonstração (`mestre@5mundos.local` / `Mestre@123456`):
   ```powershell
   npm.cmd run prisma:seed
   ```
4. Suba o servidor em modo desenvolvimento:
   ```powershell
   npm.cmd run start:dev
   ```

## Documentação OpenAPI / Swagger
- UI interativa: `http://localhost:3000/api/v1/docs`
- JSON OpenAPI 3.0: `http://localhost:3000/api/v1/docs-json`

## Testes e Verificação
```powershell
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npm.cmd run test:e2e
```

## Docker Compose (serviços auxiliares)
```bash
docker compose up -d redis minio minio-init mailpit
```
