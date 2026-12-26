# CraftLord

Pixel art igra sa avionima: solo protiv botova, kasnije i sa drugarima.

## Pokretanje

```
npm install
npm run dev
```

`npm test` proverava fiziku, botove i da li bolji igrač stvarno pobeđuje, `npm run build` pravi verziju za Vercel (folder `dist`).

## Igra

Partija traje 3 minuta, a pobeđuje ko ima najviše poena.

- Obaranje 100, pomoć 40, cepelin 300. Svako obaranje bez pada diže vrednost sledećeg za 25%, najviše do x3.
- Metak iz blizine pravi veću štetu, a pogodak u rep još 50% veću. Sudar šteti obojici.
- Puške se greju. Hlade se samo dok ne držiš okidač.
- Kočnica (S) pravi mnogo oštriju krivinu.
- Drift pušten u zlatnom delu trake je savršen: jači udar, pola drifta nazad i hladnije puške.
- Okret (Q) traje 0,4 s i meci te tada promaše.
- Crveni krstić pokazuje gde da pucaš da bi metak i avion stigli zajedno.
- Drift troši traku koja se puni samo kad pustiš Shift.
- Baloni nose sanduke: trojka, rafal, rakete, popravka.

## Kontrole

| Taster | Radnja |
| --- | --- |
| A / D | skretanje |
| W / S | gas / kočnica |
| Shift ili desni klik | drift: brz okret, kad pustiš dobijaš ubrzanje |
| Q ili srednji klik | okret, meci te promaše (sa čekanjem) |
| Space | boost (sa čekanjem) |
| E ili levi klik | pucanje (sa čekanjem) |
| V | izgled: čist 2D / pixel / low poly / 3D HD |
| C | kamera: prati avion / fiksna (ne važi za čist 2D) |
| T | panel za podešavanje fizike |
| P, M | pauza, zvuk |

## Tileset

`src/art/tileset.png` je slika 512x288, pločice su 32x32, po 16 u redu. Nacrtaj preko nje i igra je odmah koristi.

| Red | Šta je |
| --- | --- |
| 0 | trava, 16 varijanti, bez providnosti |
| 1 | suva livada |
| 2 | tlo šume |
| 3 | put |
| 4, 5, 6 | njive: žito, strnjika, kupus |
| 7 | voda |
| 8 | most, 3 pločice široko |

U redovima 1 do 7 kolona kaže koji su uglovi pločice pokriveni: 1 gore levo, 2 gore desno, 4 dole levo, 8 dole desno, sabrano. Kolona 15 je cela pločica, kolona 0 je prazna, a ostalo je providno.

`python3 tools/make-tileset.py` vraća početni tileset. Raspored mape (reke, putevi, sela, njive) je na vrhu fajla `src/render/map.ts`.

## Gde je šta

- `src/sim/config.ts`: svi brojevi za fiziku i meč
- `src/sim/sim.ts`: pravila igre, bez grafike (isti kod može na server za multiplayer)
- `src/sim/bot.ts`: botovi; pritiskaju iste komande kao igrač
- `src/render/view.ts`: zajedničko za sve prikaze (kamera, efekti)
- `src/render/scene.ts`: pixel i čist 2D prikaz
- `src/render/poly.ts`: low poly prikaz i svi 3D modeli
- `src/render/hd/`: 3D HD prikaz
  - `hd.ts` prikaz i kamera, `kit.ts` svetlo, `land.ts` teren i voda, `green.ts` šume, `village.ts` zgrade
  - `models.ts` avioni i cepelin, `clouds.ts` zapreminski oblaci, `pilot.ts` 3D pilot na panelu, `effects.ts` eksplozije i dim, `hud.ts` HUD
  - `pace.ts` sam bira kvalitet prema brzini računara
- `src/render/sprites.ts`, `map.ts`: privremeni sprajtovi i slaganje mape od pločica

U pixel prikazima je jedan piksel sprajta uvek jedan piksel igre, zato crtaj 1:1 (avion oko 27×25).
