# Repo-dashboard

Laat van al je GitHub-repositories de weergaven, clones, downloads en mislukte controles op één pagina zien. GitHub bewaart bezoekcijfers maar [14 dagen](https://docs.github.com/en/rest/metrics/traffic). Dit programma haalt ze elke dag op en bewaart ze.

De cijfers worden versleuteld opgeslagen. De namen van je privérepositories zijn dus niet te lezen, ook als deze repository openbaar is.

*English: one page with views, clones, downloads and failed checks for all your repositories. Runs daily on GitHub Actions and stores the history encrypted. The page has an English button.*

## Instellen

1. Maak een [token met alleen leesrechten](https://github.com/settings/personal-access-tokens/new?name=repo-dashboard&expires_in=366&administration=read&actions=read&contents=read). Kies bij *Repository access* voor *All repositories*. Nodig zijn `Administration`, `Actions` en `Contents`, alle drie *Read-only*.
2. Bedenk een lang wachtwoord (minstens 16 tekens) en bewaar het in je wachtwoordbeheerder. Een vergeten wachtwoord is niet te herstellen.
3. Zet beide bij *Settings → Secrets and variables → Actions* als `DASHBOARD_TOKEN` en `DASHBOARD_PASSWORD`.
4. Start bij *Actions* één keer *Cijfers ophalen*. Daarna gaat het elke dag vanzelf.
5. Kies bij *Settings → Pages* voor *Deploy from a branch*, `main`, `/ (root)`. Je dashboard staat dan op `https://<naam>.github.io/<repository>/`.

Verloopt je token, dan mislukt de run en stuurt GitHub je een mail. Maak dan binnen 14 dagen een nieuw token, anders ontstaat er een gat in de bezoekcijfers.

## Waar je op moet letten

- Weergaven gelden voor de pagina op github.com. Bezoek aan een website op github.io telt GitHub niet mee.
- Clones komen ook van robots en van Actions.
- Van downloads geeft GitHub alleen het totaal. Downloads per dag zijn er dus pas vanaf de dag na de eerste meting. Bestanden voor updatecontroles en checksums (zoals `.yml` en `.sig`) tellen niet mee.
- Een controle telt als mislukt als de laatste run op de standaardbranch, een release of een versietag mislukte. Pull requests en geannuleerde runs tellen niet mee.
- *Niet gestart door GitHub* betekent dat de job geen enkele stap uitvoerde. Meestal is dan de limiet voor Actions bereikt. Dat zegt niets over je code.
- Het versleutelde bestand is voor iedereen te downloaden. Een zwak wachtwoord is daardoor te raden.

## Privé gebruiken

In een privérepository mag je `DASHBOARD_PASSWORD` weglaten. De cijfers staan dan leesbaar in `data/history.json`. Pages werkt op een gratis account niet voor privérepositories, dus maak het dashboard dan met `node build.js` en open `dist/Repo-dashboard.html`. Actions in privérepositories tellen mee voor je maandlimiet.

## Voor ontwikkelaars

Node 22, geen dependencies. `collect.js` haalt de cijfers op, `history.js` rekent, `crypt.js` versleutelt en `app.js` tekent de pagina.

```
node --test       # tests, met een nagemaakte GitHub
node build.js     # pagina met leesbare cijfers in één bestand; niet delen
```
