# Transportes do Porto — Live

Aplicação web interativa 3D e mobile-first inspirada no `metropolitano.pt`, dedicada ao **Metro do Porto** (Linhas A–F) e à **STCP** (72 linhas agrupadas por zona, com GPS ao vivo via Porto Digital FIWARE e *fallback* automático por horário).

- **Produção:** [https://transportes-porto.vercel.app](https://transportes-porto.vercel.app)
- **Repositório:** [https://github.com/F0LD3N/transportes-porto](https://github.com/F0LD3N/transportes-porto)

## Funcionalidades

- **Mapa claro 3D** com MapLibre GL JS, OpenFreeMap Positron, edifícios 3D subtis e alternância **2D / 3D**.
- **Modelos 3D reais em Three.js** (`CustomLayerInterface`) para composições articuladas do Metro e autocarros urbanos STCP em *pool* reutilizado.
- **Modo Metro:** linhas A–F com corredores escuros, pesquisa de estações, próximos metros em tempo real e simulação contínua.
- **Modo STCP:** 7 grupos oficiais colapsáveis (`Porto`, `Matosinhos`, `Maia`, `Valongo`, `Gondomar`, `Vila Nova de Gaia`, `Rede da Madrugada`), dados GPS reais via `/api/stcp/vehicles` (cache 20s) e *fallback* automático por horário.

## Correr localmente

```bash
npm install
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000).

## Importar dados GTFS oficiais

### Metro do Porto
1. Descarrega o ficheiro ZIP GTFS oficial da **Metro do Porto** em [dados.gov.pt](https://dados.gov.pt/).
2. Extrai `stops.txt`, `routes.txt`, `shapes.txt`, `trips.txt` e `stop_times.txt` para `/gtfs-input/`.
3. Corre:
   ```bash
   npm run parse-gtfs
   ```
   Gera `src/data/stations.json`, `src/data/lines.json` e `src/data/schedules.json`.

### STCP (traçados e paragens reais)
O dataset em `src/data/stcp-lines.json` foi gerado a partir do **GTFS oficial da STCP (16-12-2026)** publicado em dados abertos (CC-Zero) pela Câmara Municipal do Porto / Porto Digital.

Para atualizar quando sair uma nova versão:
1. Descarrega o ficheiro ZIP GTFS mais recente em [dadosabertos.cm-porto.pt](https://dadosabertos.cm-porto.pt/) (pesquisar por *"GTFS STCP"*).
2. Extrai `routes.txt`, `stops.txt`, `shapes.txt`, `trips.txt` e `stop_times.txt` para `/gtfs-input/stcp/`.
3. Corre:
   ```bash
   node scripts/parse-stcp-gtfs.mjs
   ```
   *(ou `npm run parse-stcp-gtfs`)*

O script faz *streaming* eficiente de `stop_times.txt` e `shapes.txt`, gera `src/data/stcp-lines.json` com `route_short_name`, `route_long_name`, códigos de paragem de rua (`stop_code`), sentidos (`stops` e `stopsInbound`) e traçados reais rua a rua agrupados pelas 7 zonas oficiais.

## Stack

- Next.js (App Router) + TypeScript + Tailwind CSS
- MapLibre GL JS + Three.js (`CustomLayerInterface`)
- API Route `/api/stcp/vehicles` (Porto Digital FIWARE + fallback)
- Lucide React
- Deploy pronto para Vercel
