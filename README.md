# StudiePad

Een plan voor wat je wilt kunnen. Je zet een doel neer, benoemt de eisen die
eronder hangen, en koppelt daar cursussen aan. Een achtergronddienst leest de
cursuspagina's op een vast ritme opnieuw en mailt je als de prijs, de datum of
de beschikbaarheid verandert. OpenAI zoekt nieuwe cursussen en denkt mee over
wat een doel eigenlijk vraagt.

## Wat er in zit

- Next.js 16 met de App Router, React 19 en TypeScript
- Postgres via Drizzle
- Eigen cookie-auth met scrypt, sessies in de database, geen externe dienst
- Huishoudens met uitnodigingen per e-mail, zodat je partner meekijkt
- Een tijdlijn in react-three-fiber, gevoed door je echte data
- OpenAI voor het zoeken van cursussen en voor strategie-advies bij een doel
- Een aparte worker die cursuspagina's bewaakt
- Resend voor uitnodigingen en meldingen

## Lokaal draaien

```bash
npm install
cp .env.example .env
```

Vul in `.env` minimaal `DATABASE_URL` in. Daarna:

```bash
npm run db:migrate && npm run db:seed && npm run dev
```

De seed maakt een huishouden `Bouwplan` met vier doelen, dertien eisen en negen
cursussen, plus een account. Inloggen doe je met `SEED_EMAIL` en `SEED_PASSWORD`
uit je `.env`. Verander dat wachtwoord na de eerste keer.

De worker draai je er in een tweede terminal naast:

```bash
npm run worker:dev
```

## Scripts

| Script | Wat het doet |
| --- | --- |
| `npm run dev` | Next in ontwikkelmodus op poort 3000 |
| `npm run build` | Productiebuild |
| `npm run start` | Productieserver |
| `npm run worker` | De bewakingsdienst |
| `npm run db:generate` | Nieuwe migratie uit `src/db/schema.ts` |
| `npm run db:migrate` | Migraties draaien |
| `npm run db:seed` | Voorbeelddata, `-- --force` om te overschrijven |
| `npm run typecheck` | `tsc --noEmit` |

## Instellingen

Alles staat in `.env.example` met uitleg erbij. De belangrijkste:

`DATABASE_URL` is verplicht. `ALLOW_SIGNUP` zet je op `false` zodra je eigen
account bestaat, dan komt niemand er nog bij zonder uitnodiging. Zonder
`OPENAI_API_KEY` blijven de AI-knoppen zichtbaar maar uitgeschakeld, en zonder
`RESEND_API_KEY` worden er geen mails verstuurd. Een uitnodiging geeft in dat
geval een link terug die je zelf doorstuurt. Op de pagina Instellingen zie je in
één oogopslag welke van de drie aan staan.

## Op Railway

Het project draait als twee services op één image. De webservice start met
`npm run start`, de bewaking met `npm run worker`. Beide hangen aan dezelfde
Postgres.

1. Maak een project en voeg Postgres toe.
2. Maak de webservice, koppel de repo of push met `railway up`, en zet
   `DATABASE_URL` op `${{Postgres.DATABASE_URL}}`.
3. Zet `OPENAI_API_KEY` en `RESEND_API_KEY` in het dashboard. Deze horen niet in
   de repo en niet in een commit.
4. Zet `APP_URL` op je domein, anders wijzen de links in mails naar localhost.
5. Maak een tweede service uit dezelfde repo met startcommando `npm run worker`
   en dezelfde `DATABASE_URL`. `railway.worker.json` staat klaar als config.
6. De migraties draaien automatisch voor elke deploy van de webservice, via
   `preDeployCommand` in `railway.json`.

Genereer een domein voor de webservice. De worker heeft er geen nodig, maar
draait wel een klein healthendpoint op `/health` zodat Railway ziet dat hij leeft.

## Hoe het in elkaar zit

```
src/
  app/
    (auth)/          inloggen, registreren, uitnodiging accepteren
    (app)/           cockpit, bronnen, instellingen
    actions/         server actions: plan, monitors, ai, auth
    api/health/      healthcheck voor Railway
  components/
    cockpit/         de startpagina en zijn modals
    scene/           de tijdlijn in react-three-fiber
    bronnen/         bewaakte pagina's, meldingen, zoeken
    settings/        personen en uitnodigingen
    modals/          alle formulieren
    ui/              knoppen, velden, modals, toasts
  db/                schema, migratieloper, seed
  lib/
    ai/              OpenAI: zoeken, strategie, pagina uitlezen
    auth.ts          wachtwoorden, sessies, de huidige gebruiker
    mail.ts          Resend en de mailsjablonen
    queries.ts       alles wat de pagina's uitlezen
    design.ts        kleuren, statuslabels, formatters
worker/              de bewakingsdienst
drizzle/             gegenereerde migraties
```

Het datamodel is `doel > eis > cursus`. Een eis is iets dat je moet kunnen. Een
cursus dekt een eis af via een koppeling die ook vastlegt wie hem volgt en in
welke staat dat staat, van optie tot afgerond. Cursussen hangen aan het
huishouden, niet aan een doel, dus dezelfde cursus kan meerdere eisen afdekken.

## Bewaking

De worker claimt elke minuut de monitors die aan de beurt zijn met
`FOR UPDATE SKIP LOCKED`, dus twee instanties pakken nooit dezelfde rij. Hij
haalt de pagina op, laat OpenAI de velden eruit halen (of gebruikt een simpele
tekstheuristiek als er geen key is), en hasht het resultaat. Is de hash gelijk
aan de vorige, dan gebeurt er verder niets. Anders komt er een snapshot bij,
wordt de cursus bijgewerkt en volgt er een melding als het verschil de moeite
waard is. Meldingen worden een paar minuten opgespaard, zodat een reeks
controles één mail oplevert in plaats van zes.

De fetcher weigert adressen die naar een privé of lokaal netwerk wijzen, ook na
een redirect, en houdt minstens drie seconden aan tussen twee verzoeken aan
dezelfde host.
