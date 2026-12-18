# A IA do Lapso passa pelo servidor, só para quem tem Assinatura

O #26 fez o app falar direto com a IA escolhida em Ajustes, usando a chave da própria pessoa. Isso continua sendo o padrão gratuito, e a chave nunca sai do Aparelho. Somamos a **IA do Lapso**, que roda no servidor com a chave do Lapso e exige Conta com Assinatura, porque o custo do provedor fica com o Lapso.

O servidor expõe **tarefas do Lapso**, como classificar uma frase e conversar com o agente. Ele não expõe chamadas cruas de modelo, e o app não escolhe nem o prompt nem o modelo. O código do servidor não faz parte deste repositório, que guarda apenas o contrato que o app usa para falar com ele.

## Consequências

- As ferramentas do agente rodam no servidor, sobre os itens sincronizados. Por isso, a IA do Lapso exige a Sincronização ligada.
- Os esquemas de resposta ficam em `@lapso/core`, para que o app entenda as duas IAs da mesma forma. Os prompts da IA do Lapso ficam com o servidor.
- A Sincronização é gratuita. A Assinatura paga só a IA do Lapso.
