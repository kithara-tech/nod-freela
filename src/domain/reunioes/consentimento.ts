/** ADA-327: o aviso que a dona aceita e a mensagem que o bot escreve ao entrar. Mudou o texto, muda a versão. */
export const VERSAO_AVISO_REUNIAO = 1;
export const AVISO_DE_GRAVACAO =
  "O bot entra na reunião como participante e avisa no chat que está transcrevendo. A gravação passa pelo serviço de bot de reunião e é apagada de lá quando a transcrição chega. Fica no nod só o texto, que você pode apagar. Você é responsável por ter a concordância de quem está na reunião.";
export const mensagemDeEntrada = (nomeDoBot: string, pessoaNome: string): string =>
  `Olá, sou ${nomeDoBot}, assistente de ${pessoaNome}. Estou transcrevendo esta reunião.`;
