# CraftLord

Pixel art igra sa avionima: solo protiv botova, kasnije i sa drugarima.

## Pokretanje

```
npm install
npm run dev
```

`npm test` proverava fiziku i botove, `npm run build` pravi verziju za Vercel (folder `dist`).

## Igra

Meč traje 3 minuta ili dok neko ne skupi 15 poena. Obaranje je 1 poen, cepelin 3. Baloni nose sanduke: trojka, rafal, rakete, popravka.

## Kontrole

| Taster | Radnja |
| --- | --- |
| A / D | skretanje |
| W / S | gas / kočnica |
| Shift ili desni klik | drift: brz okret, kad pustiš dobijaš ubrzanje |
| Space | boost (sa čekanjem) |
| E ili levi klik | pucanje (sa čekanjem) |
| V | izgled: low poly / pixel / čist 2D |
| C | kamera: prati avion / fiksna |
| T | panel za podešavanje fizike |
| P, M | pauza, zvuk |

## Gde je šta

- `src/sim/config.ts`: svi brojevi za fiziku i meč
- `src/sim/sim.ts`: pravila igre, bez grafike (isti kod može na server za multiplayer)
- `src/sim/bot.ts`: botovi; pritiskaju iste komande kao igrač
- `src/render/view.ts`: zajedničko za sve prikaze (kamera, efekti)
- `src/render/scene.ts`: pixel i čist 2D prikaz
- `src/render/poly.ts`: low poly prikaz i svi 3D modeli
- `src/render/sprites.ts`, `map.ts`: privremeni sprajtovi i mapa

U pixel prikazima je jedan piksel sprajta uvek jedan piksel igre, zato crtaj 1:1 (avion oko 27×25).
