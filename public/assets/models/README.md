# Modelos 3D (.glb) e Texturas PBR — Gás Delivery Simulator

O carregador `src/game/ModelAssetManager.ts` carrega modelos pessoais do Blender e os pacotes **CC0-1.0** baixados localmente em `public/assets/models/` e `public/assets/textures/`.

- **Prioridade de carregamento**:
  1. Arquivo binário local validado (`glTF` / `JPEG`).
  2. URL remota verificada no GitHub raw se um arquivo local estiver ausente.
  3. **Fallback procedural automático**: se offline, 404 ou ausente (ex.: slots sem `.glb` CC0 verificado), o jogo renderiza o equivalente procedural sem tela preta nem erro fatal.

---

## Pessoas Rigged Animadas (Quaternius · CC0-1.0 — 8 GLBs locais)
- **Fonte**: `https://github.com/Yametech12/ghostname-3d-assets` (branch `main`, pasta `models/`, licença **CC0-1.0** — domínio público, modelos originais do **Quaternius**).
- **Diretório**: `public/assets/models/personagens/`
- **Clipes embutidos utilizados**: `Idle`, `Walk`, `Run`, `SitDown`, `StandUp`, `Victory`, `PickUp`, `Death` (com crossfade suave via `THREE.AnimationMixer` + `SkeletonUtils.clone`, escala humana `~1,65–1,80 m`, pés apoiados em `Y = 0` e LOD de animação para celular).
- **Arquivos locais validados (8)**:
  - `Casual_Male.glb`, `Casual_Female.glb`, `Casual2_Male.glb`, `Casual2_Female.glb`, `Casual3_Male.glb`, `Worker_Male.glb`, `Worker_Female.glb`, `OldClassy_Female.glb`.
- **Entregador jogável (`player_courier`)**: mantém o uniforme azul com colete refletivo laranja e capacete do depósito (com slot opcional `player_courier.glb`).

---

## Texturas PBR 1K Reais (Poly Haven · CC0-1.0 — 7 materiais / 28 mapas locais)
- **Fonte**: Poly Haven (`https://polyhaven.com/textures`, licença **CC0-1.0** — domínio público).
- **Diretório**: `public/assets/textures/<material>/` (`diff.jpg`, `nor_gl.jpg`, `rough.jpg`, `ao.jpg` em `1024×1024`, com downscale automático para `512×512` no preset **Baixo** / Software WebGL e anisotropia limitada por preset: `1` / `4` / `8`):

| Pasta local (`public/assets/textures/`) | Asset Poly Haven (CC0-1.0) | Uso no jogo |
| --- | --- | --- |
| `reboco/` | `beige_wall_001` | Paredes de reboco das casas e sobrados |
| `tijolo/` | `red_brick_03` | Fachadas de tijolo aparente |
| `telha/` | `clay_roof_tiles` | Telhados inclinados cerâmicos |
| `asfalto/` | `asphalt_02` | Ruas pavimentadas (com faixas compostas e poças molhadas) |
| `calcada/` | `concrete_floor_02` | Calçadas urbanas e caminhos de concreto |
| `grama_terra/` | `grass_path_2` | Terreno aberto e encostas do Morro |
| `metal_botijao/` | `blue_metal_plate` | Relevo metálico / pintura do botijão P13 |

---

## Carros Urbanos & Utilitários CC0 (12 modelos em `public/assets/models/veiculos/`)
Fonte: `https://github.com/kayquer/rally-cars-low-poly-3d-models` (branch `main`, licença **CC0-1.0** — domínio público, autor Kayque Rotondo).
Convenções: unidades em **metros**, `+Y` para cima, frente para **+Z** (`rotationY: 0`), base dos pneus em `y = 0` (`groundOffsetY: 0.045` sobre o asfalto), nós articulados `Wheel_FL`, `Wheel_FR`, `Wheel_RL`, `Wheel_RR`, `Door_L`, `Door_R` e materiais `Body`, `Headlights`, `Taillights`, `Glass` (nó `Shadow` ocultado para usar sombras dinâmicas do motor).

| Categoria | Arquivos `.glb` locais (`public/assets/models/veiculos/`) | Escala | Uso no jogo |
| --- | --- | --- | --- |
| Hatch (3) | `street_hatchback_cocada.glb`, `street_hatchback_brigadeiro.glb`, `street_hatchback_jujuba.glb` | `1.06×`–`1.12×` | Tráfego urbano IA (rodas giram e esterçam) |
| Sedan / Perua (2) | `rally_sedan_quindim.glb`, `street_wagon_rapadura.glb` | `1.08×` | Tráfego urbano IA |
| SUV (2) | `rally_suv_cateto.glb`, `rally_suv_pamonha.glb` | `1.14×` | Tráfego urbano IA |
| Pickup (2) | `rally_pickup_cuscuz.glb`, `rally_pickup_riacho.glb` | `1.12×` | **Picape Sol 1.8 Carga** (`picape_util`), **Picape Riacho 4x4** (`pickup_riacho`) dirigíveis + tráfego |
| Van / Minivan (3) | `rally_van_cafune.glb`, `street_minivan_pudim.glb`, `rally_van_correio.glb` | `1.12×`–`1.18×` | **Van Cafuné Furgão** (`van_cafune`), **Fiorino** (`fiorino`), **Kombi** (`kombi`) dirigíveis + tráfego |

### Slots Opcionais sem URL Pública CC0 Verificada (apenas manifesto — fallback procedural/GLB ativo)
Não encontramos download direto `.glb` com licença CC0 / uso comercial comprovável para o pacote "Mint" (`black-car`, `low-poly-motorcycle` / `blue-street-motorbike`) nem para motos urbanas brasileiras. Sem inventar URLs, deixamos os slots no manifesto:
- `public/assets/models/veiculos/carro_destaque.glb` (`carro_destaque`)
- `public/assets/models/veiculos/moto_destaque.glb` (`moto_destaque`)
- `public/assets/models/veiculos/moto_entregador.glb` (`moto_entregador`)
- `public/assets/models/veiculos/moto_trafego.glb` (`moto_trafego`)

---

## Kit Cidade Low-Poly (46 modelos CC0-1.0)
Fonte: `https://github.com/kayquer/kit-cidade-lowpoly` (branch `main`, licença **CC0-1.0** — domínio público).
Convenções do kit: lote base `2 × 2` unidades, `+Y` para cima, frente para `-Z` (o jogo rotaciona `+180°` em Y para alinhar à rua `+Z`), peças leves (~1.500 triângulos máx.).

| Categoria | Quantidade | Arquivos incluídos em `public/assets/models/<categoria>/` | Escala calibrada no jogo |
| --- | --- | --- | --- |
| `residencial/` | 19 | `casa_alto_padrao`, `casa_economica`, `casa_encosta`, `casa_madeira_sul`, `casa_media`, `casa_medio_alta`, `casa_simples`, `casa_simples_b`, `casa_simples_c`, `casa_simples_precario`, `casa_simples_regular`, `casa_sobrado`, `casa_sotao`, `casa_terraco`, `predio_alto`, `predio_apartamentos`, `predio_apartamentos_precario`, `predio_apartamentos_regular`, `predio_economico` | Casas `5.4×` (`4.1×` para `casa_alto_padrao` lote duplo), prédios `5.8×`–`7.4×` |
| `comercial/` | 5 | `estacao_gas`, `loja_esquina`, `loja_simples`, `mercado`, `posto_combustivel` | Lojas/Mercado `5.8×`–`6.0×`, Posto `6.8×`, Estação de Gás `2.8×` |
| `vegetacao/` | 3 | `ipe_amarelo`, `araucaria`, `buriti` | Árvores nativas instanciadas em Barra Mansa (`3.2×`–`3.6×`, 388–636 tris) |
| `mobiliario/` | 6 | `poste_luz`, `banco_praca`, `ponto_onibus`, `placa_pare`, `lixeira`, `hidrante` | Postes e mobiliário urbano nas calçadas válidas (`2.0×`–`3.2×`, 136–480 tris) |
| `ruas/` | 21 | `asfalto_cruzamento`, `asfalto_curva`, `asfalto_faixa_pedestre`, `asfalto_ponta`, `asfalto_reta`, `asfalto_t`, `avenida_canteiro`, `calcada`, `ciclovia`, `estacionamento`, `passagem_nivel`, `ponte`, `ponte_terra`, `praca`, `praca_pedagio`, `rotatoria`, `terra_curva`, `terra_reta`, `transicao_asfalto_terra`, `trilho_curva`, `trilho_reta` | `5.0×`–`7.4×` |
| `veiculos/` | 4 | `carro`, `taxi`, `carro_eletrico`, `caminhao` | `caminhao` `4.2×`–`4.6×`; `carro`/`taxi`/`carro_eletrico` `4.0×`–`4.3×` |

---

## Props Brasileiros Low-Poly (CC0-1.0 — 2 GLBs locais em `public/assets/models/props/`)
- **Fonte**: `https://github.com/kayquer/kit-props-brasil-lowpoly` (branch `main`, licença **CC0-1.0** — domínio público, autor Kayque Rotondo).
- **Arquivos locais validados (2)**:
  - `props/botijao_p13.glb` (origem `models/rua/botijao.glb`, 120 triângulos) — Botijão de gás P13 nos veículos e no entregador.
  - `props/cone_transito.glb` (origem `models/rua/cone_transito.glb`, 52 triângulos) — Cones de sinalização na baia do depósito.

