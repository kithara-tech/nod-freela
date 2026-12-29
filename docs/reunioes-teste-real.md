# Teste real do bot em reuniões (ADA-327)

Nada aqui foi executado: falta a conta do serviço de reunião e um servidor com endereço público. O adaptador
(`src/adapters/recall/cliente.ts`) foi escrito pela documentação; este roteiro é o que confirma o formato.

## Antes

Servidor no modo compartilhado com `NOD_URL_PUBLICA` em HTTPS; a flag `reunioes.bot` ligada só para quem testa;
`NOD_RECALL_API_KEY`, `NOD_RECALL_REGIAO` e `NOD_RECALL_WEBHOOK_SECRET` no ambiente; o webhook da conta apontando para
`<url>/api/recall/eventos` com o mesmo segredo `whsec_`; contas de teste no Google Workspace, no Zoom e no Microsoft
365; duas pessoas na reunião.

## Passos

| # | Passo | Esperado |
| --- | --- | --- |
| 1 | No chat, "entra neste link: <Meet>", sem ter aceitado o aviso | O link para o aviso; "Agora não" não manda nada |
| 2 | Aceitar e pedir de novo; aprovar o cartão | Cartão "entrando"; no Meet, o pedido de entrada com o nome do bot |
| 3 | Admitir o bot | Cartão "na reunião"; no chat da reunião, o aviso de que está transcrevendo |
| 4 | Conversar 5 min em português, com duas pessoas, decidir algo e combinar duas tarefas; encerrar | O bot sai sozinho; em até 5 min, o resumo com os participantes, a decisão e as tarefas; o cartão das tarefas |
| 5 | Em outra reunião, modo participar; alguém escreve no chat da reunião "<nome do bot>, o que já decidimos?" | O bot responde no chat da reunião; mensagem sem o nome não é respondida |
| 6 | Repetir 2–4 no Zoom (reunião da própria conta e de outra conta) | Igual; se a de outra conta falhar por OBF, anotar o `sub_code` (pergunta 28) |
| 7 | Repetir 2–4 no Teams (com sala de espera e aberta) | Igual; se a política do tenant barrar convidado anônimo, anotar |
| 8 | Evento na agenda às HH:MM com link; no chat, "entra na reunião das HH:MM" | O bot acha o link, cartão, entra no horário |
| 9 | "Sai da reunião" no meio; depois, o botão em outra | O bot sai nos dois; o que foi gravado vira transcrição e resumo |
| 10 | Aprovar só uma das tarefas | Só ela aparece no quadro |
| 11 | Ninguém admite o bot | Depois do tempo limite, "ninguém deixou o bot entrar" |
| 12 | Conferir no painel do Recall | A mídia de cada bot foi apagada |
| 13 | Apagar uma transcrição | As falas somem; o registro e o resumo ficam |
| 14 | Desligar a flag no meio de uma reunião | O webhook responde 200 sem efeito; as telas somem |
