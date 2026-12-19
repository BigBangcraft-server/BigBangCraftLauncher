# BigBangCraft Launcher

Fork local de desenvolvimento do Helios Launcher no commit upstream
`86e4316b963b54ff052be9ec80f316b8f842cf87`. Os avisos do Helios ficam em
`LICENSE.txt`, e os pacotes Electron incluem os avisos do Electron e Chromium.

## Laboratório local

Instale as dependências com Node.js 22 e `npm ci`. O servidor de laboratório
lê o ZIP Technic completo já exportado pelo projeto, confere seu SHA-256 com
`SHA256SUMS` e libera os arquivos exclusivamente em loopback. Nenhum artefato
do pack é copiado para este repositório durante a preparação.

A partir de `launcher/`, abra o aplicativo e a distribuição local com um único
comando. O script usa o `.deb` se já estiver instalado, ou o AppImage local.
Ele mantém os dados de desenvolvimento em um perfil separado e encerra a
distribuição ao fechar o aplicativo.

```sh
codex-minecraft -- ./tools/launch-development-linux
```

Para executar manualmente as etapas do laboratório, mantenha a distribuição
e o Electron sob o mesmo coordenador `codex-minecraft`:

```sh
python3 tools/serve-development-pack.py \
  ../cobblemon/distribuicao/1.0.7/BigMonCraft-1.0.7-Technic.zip --port 5587
```

```sh
ELECTRON_IS_DEV=1 BIGBANGCRAFT_DEV_PORT=5587 npm start
```

Use um perfil XDG e APPDATA temporários para simular uma primeira instalação.
O login segue o fluxo do Helios. Após chegar à tela principal, o launcher
prepara a instância e habilita **Jogar**.

O teste automatizado usa as rotinas reais do Helios para baixar os arquivos
do jogo e do pack. Execute-o enquanto a distribuição local estiver ativa,
passando um diretório temporário exclusivo da execução:

```sh
node tools/verify-development-pack.js "$diretorio_temporario" \
  http://127.0.0.1:5587/distribution.json
```

## Builds locais

`npm run dist:linux -- --publish never` gera o `.deb` e o AppImage para Linux x64.
No Ubuntu 24.04, instale o `.deb` com `sudo apt install ./bigbangcraft-launcher_2.2.1_amd64.deb`
e abra **BigBangCraft Launcher** no menu. O pacote registra um perfil AppArmor
para o executável instalado e preserva o sandbox do Chromium. O AppImage é
destinado a sistemas em que a execução portátil já tem acesso aos namespaces
de usuário.

Em Windows,
`npm run dist:win -- --publish never` empacota o instalador NSIS.

Os instaladores de laboratório usam o canal em loopback quando o modo
de desenvolvimento é explícito. A abertura normal consulta o
[manifesto oficial](https://bigbangcraft.com.br/launcher/pack/distribution.json).
A partir de `launcher/`, use `--official` com o coordenador acima para abrir
o canal oficial no mesmo perfil de desenvolvimento. Use `--force-update`
para conferir a instalação antes de abrir. A verificação baixa os arquivos
ausentes ou alterados e preserva a instalação anterior se falhar.

O gerador `tools/build-website-distribution.py` produz o manifesto Helios e
os arquivos hospedados pela BigBangCraft. Se houver um `alteracoes.md` ao lado
do ZIP exportado (ou o caminho indicado por `--notes`), o texto é incluído em
`servers[].notes` e exibido na tela de atualizações do launcher. As referências
externas usam o Modrinth e os links permitidos no manifesto CurseForge. O Nginx
atende a release imutável e o canal ativo por `deploy/nginx/launcher.conf`.

## Atualizações do launcher

As atualizações do aplicativo são independentes do modpack e usam as
[releases do GitHub](https://github.com/BigBangcraft-server/BigBangCraftLauncher/releases).
Para publicar uma atualização, suba a versão em `package.json` e envie uma tag
correspondente:

```sh
git tag v2.2.2
git push origin v2.2.2
```

O workflow `Build launcher` gera os instaladores, `latest.yml` e
`latest-linux.yml` e publica tudo na release. O Windows (NSIS) e o Linux
(AppImage) se atualizam automaticamente; o pacote `.deb` continua exigindo
instalação manual.
