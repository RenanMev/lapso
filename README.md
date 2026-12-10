<p align="center">
  <img src="apps/desktop/public/icon.png" width="72" alt="">
</p>

<h1 align="center">Lapso</h1>

<p align="center">
  Tire da cabeça antes que fuja.<br>
  Captura rápida para quem tem TDAH, no Windows e no Linux.
</p>

<p align="center">
  <img src="docs/imagens/captura.gif" width="720" alt="Na barra do Lapso, a frase “dentista amanhã 10h e lembrar de pagar o boleto hoje” vira dois itens: um evento em Próximos e um lembrete em Hoje.">
</p>

Um atalho abre a barra por cima de qualquer app. Você escreve do jeito que vier, aperta `Enter` e volta ao que estava fazendo. O Lapso separa o texto em tarefas, eventos, lembretes e notas, e guarda cada um no lugar certo.

> [!NOTE]
> O Lapso está no começo. Já dá para usar, mas ainda não há instalador publicado: por enquanto é preciso [rodar pelo código](#como-rodar).

## O que já funciona

| Você escreve | O Lapso entende | Vai para |
|---|---|---|
| `dentista amanhã 10h` | Evento, amanhã às 10:00 | Próximos |
| `pagar o boleto sexta` | Tarefa, na sexta | Próximos |
| `reunião segunda 14h e comprar pão` | Um evento e uma tarefa, na segunda | Próximos |
| `ideia: lista de plantas pra varanda` | Nota | Notas |
| `comprar ração` | Tarefa sem data | Inbox |

Isso funciona **sem internet e sem conta**, com um parser em português que roda no seu computador. A [IA](#ligar-a-ia-opcional) é opcional e ajuda nas frases mais soltas.

### Hoje

O que está acontecendo agora, o que vem depois e o que não tem hora marcada.

<img src="docs/imagens/hoje.png" alt="Tela Hoje: a tarefa de agora com barra de progresso, os compromissos de mais tarde e as tarefas sem horário.">

### Inbox, Próximos, paleta e Ajustes

<table>
  <tr>
    <td width="50%"><img src="docs/imagens/inbox.png" alt="Tela Inbox com três itens sem data."><br><b>Inbox</b>: o que ficou sem data ou incerto espera você decidir.</td>
    <td width="50%"><img src="docs/imagens/proximos.png" alt="Tela Próximos com os compromissos separados por dia."><br><b>Próximos</b>: os próximos sete dias.</td>
  </tr>
  <tr>
    <td><img src="docs/imagens/paleta.png" alt="Paleta de comandos aberta sobre a tela Hoje."><br><b>Paleta</b>: <code>Ctrl+K</code> busca itens e roda comandos.</td>
    <td><img src="docs/imagens/ajustes.png" alt="Janela de Ajustes com atalho de captura, servidor da IA e início automático."><br><b>Ajustes</b>: atalho, servidor da IA e abrir com o sistema.</td>
  </tr>
</table>

E também: notas, filtro por área (trabalho, pessoal e casa), desfazer com `Ctrl+Z` e ícone na bandeja.

## Como rodar

Você precisa de:

- [Node](https://nodejs.org) 22 ou mais novo e [pnpm](https://pnpm.io/installation)
- [Rust](https://rustup.rs) estável
- [Pré-requisitos do Tauri](https://v2.tauri.app/start/prerequisites/). No Linux, também `libayatana-appindicator3`

```sh
git clone https://github.com/RenanMev/lapso.git
cd lapso
pnpm install
pnpm dev
```

A primeira vez demora alguns minutos, porque compila a parte em Rust. Quando a janela abrir, aperte `Ctrl+Alt+N` para capturar.

Para gerar um instalador, use `pnpm build` (NSIS e MSI no Windows; AppImage, deb e rpm no Linux).

### Ligar a IA (opcional)

A IA roda num pequeno servidor seu, com a sua credencial da [Anthropic](https://platform.claude.com). O uso é cobrado na sua conta.

1. Copie `apps/api/.env.example` para `apps/api/.env`.
2. Preencha `ANTHROPIC_API_KEY` e troque o valor de `LAPSO_API_TOKEN` por uma senha sua.
3. Rode `pnpm dev:api`.
4. No app, abra **Ajustes** e informe o servidor `http://127.0.0.1:8787` e o mesmo token.

> [!IMPORTANT]
> Sem `LAPSO_API_TOKEN`, o servidor aceita qualquer requisição e gasta os seus créditos. Defina sempre um token.

## Privacidade

- **Seus itens ficam no seu computador**, num banco SQLite. Não há conta nem sincronização.
- **Com a IA desligada, o texto não sai da máquina.** Esse é o padrão.
- **Com a IA ligada, cada captura vai para o servidor que você configurou**, e dele para a API da Anthropic. O texto também é enviado enquanto você digita, para montar a prévia. O servidor não grava o texto no log.
- `Ctrl+Enter` salva sem esperar a IA, mas a prévia pode já ter sido enviada.
- O token do servidor fica sem criptografia no banco local.

## Atalhos

| Ação | Atalho |
|---|---|
| Capturar, de qualquer app | `Ctrl+Alt+N` (dá para trocar) |
| Capturar, dentro do app | `N N` |
| Na barra: salvar, só no Inbox ou fechar | `Enter`, `Ctrl+Enter` ou `Esc` |
| Paleta de comandos e busca | `Ctrl+K` |
| Ajustes | `Ctrl+,` |
| Ir para Hoje, Inbox, Próximos ou Notas | `G H`, `G I`, `G P` ou `G N` |
| Descer ou subir | `J` ou `K` |
| Concluir | `X` |
| Adiar para amanhã | `D` |
| Trazer para hoje | `T` |
| Editar o título | `E` |
| No Inbox: aceitar ou descartar | `Enter` ou `Backspace` |
| Excluir | `Delete` |
| Desfazer | `Ctrl+Z` |

<details>
<summary><b>Linux com Wayland</b></summary>

No Wayland, os apps não conseguem registrar atalhos globais sozinhos, e o Lapso avisa quando isso acontece. Crie um atalho do sistema que rode:

```sh
lapso --capture
```

No GNOME, fica em Configurações → Teclado → Atalhos personalizados. Se o Lapso já estiver aberto, o comando só mostra a barra.

</details>

## Como funciona

```mermaid
flowchart LR
  A[Você escreve] --> B[Parser local]
  B --> C[(SQLite)]
  C --> D[Hoje, Inbox, Próximos e Notas]
  C -. se a IA estiver ligada .-> E[Servidor do Lapso]
  E -. refina .-> C
```

A captura é gravada na hora, antes de qualquer rede. Se a IA estiver ligada, ela refina o resultado depois, mas nunca muda um item que você já editou, aceitou ou concluiu.

Vai para o Inbox o que tem confiança baixa, além de tarefas e lembretes sem data.

```
apps/desktop    App: Tauri 2 (Rust), React e TypeScript
apps/api        Servidor da IA: Fastify e Claude
packages/core   Parser em português e regras, usados pelos dois
```

## O que vem por aí

- **Primeiro:** [Planejar o dia](https://github.com/RenanMev/lapso/issues/17) e [modo foco](https://github.com/RenanMev/lapso/issues/16)
- **Depois:** [linha do tempo](https://github.com/RenanMev/lapso/issues/18), [Inbox mais rápido](https://github.com/RenanMev/lapso/issues/19), [dias cheios em Próximos](https://github.com/RenanMev/lapso/issues/20) e [painel na bandeja](https://github.com/RenanMev/lapso/issues/21)
- **Ainda em decisão:** [voz](https://github.com/RenanMev/lapso/issues/22), [Google Agenda, Outlook e Notion](https://github.com/RenanMev/lapso/issues/23) e [iPhone](https://github.com/RenanMev/lapso/issues/24)

## Como contribuir

Código não é a única forma de ajudar. Se uma frase foi entendida errado, [conte qual foi](https://github.com/RenanMev/lapso/issues/new/choose): isso já melhora o Lapso.

Para mexer no código, comece pelo [guia de contribuição](CONTRIBUTING.md).

## Licença

[MIT](LICENSE). Pode usar, modificar e distribuir, mantendo o aviso de direitos autorais.
