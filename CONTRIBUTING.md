# Como contribuir

Obrigado pelo interesse! Issues, código e documentação são em português.

## Sem programar

- **Uma frase foi entendida errado?** [Abra uma issue](https://github.com/RenanMev/lapso/issues/new/choose) com a frase, o que o Lapso entendeu e o que você esperava.
- **Achou um problema ou teve uma ideia?** Veja antes se já existe uma [issue parecida](https://github.com/RenanMev/lapso/issues).
- **Usa Linux?** O app foi pouco testado nele. A [#13](https://github.com/RenanMev/lapso/issues/13) lista o que falta conferir.

As issues são públicas. Não cole capturas pessoais, chaves nem tokens.

## Com código

Quem desenvolve com um assistente de código encontra as orientações do projeto, a configuração do Context7 e a convenção de skills no [AGENTS.md](AGENTS.md).

### Por onde começar

- [#15](https://github.com/RenanMev/lapso/issues/15): reconhecer melhor tarefa e evento. Só TypeScript e testes, não precisa abrir o app.
- [#14](https://github.com/RenanMev/lapso/issues/14): melhorar o contraste. Quase tudo em CSS.

Comente na issue que vai pegar, para ninguém fazer o mesmo trabalho. Para algo grande ou sem issue, abra uma antes e combine o caminho.

### Preparar

Siga [Como rodar](README.md#como-rodar). Não precisa de nenhuma chave para trabalhar no app ou no parser.

> [!WARNING]
> O app em desenvolvimento usa o mesmo banco do app instalado. Se você já usa o Lapso, teste com cuidado.

### Onde fica cada coisa

| Quero mexer em | Pasta |
|---|---|
| Como uma frase vira item | `packages/core/src/parser.ts` |
| O que vai para o Inbox | `packages/core/src/route.ts` |
| Telas e atalhos | `apps/desktop/src/app` |
| Barra de captura | `apps/desktop/src/capture` |
| Nota do dia | `apps/desktop/src/nota` e `apps/desktop/src-tauri/src/nota.rs` |
| Banco, ações e desfazer | `apps/desktop/src/lib` |
| Janelas, bandeja e atalho global | `apps/desktop/src-tauri/src` |
| Exportar e importar | `apps/desktop/src-tauri/src/backup.rs` |
| IAs disponíveis e o que pedimos a elas | `packages/core/src/ai.ts` |
| Tela de escolha da IA | `apps/desktop/src/app/AiSettings.tsx` |
| Testes das telas | `apps/desktop/e2e` |

### Antes de enviar

```sh
pnpm typecheck
pnpm test
pnpm e2e
```

O `pnpm e2e` abre as telas em um navegador invisível, com banco, IA e microfone simulados. Na primeira vez, ele baixa o navegador (uns 120 MB). Os testes ficam em `apps/desktop/e2e`, e cada PR roda todos sozinho.

Ele não cobre atalho global, bandeja, janela de escolher arquivo, notificação nem microfone de verdade: se mexeu nisso, teste no app.

Se mexeu em Rust, rode também:

```sh
cd apps/desktop/src-tauri
cargo test
```

### O que cuidamos

- **Capturar nunca pode falhar.** O texto é gravado antes de qualquer rede, e um erro não pode apagar o que a pessoa escreveu.
- **Tudo funciona pelo teclado** e pode ser desfeito.
- **Sem culpa.** Nada de alerta vermelho ou cobrança por atraso.
- **Textos curtos**, em português do dia a dia.
- **Mudou o parser? Inclua um teste** com a frase em `parser.test.ts`.
- **Sem comentários no código.** Nomes claros e testes explicam o que o código faz. Só vale uma linha curta quando o motivo não aparece no código, como o contorno de um bug de biblioteca.

### Enviar

1. Crie uma branch `lapso/issue-N`, com o número da issue.
2. Escreva o commit em português, com o verbo no infinitivo ("Corrigir o foco na paleta") e `Refs #N` no fim.
3. Abra um pull request para a `main`. Se mudou o visual, inclua uma imagem com dados de exemplo.

Ao contribuir, você concorda que seu código seja distribuído sob a [licença MIT](LICENSE).
