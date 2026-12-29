# Transportes do Porto — Live

Aplicação web interativa 3D e mobile-first para a Área Metropolitana do Porto, cobrindo **Metro do Porto** (Linhas A–F), **STCP** (71 linhas agrupadas por zona com GPS ao vivo via Porto Digital FIWARE e *fallback* por horário) e **UNIR** (5 lotes oficiais AMP com GTFS TML GO Hub / TMP e GPS ao vivo via GTFS-RT).

- **Produção:** [https://transportes-porto.vercel.app](https://transportes-porto.vercel.app)
- **Repositório:** [https://github.com/F0LD3N/transportes-porto](https://github.com/F0LD3N/transportes-porto)

## Funcionalidades

- **Mapa 3D com Modo Claro / Escuro** (MapLibre GL JS + OpenFreeMap Positron / Dark, edifícios 3D subtis e alternância **2D / 3D**).
- **Modelos 3D em Three.js** (`CustomLayerInterface`) com *pools* reutilizáveis para composições articuladas do Metro e autocarros urbanos STCP / UNIR.
- **Modo Metro:** linhas A–F, pesquisa de estações, próximos metros em horário real (`Europe/Lisbon`), filtro de encerramento noturno e ligações intermodais próximas.
- **Modo STCP (estado inicial limpo):** começa sem linhas ativas e com os 7 grupos fechados; carrega o dataset compacto (`v2`, *lazy-loaded*) apenas ao abrir o modo, pesquisar ou usar links `?mode=stcp&line=...` / `?mode=stcp&stop=...`. ETAs direcionais ao longo da polilinha e *snap* GPS com *stale fallback* de 60s.
- **Modo UNIR (AMP — 5 lotes oficiais):** começa limpo e carrega o GTFS oficial da AMP (`Lote 1`–`Lote 5`) com GPS em tempo real via TML GO Hub (`/api/unir/vehicles`), termómetro de linha, *follow mode* 3D, pesquisa por linha/paragem/código, favoritos, botão *Paragem mais próxima* e links partilháveis (`?mode=unir&line=...` / `?mode=unir&stop=...`).
- **Pesquisa global unificada** nos 3 modos com atalhos de teclado (`/` para pesquisar, `↑`/`↓`/`Enter`, `Esc` para fechar).
- **Intermodalidade:** estações de Metro mostram paragens STCP/UNIR a `< 180 m` e paragens de autocarro mostram estações de Metro a `< 250 m`.
- **Geolocalização no mapa:** ponto azul com halo de precisão ao usar *Estação/Paragem mais próxima*.
- **PWA e Partilha:** Service Worker leve (`public/sw.js`), OpenGraph dinâmico (`opengraph-image.tsx`) e avisos dinâmicos via `/api/alerts`.

## Correr localmente e testar

```bash
npm install
npm test
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000).

## Importar dados GTFS oficiais

### Metro do Porto
1. Descarrega o ficheiro ZIP GTFS oficial da **Metro do Porto** em [dados.gov.pt](https://dados.gov.pt/).
2. Extrai `stops.txt`, `routes.txt`, `shapes.txt`, `trips.txt`, `stop_times.txt` (e opcionalmente `calendar.txt`) para `/gtfs-input/`.
3. Corre:
   ```bash
   npm run parse-gtfs
   ```
   Gera `src/data/stations.json`, `src/data/lines.json` e `src/data/schedules.json`.

### STCP (traçados e paragens reais)
O dataset compacto em `src/data/stcp-lines.json` (`version: 2`, simplificado com Douglas-Peucker a 3,5 m) foi gerado a partir do **GTFS oficial da STCP (16-12-2026)** publicado em dados abertos pela Câmara Municipal do Porto / Porto Digital.

Para atualizar quando sair uma nova versão:
1. Descarrega o ZIP GTFS mais recente em [dadosabertos.cm-porto.pt](https://dadosabertos.cm-porto.pt/).
2. Extrai `routes.txt`, `stops.txt`, `shapes.txt`, `trips.txt` e `stop_times.txt` para `/gtfs-input/stcp/`.
3. Corre:
   ```bash
   node scripts/parse-stcp-gtfs.mjs
   ```

### UNIR (5 lotes oficiais da Área Metropolitana do Porto)
O dataset compacto em `src/data/unir-lines.json` (`version: 2`, simplificado com Douglas-Peucker a 8 m) é gerado a partir do **GTFS oficial da UNIR** construído sobre os planos ativos do **TML GO Hub / TMP** (licença CC BY 4.0), com IDs alinhados ao feed **GTFS-RT** em tempo real (`https://go.tmlmobilidade.pt/hub/api/v1/53JAZ/vehicles/positions/gtfs.pb`).

Para atualizar quando sair uma nova versão:
1. Descarrega o ficheiro ZIP GTFS oficial da **UNIR** (AMP / TML GO Hub).
2. Extrai `routes.txt`, `stops.txt`, `shapes.txt`, `trips.txt`, `stop_times.txt` (e opcionalmente `agency.txt` e `calendar.txt`) para `/gtfs-input/unir/`.
3. Corre:
   ```bash
   node scripts/parse-unir-gtfs.mjs
   ```
   *(ou `npm run parse-unir-gtfs`)*

O script faz *streaming* eficiente dos ficheiros GTFS, dá preferência às rotas base (`:0`), preserva o `shape_id` completo por sentido (`direction_id`), mantém `stop_code`, `stop_id` e coordenadas exatas sem agrupar paragens por nome, extrai partidas reais e agrupa automaticamente as linhas nos **5 lotes oficiais da UNIR**:
- `Lote 1` — Matosinhos · Maia · Trofa
- `Lote 2` — Santo Tirso · Valongo · Gondomar · Paredes
- `Lote 3` — Póvoa de Varzim · Vila do Conde
- `Lote 4` — Vila Nova de Gaia · Espinho
- `Lote 5` — Feira · S.J. Madeira · O. Azeméis · V. Cambra · Arouca

## Stack

- Next.js 16 (App Router, Turbopack, `cacheComponents`) + React 19 + TypeScript + Tailwind CSS v4
- MapLibre GL JS + Three.js (`CustomLayerInterface`)
- API Routes: `/api/stcp/vehicles` (FIWARE + *stale fallback* 60s), `/api/unir/vehicles` (TML GO Hub GTFS-RT + *stale fallback* 60s) e `/api/alerts` (cache 5 min)
- Lucide React
- Testes unitários com `node --test`
