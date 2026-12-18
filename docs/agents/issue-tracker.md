# Tarefas

O Lapso usa dois lugares. O GitHub Issues é a fonte oficial: o que vai ser feito, discutido ou fechado por PR mora lá. A pasta `.scratch/` guarda rascunhos e tarefas locais, que não saem da máquina.

## GitHub Issues

As tarefas e especificações oficiais ficam nas issues do GitHub e são acessadas pela CLI `gh`, que descobre o repositório pelo `git remote`.

- **Criar:** `gh issue create --title "..." --body "..."`. Para corpos longos, use um heredoc.
- **Ler:** `gh issue view <número> --comments`.
- **Listar:** `gh issue list --state open`, com `--label` para filtrar.
- **Comentar:** `gh issue comment <número> --body "..."`.
- **Etiquetar:** `gh issue edit <número> --add-label "..."` ou `--remove-label "..."`. As etiquetas de triagem estão em `triage-labels.md`.
- **Sub-issue:** `gh issue create --parent <pai> ...`. Sem sub-issues, comece o corpo com `Parte de #<pai>`.
- **Dependência:** comece o corpo com `Bloqueada por: #N`. A tarefa só começa quando todas as bloqueadoras estiverem fechadas.
- **Fechar:** pelo PR, com `Closes #N`, ou com `gh issue close <número> --comment "..."`.

Pull requests de fora não entram na triagem. Quando uma skill pedir para publicar no rastreador, crie uma issue, salvo se a pessoa pedir uma tarefa local.

## Tarefas locais em `.scratch/`

Use para rascunhos de especificação, ideias ainda sem forma e tarefas que a pessoa pediu para não publicar. A pasta está no `.gitignore`.

- **Uma feature por pasta:** `.scratch/<feature>/`, com a especificação em `spec.md`.
- **Um arquivo por tarefa:** `.scratch/<feature>/issues/<NN>-<slug>.md`, numerado a partir de `01`, com o título na primeira linha (`# ...`).
- **Estado:** uma linha `Status:` perto do topo, com as etiquetas de `triage-labels.md`, ou `claimed` enquanto alguém trabalha nela e `resolved` quando termina.
- **Dependência:** uma linha `Blocked by: 01, 02`.
- **Comentários:** no fim do arquivo, sob `## Comments`.
- **Publicar:** quando a tarefa local estiver pronta para virar oficial, crie a issue no GitHub com o conteúdo e marque o arquivo como `resolved`, com o número da issue.

O quadro local (`kanban`, em http://127.0.0.1:7777) mostra as issues do GitHub e as tarefas de `.scratch/` lado a lado.
