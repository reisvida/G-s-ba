# Guia de Configuração do Multiplayer Online — Gás Delivery Simulator

Este projeto implementa o multiplayer atrás de uma arquitetura com dois adaptadores (`src/multiplayer/MultiplayerManager.ts`):

1. **`LocalSimulatedAdapter`** (ativo por padrão enquanto não houver credenciais Firebase):
   - Funciona imediatamente em **Modo Local Simulado** usando `BroadcastChannel` + `localStorage` entre abas do mesmo navegador e bots entregadores simulados para testes.
   - O jogo deixa explícito na tela: *"Modo local simulado — configure o Firebase para jogar online de verdade"*.
2. **`FirebaseAdapter`** (ativo automaticamente quando houver credenciais válidas):
   - Usa **Firebase Authentication (Anônima)**, **Firebase Realtime Database (RTDB)** para posições em baixa latência (`8–18 Hz`), lobby, pedidos atômicos e chat rápido, e **Cloud Firestore** opcional para histórico de partidas.

---

## Como ativar o Multiplayer Online de Verdade (Firebase)

### Passo 1 — Criar o projeto no Firebase Console
1. Acesse [console.firebase.google.com](https://console.firebase.google.com/) e clique em **Adicionar projeto** (ex.: `gas-delivery-online`).
2. Crie um **App da Web** (`</>`) dentro do projeto e copie o objeto `firebaseConfig`.

### Passo 2 — Ativar Authentication (Login Anônimo)
1. No menu lateral, entre em **Build → Authentication → Sign-in method**.
2. Ative o provedor **Anônimo (Anonymous)** e clique em **Salvar**.
   > Isso permite que jogadores entrem em salas com 1 clique usando apelido + sessão persistente (`sessionToken`), sem precisar cadastrar senha.

### Passo 3 — Ativar Realtime Database (RTDB)
1. Entre em **Build → Realtime Database → Criar banco de dados**.
2. Escolha uma região próxima (ex.: `us-central1`).
3. Inicie no modo bloqueado ou teste e, em seguida, abra a aba **Regras (Rules)** e cole o conteúdo de **`database.rules.json`** deste repositório, clicando em **Publicar**.
   - As regras já validam tamanho de nome, limites de coordenadas do mapa, bloqueio de leitura/escrita fora da sala e controle do host.

### Passo 4 — Ativar Cloud Firestore (opcional para arquivo de partidas)
1. Entre em **Build → Firestore Database → Criar banco de dados**.
2. Na aba **Regras**, cole o conteúdo de **`firestore.rules`** deste repositório e clique em **Publicar**.

### Passo 5 — Inserir as credenciais no projeto
Escolha **uma** das duas opções abaixo (a detecção automática em `src/multiplayer/firebaseConfig.ts` lê ambas):

#### Opção A: Variáveis de ambiente (`.env` / Secrets do hosting)
Crie um arquivo `.env` na raiz (ou configure no painel de variáveis de ambiente) com base no `.env.example`:

```env
VITE_FIREBASE_API_KEY="SUA_API_KEY"
VITE_FIREBASE_AUTH_DOMAIN="seu-projeto.firebaseapp.com"
VITE_FIREBASE_DATABASE_URL="https://seu-projeto-default-rtdb.firebaseio.com"
VITE_FIREBASE_PROJECT_ID="seu-projeto"
VITE_FIREBASE_STORAGE_BUCKET="seu-projeto.firebasestorage.app"
VITE_FIREBASE_MESSAGING_SENDER_ID="000000000000"
VITE_FIREBASE_APP_ID="1:000000000000:web:xxxxxxxxxxxx"
```

#### Opção B: Arquivo estático `public/firebase-applet-config.json`
Crie `public/firebase-applet-config.json` com o JSON do seu projeto:

```json
{
  "apiKey": "SUA_API_KEY",
  "authDomain": "seu-projeto.firebaseapp.com",
  "databaseURL": "https://seu-projeto-default-rtdb.firebaseio.com",
  "projectId": "seu-projeto",
  "storageBucket": "seu-projeto.firebasestorage.app",
  "messagingSenderId": "000000000000",
  "appId": "1:000000000000:web:xxxxxxxxxxxx"
}
```

> **Importante:** Nunca coloque chaves secretas de administrador no cliente. As credenciais Web do Firebase acima são públicas por design e protegidas pelas regras em `database.rules.json` e `firestore.rules`.

---

## Como testar e convidar amigos

1. **Testando agora (sem Firebase, Modo Local Simulado):**
   - Clique em **Jogar Online** na tela inicial ou no celular do jogo.
   - Crie uma sala, copie o código de 6 caracteres ou o link `?sala=CODIGO`.
   - Abra uma **segunda aba** no mesmo navegador com o link copiado para entrar na mesma sala em tempo real via `BroadcastChannel`, ou clique em **+ Bot Simulado** no lobby para testar sozinho.
2. **Testando online entre celulares/PCs (após configurar o Firebase):**
   - Publique o app com as variáveis `VITE_FIREBASE_*` ou `public/firebase-applet-config.json`.
   - O aviso amarelo mudará automaticamente para **Online · Firebase Realtime Database**.
   - Crie uma sala, envie o link `?sala=CODIGO` para outra pessoa e inicie a corrida no Depósito São Jorge.

---

## Limitações conhecidas (transparência técnica)
- **Sem servidor Node/WebSocket dedicado:** usando apenas Firebase RTDB + cliente, a validação anti-trapaça (`validation.ts` + `database.rules.json`) limita velocidade, coordenadas, distância de entrega e valor máximo de recompensa, mas um cliente malicioso altamente modificado ainda depende das regras do RTDB em vez de física autoritativa no servidor.
- **Capacidade por sala:** salas suportam de **2 a 8 jogadores**, com limite adaptativo de 5 a 8 jogadores renderizados simultaneamente em dispositivos móveis mais fracos.
- **Modo simulado entre dispositivos:** sem Firebase configurado, o `LocalSimulatedAdapter` sincroniza apenas entre abas do **mesmo navegador/dispositivo** (não atravessa internet).
