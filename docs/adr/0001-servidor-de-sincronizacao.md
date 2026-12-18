# Um servidor volta, só para a Sincronização

O #26 tirou o servidor do Lapso: a IA passou a ser chamada direto pelo app. Para usar o Lapso no iPhone (#24), voltamos a ter um servidor, mas apenas para guardar e repassar as alterações dos itens entre os Aparelhos de uma Conta. Ele não roda IA nem parser, e quem não liga a Sincronização nunca fala com ele.

## Opções consideradas

- **Sincronizar só pela rede local**, com o app do computador como servidor. Foi descartada porque, fora de casa, o celular não sincronizaria.
- **Pasta na nuvem da pessoa**, como iCloud ou Drive. Foi descartada porque um PWA não acessa essas pastas no iOS.
- **Cifra de ponta a ponta com pareamento por QR**, sem conta. Foi descartada em favor de uma Conta opcional, com e-mail e senha e aberta a qualquer pessoa, e de itens que o servidor consegue ler, protegidos por uma criptografia cuja chave só o servidor tem. Assim, uma pessoa que perde todos os Aparelhos recupera os itens, e o servidor fica livre para oferecer recursos no futuro.

## Consequências

- Quem opera o servidor consegue ler os itens de quem liga a Sincronização. A criptografia protege contra vazamentos do banco, não contra o operador.
- Para quem não liga a Sincronização, a frase "seus itens ficam no seu computador" continua valendo. Para quem liga, deixa de valer.
- Duas alterações no mesmo item feitas sem internet são combinadas campo a campo, e a mais recente vence em cada campo.
