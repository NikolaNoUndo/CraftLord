# CraftLord

3D igra sa avionima u pregledaču: solo protiv botova ili sa drugarima preko koda.

## Pokretanje

```
npm install
npm run dev
```

`npm test` proverava fiziku, botove i da li bolji igrač stvarno pobeđuje, `npm run build` pravi verziju za Vercel (folder `dist`).

## Igra

Partija traje 3 minuta, a pobeđuje ko ima najviše poena.

- Obaranje 100, pomoć 40, cepelin 300. Svako obaranje bez pada diže vrednost sledećeg za 25%, najviše do x3. Ko obori cepelin dobija i pun život i 15 sekundi duplo jače metke.
- Metak iz blizine pravi veću štetu, a pogodak u rep još 50% veću. Sudar šteti obojici.
- Puške se greju. Hlade se samo dok ne držiš okidač.
- Kočnica (S) pravi mnogo oštriju krivinu.
- Drift pušten u zlatnom delu trake je savršen: jači udar, pola drifta nazad i hladnije puške.
- Okret (Q) traje 0,4 s i meci te tada promaše.
- Crveni krstić pokazuje gde da pucaš da bi metak i avion stigli zajedno.
- Kad se nađeš blizu iza protivnika, avion se nakači na njega: prati deo njegovog skretanja i usklađuje brzinu (ako ne držiš W ili S). Okvir oko mete je tada plav. Nišaniš i dalje sam, a okret (Q) otresa onoga ko te juri.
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
| C | kamera: prati avion / fiksna |
| T | panel za podešavanje fizike |
| P, M | pauza, zvuk |

## Partija sa drugarima

Jedan klikne **Napravi partiju** i pošalje kod od 4 znaka, ostali ga upišu i kliknu **Uđi**. Može i dok partija traje: igrač preuzima avion nekog bota. Ima mesta za 8.

- Domaćin vodi partiju na svom računaru (`src/net/match.ts`), a gostu njegov računar predviđa let, pa avion sluša odmah. Ko je pogođen odlučuje samo domaćin.
- Domaćin šalje oko 5 KB u sekundi svakom gostu, 20 puta u sekundi, a gost manje od 1 KB. Izgubljeni paketi se ne šalju ponovo, jer novi već stiže.
- Na sajtu se pregledači povezuju direktno (WebRTC). Da se pronađu, koristi se besplatni javni PeerJS server. Za svoj server: `VITE_MEETING_POINT=https://adresa/` pri pravljenju.
- Unutar claude.ai igra koristi kanal stranice (`room`), pa svi moraju da budu prijavljeni i da imaju pristup artefaktu.

## Kvalitet slike

U Podešavanjima je Grafika: **Auto** meri računar i sam bira, **Oštro** uvek crta svaki piksel, **Brzo** štedi sve što može. Nivoi su u `src/render/pace.ts`. Prvi nivo se pogađa po imenu grafičke kartice, a posle se meri prava brzina.

## Gde je šta

- `src/sim/config.ts`: svi brojevi za fiziku i meč
- `src/sim/sim.ts`: pravila igre, bez grafike (isti kod može na server za multiplayer)
- `src/sim/bot.ts`: botovi; pritiskaju iste komande kao igrač
- `src/render/`: crtanje
- `src/render/monuments.ts`: bronzani trubač na trgu i tabla za Viču. Figuru pravi `tools/statue.py`, koji upisuje `src/art/trumpeter.ts`
  - `hd.ts` prikaz i kamera, `view.ts` praćenje aviona, `kit.ts` svetlo, `land.ts` teren i voda, `green.ts` šume, `village.ts` zgrade
  - `models.ts` avioni i cepelin, `clouds.ts` zapreminski oblaci, `effects.ts` eksplozije i dim, `hud.ts` HUD
  - `map.ts` raspored mape (reka, putevi, sela, njive su na vrhu fajla), `pace.ts` kvalitet prema brzini računara
- `src/net/`: partija preko mreže. `link.ts` veza, `match.ts` domaćin i gost, `pack.ts` pakovanje stanja
- `test/net.test.ts`: partija preko dobre i loše mreže
- `test/human.ts`: „igrač sa tastaturom” koji kasni i greši kao čovek; njime se proverava da li jurnjava ima smisla

Stari izgledi (čist 2D, pixel, low poly) su u istoriji, na oznaci `stari-izgledi`.
