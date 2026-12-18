# Tarefas no GitHub

As tarefas e especificações ficam nas issues do GitHub e são acessadas pela CLI `gh`, que descobre o repositório pelo `git remote`.

- **Criar:** `gh issue create --title "..." --body "..."`. Para corpos longos, use um heredoc.
- **Ler:** `gh issue view <número> --comments`.
- **Listar:** `gh issue list --state open`, com `--label` para filtrar.
- **Comentar:** `gh issue comment <número> --body "..."`.
- **Etiquetar:** `gh issue edit <número> --add-label "..."` ou `--remove-label "..."`. As etiquetas de triagem estão em `triage-labels.md`.
- **Sub-issue:** `gh issue create --parent <pai> ...`. Sem sub-issues, comece o corpo com `Parte de #<pai>`.
- **Dependência:** comece o corpo com `Bloqueada por: #N`. A tarefa só começa quando todas as bloqueadoras estiverem fechadas.
- **Fechar:** pelo PR, com `Closes #N`, ou com `gh issue close <número> --comment "..."`.

Pull requests de fora não entram na triagem. Quando uma skill pedir para publicar no rastreador, crie uma issue.
