# Metro do Porto — Live

Aplicação web interativa e mobile-first inspirada no `metropolitano.pt`, dedicada à rede do **Metro do Porto** (Linhas **A, B, C, D, E e F**), com simulação dinâmica contínua das composições ao longo do traçado real de cada linha.

## Funcionalidades

- **Mapa escuro interativo** com MapLibre GL JS e tiles CartoDB Dark Matter.
- **Movimento dinâmico contínuo** via `requestAnimationFrame` com interpolação ao longo da polilinha real de cada linha, direção (bearing) e paragem realista (~18s) nas estações.
- **Linhas A–F** com cores oficiais e filtros rápidos otimizados para polegar no telemóvel.
- **Pesquisa de estações** sem sensibilidade a acentos com *flyTo* suave e abertura automática do painel de tempos de espera.
- **Painéis responsivos:** sidebar translúcida no desktop e *bottom sheet* deslizável no mobile.
- **Tempo real contínuo** sincronizado com o relógio local, área navegável limitada à rede do Metro do Porto e botão **Centrar no Porto**.
- **Preparado para GTFS oficial** através de script Node.js incluído.

## Correr localmente

```bash
npm install
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000).

## Importar dados GTFS oficiais da Metro do Porto

O projeto inclui um dataset mock realista em `src/data/` pronto a funcionar. Para o substituir pelos horários e traçados GTFS oficiais:

1. Descarrega o ficheiro ZIP GTFS oficial da **Metro do Porto** no portal de dados abertos:
   - [dados.gov.pt](https://dados.gov.pt/) (pesquisar por *"Metro do Porto GTFS"*)
   - ou no portal de dados abertos do Porto / Metro do Porto.
2. Extrai os ficheiros `stops.txt`, `routes.txt`, `shapes.txt`, `trips.txt` e `stop_times.txt` para a pasta `/gtfs-input/` na raiz do projeto (esta pasta está no `.gitignore`).
3. Corre o conversor:

```bash
npm run parse-gtfs
```

O script gera automaticamente os ficheiros otimizados:
- `src/data/stations.json`
- `src/data/lines.json`
- `src/data/schedules.json`

## Stack

- Next.js (App Router) + TypeScript + Tailwind CSS
- MapLibre GL JS
- Lucide React
- Deploy pronto para Vercel (free tier)
