# Trabalhar no Lapso

Prefira a menor alteração que resolva o problema por inteiro. Reaproveite o que já existe e valide o comportamento afetado.

Use o [guia de contribuição](CONTRIBUTING.md) para localizar o código, entender as convenções de português e escolher as verificações da mudança. O [README](README.md) descreve o comportamento que a pessoa espera do app, inclusive quando a IA está desligada.

Não escreva comentários nem JSDoc no código; só uma linha curta quando o motivo não aparece nele. Preserve a captura local e a possibilidade de trabalhar offline. Use frases fictícias em testes e em consultas externas. Ao verificar janelas ou atalhos no desktop, considere que o app em desenvolvimento compartilha o banco da instalação.

## Documentação de dependências

Para dúvidas sobre bibliotecas, frameworks, SDKs, APIs, CLIs e serviços de nuvem, consulte o MCP Context7. Comece com `resolve-library-id` usando o nome e a dúvida, salvo quando já tiver recebido o ID exato. Prefira o projeto oficial e a versão usada pelo Lapso. Em seguida, use `query-docs` com uma pergunta por conceito e fundamente a resposta na documentação retornada. Para regras de negócio, refatoração, revisão e scripts independentes, trabalhe a partir do código e dos testes locais.

## Adaptar em um fork

Mantenha aqui o que orienta várias tarefas. Quando um procedimento específico começar a se repetir, registre-o em `.agents/skills/<nome>/SKILL.md`, com `name`, `description` e os passos que dependem do projeto. A skill de parser exemplifica o formato.

O conector de documentação usa o endpoint público `https://mcp.context7.com/mcp`. No Codex, se o cliente ainda não oferecer Context7, configure-o uma vez com `codex mcp add context7 --url https://mcp.context7.com/mcp`. Outros clientes podem usar o mesmo endpoint. Credenciais e preferências de modelo ficam no ambiente de cada colaborador.


## Agent skills

### Issue tracker

As tarefas oficiais ficam no GitHub Issues, acessadas pela CLI `gh`; rascunhos e tarefas locais ficam em `.scratch/`, fora do git. Consulte `docs/agents/issue-tracker.md` ao criar, buscar ou atualizar uma tarefa.

### Triage labels

Use as cinco etiquetas padrão. Consulte `docs/agents/triage-labels.md` ao classificar uma tarefa.

### Domain docs

Use um contexto de domínio, com `GLOSSARY.md` na raiz e decisões em `docs/adr/`. Consulte `docs/agents/domain.md` ao explorar ou documentar o domínio.
