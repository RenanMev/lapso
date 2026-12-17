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

Um atalho abre a barra por cima de qualquer app. Você escreve do jeito que vier, aperta `Enter` e volta ao que estava fazendo. O Lapso separa o texto em tarefas, eventos, lembretes, notas e metas, e guarda cada um no lugar certo. Se colar uma lista, cada linha vira um item. Links ficam inteiros: no título ou, se a IA resumir uma nota, no texto dela.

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
| `preciso ler 12 livros até 20/12` | Meta, 0 de 12 | Metas, em Hoje |
| `estudar 2h todos os dias` | Meta de todo dia | Metas, em Hoje |

Isso funciona **sem internet e sem conta**, com um parser em português que roda no seu computador. A [IA](#ligar-a-ia-opcional) é opcional e ajuda nas frases mais soltas.

### Hoje

O que está acontecendo agora, o que vem depois e o que não tem hora marcada, com o dia inteiro ao lado. O que ficou pra trás espera no fim da lista, sem cobrança: faça hoje, escolha outro dia ou deixe pra lá.

<img src="docs/imagens/hoje.png" alt="Tela Hoje: a tarefa de agora com barra de progresso, os compromissos de mais tarde, as tarefas sem horário e o que ficou pra trás. Ao lado, a linha do tempo com os itens e os horários livres.">

### Nota do dia (Windows)

A lista de hoje numa janelinha por cima das outras, para não perder o dia de vista. Dá para concluir ali mesmo.

<img src="docs/imagens/nota-do-dia.png" width="324" alt="Nota do dia com 1 de 4 itens feitos: a tarefa de agora em destaque, uma reunião, uma tarefa sem horário, a concluída riscada no fim e um link para um item de outros dias.">

- **Arraste pelo título:** perto de uma borda, ela gruda.
- **Empurre para fora**, na esquerda ou na direita, e ela vira uma aba. Passe o mouse para espiar e clique para abrir.
- **Solte o alfinete** para ela ficar atrás das outras janelas.

Vem desligada. Ligue em Ajustes, **Geral**, ou no menu da bandeja. Ela volta no lugar em que você deixou.

### Metas

Para o que leva mais de um dia. Ficam no fim de Hoje, sem ocupar horário, sem aviso e sem cobrança quando o prazo passa.

<img src="docs/imagens/metas.png" alt="Tela Hoje com uma tarefa sem horário e, embaixo, a seção Metas: Ler 12 livros com 5 de 12 até 20/12, Estudar 2h feito hoje e Correr com 1 de 3 esta semana.">

- **Com um total:** `ler 12 livros até 20/12` ou `juntar 5000 reais até dezembro`. Precisa de um número e de um prazo.
- **Com um ritmo:** `estudar 2h por dia` ou `correr 3x por semana`. A contagem recomeça sozinha a cada dia ou semana.

Aperte `+` ou clique no círculo para avançar. No menu do item, **Progresso** aceita o número direto. `X` conclui a meta de vez. Se o Lapso não reconhecer, comece com `meta:` ou troque o tipo com `Y`. Tudo isso funciona sem IA, e ela não cria nem muda metas.

### Planejar o dia

Aperte `P` e veja um dia que cabe: o Lapso já marca até três tarefas, e você troca como quiser. Ele usa o tempo que cada uma costuma levar, encaixa nos horários livres, deixa um respiro depois de cada evento e avisa quando algo não cabe.

<img src="docs/imagens/planejar.png" alt="Tela Planejar o dia: à esquerda, quatro tarefas marcadas, uma delas com o aviso Não cabe hoje; à direita, os horários do dia com as outras três encaixadas.">

### Modo foco

Aperte `F` em um item para trabalhar só nele. Escolha de 10 a 45 minutos e, se quiser, anote por onde começar. O Lapso avisa quando o tempo está acabando, mesmo escondido na bandeja, e mostra no fim quanto levou.

<img src="docs/imagens/foco.png" alt="Modo foco: relógio com o tempo restante, o título da tarefa, os botões Pausar, mais 5 minutos e Concluir, e o próximo compromisso no rodapé.">

### Avisos na hora

Quando chega o horário de um lembrete ou tarefa, o Lapso avisa, e dá para concluir ou adiar ali mesmo. Eventos avisam 10 minutos antes, ou quando você pedir: "reunião às 15h, me avisa 3 min antes". Em Ajustes, **Avisos**, você muda o tempo, esconde o título ou desliga tudo, e uma prévia mostra como fica.

### Inbox, Próximos, paleta e Ajustes

<table>
  <tr>
    <td width="50%"><img src="docs/imagens/inbox.png" alt="Tela Inbox com três itens sem data. O primeiro está aberto, com as sugestões Hoje às 14:30, Hoje, Amanhã e Sábado."><br><b>Inbox</b>: o que ficou sem data ou incerto espera você decidir, com uma tecla por item.</td>
    <td width="50%"><img src="docs/imagens/proximos.png" alt="Tela Próximos com uma coluna por dia. Amanhã está cheio, e o Lapso sugere passar uma tarefa para sábado."><br><b>Próximos</b>: os próximos sete dias, e o quanto cada um já está cheio.</td>
  </tr>
  <tr>
    <td><img src="docs/imagens/paleta.png" alt="Paleta de comandos aberta sobre a tela Hoje."><br><b>Paleta</b>: <code>Ctrl+K</code> busca em tudo, até no que já foi concluído, e roda comandos.</td>
    <td><img src="docs/imagens/ajustes.png" alt="Ajustes na seção Avisos: a lateral mostra o estado da IA, da voz e dos avisos, e uma prévia mostra o aviso de um evento."><br><b>Ajustes</b>: cinco seções, e cada mudança é salva na hora.</td>
  </tr>
</table>

E também: arrastar para outro dia em Próximos ou para outra hora na linha do tempo de Hoje, notas com texto, filtro por área (trabalho, pessoal e casa), desfazer com `Ctrl+Z` e o dia a um clique no ícone da bandeja, onde dá para concluir e abrir itens (no Linux, o ícone abre um menu).

<img src="docs/imagens/bandeja.png" width="360" alt="Painel da bandeja com os próximos itens de hoje, os botões Capturar e Abrir o Lapso e o aviso de três itens no Inbox.">

## Como rodar

Você precisa de:

- [Node](https://nodejs.org) 22 ou mais novo e [pnpm](https://pnpm.io/installation)
- [Rust](https://rustup.rs) estável
- [Pré-requisitos do Tauri](https://v2.tauri.app/start/prerequisites/). No Linux, também `libayatana-appindicator3` e ALSA (`libasound2-dev` no Debian e no Ubuntu)

```sh
git clone https://github.com/RenanMev/lapso.git
cd lapso
pnpm install
pnpm dev
```

A primeira vez demora alguns minutos, porque compila a parte em Rust. Quando a janela abrir, aperte `Ctrl+Alt+N` para capturar.

Para gerar um instalador, use `pnpm build` (NSIS e MSI no Windows; AppImage, deb e rpm no Linux).

### Ligar a IA (opcional)

Você escolhe a IA. Em **Ajustes** (`Ctrl+,`), **Inteligência artificial**, marque **Usar só uma**, escolha o serviço, cole e salve a sua chave, escolha o modelo e clique em **Testar**. Uma linha no topo diz para onde vai o que você escreve.

- **Na nuvem:** Claude, GPT, Gemini, Groq, Mistral, DeepSeek, Grok e OpenRouter. O uso é cobrado na sua conta.
- **No seu computador:** [Ollama](https://ollama.com), sem chave e sem custo.
- **Outras:** qualquer uma compatível com a OpenAI, como o LM Studio.

Os modelos marcados como **Recomendado** bastam: são pequenos, rápidos e baratos, e a IA só entra quando o Lapso fica em dúvida sobre o que você escreveu.

Prefere não escolher? Marque **Escolher por mim** e adicione uma ou mais chaves. O Lapso usa sempre o modelo mais barato entre as IAs ligadas e, se ele falhar, tenta o próximo. Em **O que cada frase usou**, você vê qual modelo respondeu.

<img src="docs/imagens/modelo-automatico.png" alt="Seção Inteligência artificial com Escolher por mim marcado, GPT e Claude ligados, e a linha que diz que o texto vai para o GPT e, se falhar, para o Claude.">

Para desligar, marque **Desligada**. O serviço e as chaves ficam guardados para quando você quiser voltar.

Com **Conversar e mudar meus itens** ligado, a barra também entende pedidos, como `joga o resto pra amanhã`, `quebra o relatório em passos` ou `tenho algo às 15h?`. A IA consulta os seus itens e mostra o que vai mudar. Desmarque o que não quiser e aperte `Enter`. Nada muda antes disso, e um `Ctrl+Z` no Lapso desfaz tudo de uma vez. `Ctrl+Enter` anota a frase como item, sem perguntar à IA.

<img src="docs/imagens/conversa.png" width="560" alt="Barra de captura com o pedido para jogar o relatório para amanhã, a resposta da IA e duas mudanças marcadas para confirmar.">

A conversa também ajuda com o que está fora do Lapso. Cada uma destas opções pode ser desligada na mesma seção:

- `anota o que eu copiei`: transforma o texto copiado em itens. O Lapso só lê o texto copiado quando você pede. Com ele na conversa, a IA só pode criar itens.
- `abre o link da reunião`: abre um link que está nos seus itens, depois que você vê o endereço e confirma.
- `avisa a Ana que vou atrasar 10 min`: deixa a mensagem pronta para colar. Se quiser, o WhatsApp abre com ela. Quem envia é sempre você.

<img src="docs/imagens/mensagem.png" width="560" alt="Barra de captura com a mensagem pronta para a Ana e a opção de abrir no WhatsApp desmarcada.">

Em Ajustes, **Voz**, você escolhe quem vai transformar a sua fala em texto: Groq, OpenAI, Mistral, OpenRouter, um servidor no seu computador ou outro compatível com a OpenAI. Vem desligada. Depois de ligar, aperte `Ctrl+Alt+M` em qualquer app: a barra abre já ouvindo. Fale por até 2 minutos e aperte de novo. O texto aparece para você conferir antes de salvar. O microfone e o atalho também se trocam ali.

## Privacidade

- **Seus itens ficam no seu computador**, num banco SQLite. Não há conta nem sincronização.
- **Com a IA desligada, o texto não sai da máquina.** Esse é o padrão.
- **Com a IA ligada, o que você escreve vai para a IA escolhida**, inclusive enquanto digita, para montar a prévia. Com o Ollama no seu computador, nada sai dele.
- **Com mais de uma IA ligada em "Escolher por mim"**, o texto vai para a mais barata e, se ela falhar, para a próxima. Por isso, pode chegar a mais de uma empresa.
- **Com "Conversar e mudar meus itens" ligado**, um pedido leva à IA os títulos, datas e horários dos itens que ela consultar. Vem desligado. Com `anota o que eu copiei`, o texto copiado também vai.
- `Ctrl+Enter` salva sem esperar a IA, mas a prévia pode já ter sido enviada.
- **O microfone só liga quando você pede**, e desliga se a barra fechar ou perder o foco. Ao terminar, o áudio vai para o serviço que você escolheu e some do Lapso quando você salva ou fecha a barra. Ele nunca é gravado em disco.
- A chave da IA fica no cofre de senhas do sistema.

## Guardar uma cópia ou trocar de computador

Em Ajustes, **Seus dados**, aperte **Exportar** e escolha onde salvar. O arquivo leva todos os itens: abertos, concluídos, descartados, notas e Inbox. Ele não tem senha, então guarde em um lugar seguro.

No outro computador, aperte **Importar** e escolha o arquivo. O Lapso mostra o que vai mudar antes de gravar e junta os itens aos que já estão lá:

- O que só existe no arquivo entra, e o que só existe no computador fica. Nada é apagado.
- Se um item está nos dois, vale o que mudou por último.
- O que esperava a IA entra como está e não é enviado a ela.
- Depois de importar, o `Ctrl+Z` não volta ao que veio antes.

Ficam de fora os ajustes, o histórico do `Ctrl+Z` e as chaves de IA. Funciona sem internet.

## Atalhos

| Ação | Atalho |
|---|---|
| Capturar, de qualquer app | `Ctrl+Alt+N` (dá para trocar) |
| Capturar falando, de qualquer app | `Ctrl+Alt+M` (dá para trocar) |
| Capturar, dentro do app | `N N` ou `Ctrl+N` |
| Na barra: salvar, só no Inbox ou fechar | `Enter`, `Ctrl+Enter` ou `Esc` |
| Na barra: nova linha, ou trazer de volta a última captura | `Shift+Enter`, ou `↑` com a barra vazia |
| Paleta de comandos e busca | `Ctrl+K` ou `Ctrl+F` |
| Na busca: abrir, concluir ou reabrir, copiar e mais ações | `Enter`, `Ctrl+Enter`, `Ctrl+C` e `Tab` |
| Na busca: Tudo, Abertos, Concluídos ou Notas, e incluir descartados | `Alt+1` a `Alt+4`, e `Alt+5` |
| Na bandeja: descer ou subir, concluir ou abrir no Lapso | `J` ou `K`, `X` ou `Enter` |
| Na nota do dia, com o título em foco: levar a uma borda, ou guardar na lateral em que já está | `←` `→` `↑` `↓` |
| Ver todos os atalhos | `?` ou `Ctrl+/` |
| Ajustes | `Ctrl+,` |
| Ir para Hoje, Inbox, Próximos ou Notas | `G H`, `G I`, `G P` ou `G N` |
| Planejar o dia | `P` |
| Focar no item | `F` |
| Descer ou subir | `J` ou `K` |
| Topo ou fim da lista | `Home` ou `End` |
| Selecionar vários, descendo ou subindo | `Shift+J` ou `Shift+K`, ou `Shift+clique` |
| Marcar ou desmarcar um item | `Espaço` ou `Ctrl+clique` |
| Selecionar todos da seção, ou limpar a seleção | `Ctrl+A` ou `Esc` |
| Só uma área, ou tirar o filtro | `Alt+1` a `Alt+3`, ou `Esc` |
| Concluir | `X` |
| Avançar a meta | `+` |
| Adiar para amanhã | `D` |
| Trazer para hoje | `T` |
| Editar o texto (`Enter` entende data e hora; `Ctrl+Enter` grava só o título) | `E` ou clique duplo |
| Passar para o dia anterior ou o seguinte | `Alt+←` ou `Alt+→` |
| Mudar a hora, o dia, a área, a duração ou o tipo | `H`, `O`, `A`, `U` ou `Y` |
| Copiar o item, ou com data e hora | `Ctrl+C` ou `Ctrl+Shift+C` |
| Menu do item (também no clique direito) | `Shift+F10` ou a tecla de menu |
| No Inbox: escolher quando, aceitar a primeira sugestão ou descartar | `1` a `4`, `Enter` ou `Backspace` |
| Em Notas: abrir a nota e escrever, ou voltar à lista | `Enter` ou `Esc` |
| Excluir | `Delete` |
| Desfazer ou refazer | `Ctrl+Z` ou `Ctrl+Shift+Z` |

<details>
<summary><b>Linux com Wayland</b></summary>

No Wayland, os apps não conseguem registrar atalhos globais sozinhos, e o Lapso avisa quando isso acontece. Crie um atalho do sistema que rode:

```sh
lapso --capture
```

No GNOME, fica em Configurações → Teclado → Atalhos personalizados. Se o Lapso já estiver aberto, o comando só mostra a barra. Para a barra abrir já ouvindo, use `lapso --voice`.

</details>

## Como funciona

```mermaid
flowchart LR
  A[Você escreve] --> B[Parser local]
  B --> C[(SQLite)]
  C --> D[Hoje, Inbox, Próximos e Notas]
  C -. se a IA estiver ligada .-> E[IA escolhida]
  E -. refina .-> C
```

A captura é gravada na hora, antes de qualquer rede. Se a IA estiver ligada, ela refina o resultado depois, mas nunca muda um item que você já editou, aceitou ou concluiu.

Vai para o Inbox o que tem confiança baixa, além de tarefas e lembretes sem data.

```
apps/desktop    App: Tauri 2 (Rust), React e TypeScript
packages/core   Parser em português, regras e conversa com a IA
```

## O que vem por aí

Ainda em decisão: [Google Agenda, Outlook e Notion](https://github.com/RenanMev/lapso/issues/23) e [iPhone](https://github.com/RenanMev/lapso/issues/24)

## Como contribuir

Código não é a única forma de ajudar. Se uma frase foi entendida errado, [conte qual foi](https://github.com/RenanMev/lapso/issues/new/choose): isso já melhora o Lapso.

Para mexer no código, comece pelo [guia de contribuição](CONTRIBUTING.md).

## Licença

[MIT](LICENSE). Pode usar, modificar e distribuir, mantendo o aviso de direitos autorais.

Os logos das IAs vêm do [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT) e são marcas dos respectivos donos.
