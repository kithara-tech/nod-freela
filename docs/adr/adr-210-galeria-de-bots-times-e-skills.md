# ADR-210: galeria, exportação e importação de bots, times e skills

Data: 27/12/2026. Emenda a ADR-164 (formato do `nod-pacote.json`).

## Decisão

- O formato ganha o tipo `skill` (instruções que se somam à missão) e, no bot, `forma`, `cor` e rotinas com cron e fuso.
- **Exportar é lista do que entra:** nome, papel, missão, forma, cor, rotinas por horário e os apps (nome e nível).
  Memória, conversas, arquivos, credenciais, contas de IA e máquina não são lidos para montar o arquivo.
- **Instalar só aceita uma revisão gravada** (id + hash, 1 hora, uma vez). A política do workspace é conferida na revisão
  e de novo no Instalar. Nada é concedido e as rotinas nascem pausadas.
- Pelo chat, a ferramenta `pacotes` só abre o card; o clique instala, em qualquer modo de aprovação.
- A galeria são os arquivos em `pacotes/galeria/` (curadoria por PR). O autor `nod` só é aceito vindo dessa pasta.
- Skill é cópia no bot (`skills_do_bot`), no máximo 5 ativas; "em todos" grava um lote, e o Desfazer tira o lote.

## Fora desta versão

Importar de repositório privado, versão nova de um pacote já instalado, exportação de rotina por webhook e seção de
skills no perfil do bot (hoje ficam em Marketplace › Bots).
