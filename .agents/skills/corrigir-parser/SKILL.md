---
name: corrigir-parser
description: Corrigir a interpretação local de frases em português no Lapso quando a captura divide itens ou reconhece tipo, título, data ou hora de forma inesperada.
---

# Corrigir uma frase

1. Reproduza o relato em `packages/core/src/parser.test.ts` com uma frase fictícia equivalente. Use o relógio fixo da suíte para datas relativas e confira os campos que mudam a interpretação.
2. Localize a primeira divergência. Confira `splitSegments` para a divisão de frases e `parse` para os itens produzidos. Se os itens estiverem corretos e só a lista de destino divergir, examine `destinationFor` em `route.ts`.
3. Na raiz, rode `pnpm --filter @lapso/core test` para confirmar a falha. Ajuste a regra responsável e rode novamente. Quando a expressão for ambígua, cubra também uma frase parecida que deve manter o comportamento anterior.
