# Lapso

Captura rápida com IA para Windows e Linux. Um atalho abre uma barra por cima de qualquer app; você escreve do jeito que vier e o Lapso transforma o texto em tarefa, evento, lembrete ou nota.

## Estrutura

```
apps/desktop    Tauri 2 (Rust) + React + TypeScript + Vite
apps/api        Node + Fastify: classificação com Claude Haiku 5.5
packages/core   Tipos, parser local em pt-BR, regras de roteamento (compartilhado)
```

## Rodando

Requisitos: Node 22+, pnpm, Rust estável e os [pré-requisitos do Tauri](https://tauri.app/start/prerequisites/) (WebView2 no Windows; `webkit2gtk-4.1` e `libayatana-appindicator3` no Linux).

```sh
pnpm install

# App desktop (abre a janela; o atalho Ctrl+Alt+N já funciona)
pnpm dev

# Servidor da IA (opcional: sem ele o app usa só o parser local)
cp apps/api/.env.example apps/api/.env   # defina LAPSO_API_TOKEN
ant auth login                           # ou defina ANTHROPIC_API_KEY no .env
pnpm dev:api
```

Depois, no app: **Configurações** → servidor `http://127.0.0.1:8787` e o mesmo token do `.env`.

Testes e tipos: `pnpm test` e `pnpm typecheck`. Instaladores: `pnpm build` (NSIS/MSI no Windows; AppImage, deb e rpm no Linux).

## Como funciona

**Captura.** A janela da barra é criada escondida quando o app inicia; o atalho só a posiciona no monitor do mouse (22% do topo) e mostra. Enquanto você digita, o parser local mostra a prévia na hora; numa pausa de ~0,5 s o app pede a prévia da IA. No Enter:

- se a prévia da IA já chegou para aquele texto, ela é gravada;
- senão, grava o resultado do parser local e a captura entra na fila da IA, que refina em segundo plano (e espera a internet voltar, se for o caso).

A gravação é sempre local e imediata (SQLite). A IA nunca sobrescreve um item que você já editou, concluiu ou aceitou.

**Para onde vai cada item.** Vai pro Inbox o que veio com confiança abaixo de 0,6, além de tarefas e lembretes sem data. Notas vão para Notas. O que tem data vai para Hoje ou Próximos. No Inbox, Enter aceita a sugestão (tarefa sem data vira de hoje).

**Privacidade.** O texto só sai do computador para o servidor do Lapso, que é quem guarda a credencial da Anthropic. O servidor não registra o texto no log.

## Atalhos

| Ação | Atalho |
|---|---|
| Capturar, de qualquer app | `Ctrl+Alt+N` (configurável) |
| Capturar, dentro do app | `N N` |
| Na barra: salvar / só no Inbox / fechar | `Enter` / `Ctrl+Enter` / `Esc` |
| Paleta de comandos e busca | `Ctrl+K` |
| Descer / subir | `J` / `K` |
| Concluir | `X` |
| Adiar pra amanhã | `D` |
| Trazer pra hoje | `T` |
| Editar o título | `E` |
| Aceitar sugestão do Inbox | `Enter` |
| Descartar do Inbox | `Backspace` |
| Excluir | `Delete` |
| Desfazer | `Ctrl+Z` |
| Telas | `G H`, `G I`, `G P`, `G N` |

## Linux e Wayland

No X11 o atalho global funciona direto. No Wayland, apps não conseguem registrar atalhos globais por conta própria, então o app mostra um aviso. A alternativa é criar um atalho do sistema (GNOME: Configurações → Teclado → Atalhos personalizados; KDE: Atalhos personalizados) que rode:

```sh
lapso --capture
```

Se o Lapso já estiver aberto, esse comando só manda a instância aberta mostrar a barra.

## O que entrou no MVP e o que ficou de fora

Entrou (P0 do PRD): atalho global configurável, barra flutuante com prévia por item e destino, várias capturas numa frase, `Ctrl+Enter` sem IA, confirmação de 0,7 s, gravação local offline com fila da IA, parser local pt-BR, classificação por IA com confiança e Inbox, telas Hoje (Agora com progresso e contagem regressiva, Mais tarde, Sem horário, Concluídas recolhidas), Inbox, Próximos e Notas, filtro por área, todos os atalhos P0, paleta `Ctrl+K`, desfazer, bandeja com Capturar, Abrir e Sair, fechar escondendo, autostart e `lapso --capture` com instância única.

Ficou de fora, como previsto no PRD:

- **Integrações (P1):** Outlook, Google Agenda e Notion. Por enquanto o destino mostrado é a tela do Lapso onde o item vai aparecer.
- **Sincronização e Postgres:** o servidor só classifica; os dados ficam no SQLite local.
- **Portal GlobalShortcuts no Wayland:** substituído pelo `lapso --capture` com aviso na tela.
- **PWA do iPhone, voz, Foco (F), Planejar dia (P), resgate de esquecidos e painel na bandeja (P1).**
- **Cofre do sistema para tokens OAuth:** só faz sentido com as integrações. O token do servidor do Lapso fica no SQLite local.
