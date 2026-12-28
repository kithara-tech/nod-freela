-- ADA-327: o bot em reuniões. Só texto: nem áudio nem vídeo. Tudo atrás da flag `reunioes.bot` (desligada).
-- `reunioes`: o registro e o resumo; `reuniao_falas`: a transcrição, apagável; `reuniao_eventos`: dedupe do webhook;
-- `reuniao_encaminhamentos`: o outro bot da dona que também pode ler; `reuniao_consentimentos`: o aviso aceito.
-- Só adição: o código anterior não lê as tabelas nem grava o tipo 'reuniao'.
SET LOCAL lock_timeout = '5s';

ALTER TYPE kind_proposta ADD VALUE IF NOT EXISTS 'reuniao';
ALTER TYPE tipo_decisao ADD VALUE IF NOT EXISTS 'reuniao';

CREATE TABLE reunioes (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  agente_id uuid NOT NULL,
  conversa_id uuid NOT NULL,
  plataforma text NOT NULL CHECK (plataforma IN ('meet', 'zoom', 'teams')),
  -- Sem a query: a senha do Zoom vai só ao serviço.
  url_exibicao text NOT NULL CHECK (length(url_exibicao) BETWEEN 10 AND 600),
  bot_externo text CHECK (bot_externo IS NULL OR length(bot_externo) BETWEEN 1 AND 100),
  -- A linha do cartão de estado na conversa.
  mensagem_id uuid,
  modo text NOT NULL DEFAULT 'ouvir' CHECK (modo IN ('ouvir', 'participar')),
  estado text NOT NULL CHECK (estado IN ('agendada', 'entrando', 'sala_de_espera', 'gravando', 'processando', 'pronta', 'falhou', 'cancelada')),
  sub_codigo text CHECK (sub_codigo IS NULL OR length(sub_codigo) <= 100),
  entrar_em timestamptz,
  entrou_em timestamptz,
  saiu_em timestamptz,
  participantes text[] NOT NULL DEFAULT '{}',
  turno_resumo_id uuid,
  consentimento_versao integer NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  falas_apagadas_em timestamptz
);
SELECT nod_escopar_tabela('reunioes');
ALTER TABLE reunioes ADD PRIMARY KEY (tenant_id, id);
ALTER TABLE reunioes ADD FOREIGN KEY (tenant_id, agente_id) REFERENCES agentes (tenant_id, id) ON DELETE CASCADE;
ALTER TABLE reunioes ADD FOREIGN KEY (tenant_id, conversa_id) REFERENCES conversas (tenant_id, id) ON DELETE CASCADE;
CREATE UNIQUE INDEX reunioes_bot_externo ON reunioes (tenant_id, bot_externo) WHERE bot_externo IS NOT NULL;
CREATE INDEX reunioes_do_bot ON reunioes (tenant_id, agente_id, criado_em DESC);

CREATE TABLE reuniao_falas (
  reuniao_id uuid NOT NULL,
  seq integer NOT NULL,
  falante text NOT NULL CHECK (length(falante) <= 200),
  texto text NOT NULL CHECK (length(texto) BETWEEN 1 AND 8000),
  inicio_ms bigint NOT NULL,
  fim_ms bigint NOT NULL
);
SELECT nod_escopar_tabela('reuniao_falas');
ALTER TABLE reuniao_falas ADD PRIMARY KEY (tenant_id, reuniao_id, seq);
ALTER TABLE reuniao_falas ADD FOREIGN KEY (tenant_id, reuniao_id) REFERENCES reunioes (tenant_id, id) ON DELETE CASCADE;

CREATE TABLE reuniao_eventos (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  reuniao_id uuid NOT NULL,
  webhook_id text NOT NULL CHECK (length(webhook_id) BETWEEN 1 AND 100),
  tipo text NOT NULL CHECK (length(tipo) BETWEEN 1 AND 100),
  em timestamptz NOT NULL DEFAULT clock_timestamp()
);
SELECT nod_escopar_tabela('reuniao_eventos');
ALTER TABLE reuniao_eventos ADD PRIMARY KEY (tenant_id, id);
ALTER TABLE reuniao_eventos ADD FOREIGN KEY (tenant_id, reuniao_id) REFERENCES reunioes (tenant_id, id) ON DELETE CASCADE;
ALTER TABLE reuniao_eventos ADD CONSTRAINT reuniao_eventos_dedupe UNIQUE (tenant_id, webhook_id);

CREATE TABLE reuniao_encaminhamentos (
  reuniao_id uuid NOT NULL,
  agente_id uuid NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT clock_timestamp()
);
SELECT nod_escopar_tabela('reuniao_encaminhamentos');
ALTER TABLE reuniao_encaminhamentos ADD PRIMARY KEY (tenant_id, reuniao_id, agente_id);
ALTER TABLE reuniao_encaminhamentos ADD FOREIGN KEY (tenant_id, reuniao_id) REFERENCES reunioes (tenant_id, id) ON DELETE CASCADE;
ALTER TABLE reuniao_encaminhamentos ADD FOREIGN KEY (tenant_id, agente_id) REFERENCES agentes (tenant_id, id) ON DELETE CASCADE;

CREATE TABLE reuniao_consentimentos (
  versao integer NOT NULL,
  aceito_em timestamptz NOT NULL DEFAULT clock_timestamp()
);
SELECT nod_escopar_tabela('reuniao_consentimentos');
ALTER TABLE reuniao_consentimentos ADD PRIMARY KEY (tenant_id, owner_id, versao);

-- ROLLBACK:
-- SET LOCAL lock_timeout = '5s';
-- DROP TABLE reuniao_consentimentos;
-- DROP TABLE reuniao_encaminhamentos;
-- DROP TABLE reuniao_eventos;
-- DROP TABLE reuniao_falas;
-- DROP TABLE reunioes;
-- DELETE FROM decisoes WHERE tipo = 'reuniao';
-- DELETE FROM propostas WHERE kind = 'reuniao';
-- DROP INDEX propostas_acesso_de_rotina_aberta;
-- ALTER TYPE kind_proposta RENAME TO kind_proposta_0209;
-- CREATE TYPE kind_proposta AS ENUM ('perfil', 'rotina', 'acesso', 'pasta', 'rotina_atualizacao', 'rotina_exclusao', 'bot', 'lote_bots', 'credencial', 'colunas_quadro', 'quadro_exclusao', 'app', 'importacao_linear', 'assumir_quadro', 'rotina_execucao', 'decisoes_exportacao', 'tarefas_exclusao');
-- ALTER TABLE propostas ALTER COLUMN kind TYPE kind_proposta USING kind::text::kind_proposta;
-- DROP TYPE kind_proposta_0209;
-- CREATE UNIQUE INDEX propostas_acesso_de_rotina_aberta ON propostas (tenant_id, owner_id, agente_id, (payload->>'conector')) WHERE kind = 'acesso' AND estado = 'pendente' AND payload ? 'rotinaId';
-- ALTER TYPE tipo_decisao RENAME TO tipo_decisao_0209;
-- CREATE TYPE tipo_decisao AS ENUM ('aprovacao', 'acesso', 'retomar_turno', 'gate_rotina', 'perfil', 'rotina', 'pergunta', 'falta_de_dado', 'permissao', 'rotina_atualizacao', 'rotina_exclusao', 'bot', 'lote_bots', 'credencial', 'colunas_quadro', 'quadro_exclusao', 'app', 'importacao_linear', 'assumir_quadro', 'rotina_execucao', 'decisoes_exportacao', 'tarefas_exclusao');
-- ALTER TABLE decisoes ALTER COLUMN tipo TYPE tipo_decisao USING tipo::text::tipo_decisao;
-- DROP TYPE tipo_decisao_0209;
