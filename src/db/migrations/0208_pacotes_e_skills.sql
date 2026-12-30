-- ADA-326: galeria de bots, times e skills. O que uma revisão guarda é o que Instalar aceita (id + hash), e a skill é uma
-- cópia das instruções no bot. A galeria em si não vai para o banco: são arquivos em pacotes/galeria/.
-- Só adição: o código anterior não lê as colunas nem as tabelas, nem grava o tipo 'pacote'.
SET LOCAL lock_timeout = '5s';

ALTER TYPE kind_proposta ADD VALUE IF NOT EXISTS 'pacote';
ALTER TYPE tipo_decisao ADD VALUE IF NOT EXISTS 'pacote';

ALTER TABLE agentes
  ADD COLUMN pacote_slug text CHECK (pacote_slug IS NULL OR length(pacote_slug) BETWEEN 3 AND 81),
  ADD COLUMN pacote_versao text CHECK (pacote_versao IS NULL OR length(pacote_versao) BETWEEN 5 AND 60),
  ADD COLUMN pacote_hash text CHECK (pacote_hash IS NULL OR pacote_hash ~ '^[0-9a-f]{64}$');

CREATE TABLE pacotes_em_revisao (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  origem text NOT NULL CHECK (origem IN ('link', 'arquivo', 'galeria')),
  referencia text NOT NULL CHECK (length(referencia) BETWEEN 1 AND 300),
  pacote jsonb NOT NULL CHECK (jsonb_typeof(pacote) = 'object'),
  hash text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  criado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  expira_em timestamptz NOT NULL,
  instalado_em timestamptz
);
SELECT nod_escopar_tabela('pacotes_em_revisao');
ALTER TABLE pacotes_em_revisao ADD PRIMARY KEY (tenant_id, id);

CREATE TABLE skills_do_bot (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  agente_id uuid NOT NULL,
  slug text NOT NULL CHECK (length(slug) BETWEEN 3 AND 81),
  versao text NOT NULL CHECK (length(versao) BETWEEN 5 AND 60),
  hash text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  nome text NOT NULL CHECK (length(nome) BETWEEN 1 AND 60),
  instrucoes text NOT NULL CHECK (length(instrucoes) BETWEEN 1 AND 4000),
  lote_id uuid,
  criado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  removido_em timestamptz
);
SELECT nod_escopar_tabela('skills_do_bot');
ALTER TABLE skills_do_bot ADD PRIMARY KEY (tenant_id, id);
ALTER TABLE skills_do_bot ADD FOREIGN KEY (tenant_id, agente_id) REFERENCES agentes (tenant_id, id) ON DELETE CASCADE;
CREATE UNIQUE INDEX skills_do_bot_ativa ON skills_do_bot (tenant_id, agente_id, slug) WHERE removido_em IS NULL;
CREATE INDEX skills_do_bot_do_lote ON skills_do_bot (tenant_id, lote_id) WHERE lote_id IS NOT NULL;

-- ROLLBACK:
-- SET LOCAL lock_timeout = '5s';
-- DROP TABLE skills_do_bot;
-- DROP TABLE pacotes_em_revisao;
-- ALTER TABLE agentes DROP COLUMN pacote_slug, DROP COLUMN pacote_versao, DROP COLUMN pacote_hash;
-- DELETE FROM decisoes WHERE tipo = 'pacote';
-- DELETE FROM propostas WHERE kind = 'pacote';
-- DROP INDEX propostas_acesso_de_rotina_aberta;
-- ALTER TYPE kind_proposta RENAME TO kind_proposta_0208;
-- CREATE TYPE kind_proposta AS ENUM ('perfil', 'rotina', 'acesso', 'pasta', 'rotina_atualizacao', 'rotina_exclusao', 'bot', 'lote_bots', 'credencial', 'colunas_quadro', 'quadro_exclusao', 'app', 'importacao_linear', 'assumir_quadro', 'rotina_execucao', 'decisoes_exportacao', 'tarefas_exclusao');
-- ALTER TABLE propostas ALTER COLUMN kind TYPE kind_proposta USING kind::text::kind_proposta;
-- DROP TYPE kind_proposta_0208;
-- CREATE UNIQUE INDEX propostas_acesso_de_rotina_aberta ON propostas (tenant_id, owner_id, agente_id, (payload->>'conector')) WHERE kind = 'acesso' AND estado = 'pendente' AND payload ? 'rotinaId';
-- ALTER TYPE tipo_decisao RENAME TO tipo_decisao_0208;
-- CREATE TYPE tipo_decisao AS ENUM ('aprovacao', 'acesso', 'retomar_turno', 'gate_rotina', 'perfil', 'rotina', 'pergunta', 'falta_de_dado', 'permissao', 'rotina_atualizacao', 'rotina_exclusao', 'bot', 'lote_bots', 'credencial', 'colunas_quadro', 'quadro_exclusao', 'app', 'importacao_linear', 'assumir_quadro', 'rotina_execucao', 'decisoes_exportacao', 'tarefas_exclusao');
-- ALTER TABLE decisoes ALTER COLUMN tipo TYPE tipo_decisao USING tipo::text::tipo_decisao;
-- DROP TYPE tipo_decisao_0208;
