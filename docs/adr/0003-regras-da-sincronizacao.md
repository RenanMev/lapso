# Regras da Sincronização: alterações por campo, relógio do Aparelho, e a pessoa vence a IA

Os Aparelhos trocam **Alterações**, e não itens inteiros. O servidor guarda o valor atual de cada campo e dá a cada Alteração aceita um número de sequência por Conta. Para receber, um Aparelho pede o que mudou desde o último número que viu. O WebSocket só avisa que há novidades e nunca carrega dados, então um aviso perdido não perde nada.

Em cada campo, vence a Alteração mais recente segundo o **relógio do Aparelho**, corrigido por um relógio lógico híbrido. Não vale a ordem de chegada ao servidor, porque assim uma edição antiga feita sem internet sobrescreveria uma nova feita online.

Há três exceções à regra da mais recente:

- **O tempo de foco é somado.** Ele trafega como acréscimo, para que o foco feito em dois Aparelhos sem internet não se perca.
- **A pessoa vence a IA.** Uma Alteração da IA nunca sobrescreve um campo que a pessoa alterou, mesmo que seja mais nova.
- **Campos de criação não mudam:** `id`, `captureId`, `raw` e `createdAt`.

Só os itens sincronizam. Ajustes, chaves de IA e tokens de integração ficam em cada Aparelho. Os itens nunca são apagados, só descartados, então não há remoção a sincronizar. Um Aparelho preserva os campos que não conhece, para que uma versão antiga do app não estrague o que uma versão nova escreveu.
