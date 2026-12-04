# E-Rechnung Viewer

Ein statischer, browserbasierter Viewer für XML-E-Rechnungen. Die ausgewählte Datei wird lokal im Browser verarbeitet; der Server nimmt keine Rechnung entgegen und leitet keine Daten weiter.

Unterstützt werden UBL `Invoice`, UBL `CreditNote` und CII-XML. Die dargestellte Rechnung kann über den Browser als PDF gedruckt werden.

Nicht enthalten sind eine fachliche oder schematische Rechnungsvalidierung sowie das Extrahieren von eingebettetem XML aus PDF-Dateien (z. B. ZUGFeRD/Factur-X).

## Lokal entwickeln

```sh
npm ci
npm test
docker compose up --build
```

Danach ist der Viewer unter `http://localhost:8090` erreichbar. Mit `PORT=9090 docker compose up --build` lässt sich der Host-Port ändern. Die CI verwendet das eingecheckte Lockfile mit `npm ci`.

## Container-Sicherheit

Der Container nutzt unprivilegiertes nginx auf Port 8080, ein schreibgeschütztes Root-Dateisystem, ein begrenztes `/tmp`-tmpfs, keine Linux-Capabilities und `no-new-privileges`. Die Content-Security-Policy erlaubt Skripte und Styles nur vom selben Origin sowie Verbindungen nur zum selben Origin (`connect-src 'self'`); externe Rechnungstransfers sind damit nicht vorgesehen.

## GitHub Container Registry

Der Workflow `.github/workflows/container.yml` testet bei Pull Requests gegen `main` und veröffentlicht bei Pushes auf `main` sowie bei `v*`-Tags ein Multi-Arch-Image für `linux/amd64` und `linux/arm64`:

`ghcr.io/sandavdesigns/e-rechnung-viewer:latest`

Voraussetzung ist, dass das Repository `sandavdesigns/e-rechnung-viewer` angelegt ist und GitHub Actions dort Pakete schreiben darf. GHCR-Pakete können privat sein; dann muss Portainer vor dem Pull eine Registry-Authentifizierung mit einem Token mit `read:packages` erhalten (bei privaten Repositories ggf. zusätzlich Zugriff auf das Repository). Für einen öffentlichen Pull muss die Paket-Sichtbarkeit in den GitHub-Package-Einstellungen auf öffentlich gesetzt werden.

## Portainer: Git-Stack

1. Sicherstellen, dass mindestens ein Image über den GitHub-Workflow gebaut wurde und die Registry-Sichtbarkeit bzw. Zugangsdaten passen.
2. In Portainer **Stacks** → **Add stack** → **Repository** wählen.
3. Repository-URL `https://github.com/sandavdesigns/e-rechnung-viewer.git`, Referenz `main` und Compose-Pfad `portainer-stack.yml` eintragen.
4. Unter **Environment variables** den Namen `PORT` mit dem gewünschten freien Port setzen, zum Beispiel `8181` (Standard ohne Angabe: `8090`).
5. Den Stack deployen. Danach `http://SERVER-IP:8181` aufrufen (bzw. den eingestellten Port verwenden).

Der Port kann später in den Stack-Umgebungsvariablen geändert werden. Anschließend den Stack erneut deployen. Intern bleibt der Container-Port immer `8080`.

Der Stack verwendet ausschließlich das veröffentlichte GHCR-Image. Für einen lokalen Clone ist hingegen `compose.yaml` gedacht; er baut das Image aus dem Arbeitsverzeichnis.

## Bedienung und Datenschutz

XML-Dateien auswählen oder auf die Fläche ziehen (maximal 20 Dateien, jeweils 10 MB). Bei mehreren Dateien über die Auswahl zwischen Rechnungen wechseln. **Drucken / PDF** öffnet den Druckdialog des Browsers; dort einen Drucker oder **Als PDF speichern** wählen. Bei Bedarf Browser-Kopf-/Fußzeilen ausschalten und A4 auswählen. **Schließen** entfernt die geöffneten Rechnungen aus der Ansicht.

Die Rechnungen bleiben im Arbeitsspeicher des Browsers. Es gibt keine Datenbank, keinen Rechnungsupload, keine Analyse-Dienste und keine externen Schriftarten. Nur die Auswahl des Farbschemas wird im Local Storage gespeichert. Die Schaltfläche **Beispiel ansehen** lädt eine mitgelieferte fiktive XML-Datei vom eigenen Server.

Die Anzeige übernimmt Beträge aus der XML-Datei, statt sie nachzurechnen. Fehlende Beträge werden nicht als null ergänzt. Nicht jedes optionale Feld aller XML-Profile wird visualisiert; die Original-XML bleibt maßgeblich. Eingebettete Anlagen werden nur als Metadaten angezeigt. Bitte Originaldateien selbst aufbewahren. Die Beispielrechnung ist kein Validierungsmuster.

## Architektur

`public/parser.js` erkennt UBL Invoice/CreditNote und CII anhand ihrer XML-Namensräume und erzeugt ein gemeinsames Datenmodell. `public/app.js` erstellt daraus sichere DOM-Texte. Das Drucklayout ist Teil von `public/styles.css`. In der Produktion sind weder Node noch Python nötig; nginx liefert nur statische Dateien aus. Die Gestaltung orientiert sich an den PDF Werkzeugen / MSG zu PDF.

Tests verwenden ausschließlich fiktive Rechnungsdaten. Der lokale Entwicklungsserver startet ohne Docker mit `npm start` auf Port 8090.

Portainer-Referenz: [Stack aus einem Git-Repository anlegen](https://docs.portainer.io/user/docker/stacks/add).

## Automatische Prüfungen

`npm test` prüft die Parser-Felder sowie fehlerhafte und gefährliche XML-Dateien. Die GitHub-Actions-Pipeline startet zusätzlich den Container mit der Portainer-Sicherheitskonfiguration und prüft mit Chromium Dateiauswahl, CII/Gutschriften, Dokumentwechsel, sichere Textausgabe, Mobilansicht und den PDF-Druck kurzer und langer Rechnungen. Test-PDFs und ein Screenshot werden als kurzlebiges Workflow-Artefakt gespeichert.
