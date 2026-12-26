# CraftLord

Pixel art igra sa avionima: solo protiv botova, kasnije i sa drugarima.

## Pokretanje

```
npm install
npm run dev
```

`npm test` proverava fiziku i botove, `npm run build` pravi verziju za Vercel (folder `dist`).

## Kontrole

| Taster | Radnja |
| --- | --- |
| A / D | skretanje |
| W / S | brže / sporije |
| Shift ili desni klik | drift |
| Space | boost (sa čekanjem) |
| E ili levi klik | pucanje (sa čekanjem) |
| C | kamera: prati avion / fiksna |
| T | panel za podešavanje fizike |
| P, M | pauza, zvuk |

## Pikseli

Jedan piksel sprajta je uvek jedan piksel igre, a jedan piksel igre je uvek ceo broj piksela ekrana. Zato sprajtove crtaj u veličini 1:1 (avion oko 27×25, kuća oko 19×17, drvo oko 17×18).

## Gde je šta

- `src/sim/config.ts`: svi brojevi za fiziku
- `src/sim/sim.ts`: pravila igre, bez grafike (isti kod može na server za multiplayer)
- `src/sim/bot.ts`: botovi; pritiskaju iste komande kao igrač
- `src/render/sprites.ts`: privremeni sprajtovi, avion u slojevima i text mode znakovi
- `src/render/map.ts`: privremena mapa
- `src/render/scene.ts`: kamera i crtanje
