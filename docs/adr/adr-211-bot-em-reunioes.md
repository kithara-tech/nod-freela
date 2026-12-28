# ADR-211: bot em reuniões no Meet, no Zoom e no Teams

Estado: Proposta. Spec: [ada-327-bot-em-reunioes](../specs/ada-327-bot-em-reunioes.md).

## Contexto

O bot precisa entrar numa reunião com o nome dele, transcrever e sair. Fazer isso por plataforma exige três clientes
de mídia; um serviço de bot de reunião cobre as três.

## Decisão

- O serviço (Recall.ai) fica atrás da porta `ClienteRecall`, com um adaptador falso para os testes. Trocar de serviço é
  escrever outro adaptador.
- Só no modo compartilhado (o webhook precisa de endereço público), atrás da flag `reunioes.bot`, desligada.
- O nod guarda só texto. A mídia é apagada no serviço quando a transcrição chega.
- A senha do link não é guardada: a reunião fica com o link sem parâmetros.
- O webhook é conferido pela assinatura (Standard Webhooks) e só vale para o bot e o escopo que o pedido gravou.
- O que vem da reunião é conteúdo de fora. O turno do resumo e o turno da resposta no chat da reunião saem sem
  ferramentas. Tarefa só entra no quadro pelo cartão que a pessoa marca.
- Entrar pelo chat e apagar a transcrição pelo chat pedem cartão.

## Consequências

- Custo por hora de reunião, pago por quem tiver a conta do serviço.
- O formato da API só se confirma no [teste real](../reunioes-teste-real.md).
- O corte das ferramentas é feito no plano do turno; num harness com ferramentas nativas próprias isso precisa de
  verificação no teste real.
