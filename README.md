# STURMFALL 3D – Battle Royale im Browser (PC und Handy)

100 Spieler pro Runde, eine Insel, ein Sieger. Eine Runde dauert etwa 8 bis 10 Minuten.

## Starten
Voraussetzung: Node.js 18 oder neuer. Es werden keine Pakete installiert.

    npm start

Dann `http://localhost:3000` öffnen. Im selben WLAN geht es auch mit der angezeigten Netzwerk-Adresse (auch vom Handy).
Für Spieler im Internet muss der Server öffentlich laufen (z. B. Render, siehe Anleitung im Chat). Der Port kommt aus `PORT`.

## Einstellungen (Umgebungsvariablen)
- `PORT` (3000), `LOBBY` (30 Sekunden Wartezeit), `BOTS=0` (nur echte Spieler), `FILL` (Bots füllen bis zu dieser Spielerzahl), `MAX_MATCHES` (4)

## Steuerung PC
WASD laufen, Shift sprinten, Maus umschauen (erster Klick fängt die Maus, Esc gibt sie frei), Linksklick schießen oder schlagen, E aufheben oder Kiste öffnen, 1–5 Slots, Q Spitzhacke, R nachladen, G fallenlassen, M Karte, Leertaste Absprung.

## Bauen
Mit der Spitzhacke Bäume, Felsen und Wände abbauen, das gibt Holz, Stein oder Metall.
B schaltet den Baumodus ein. 1 = Wand, 2 = Boden, 3 = Rampe, Klick setzt das Teil an der Stelle der blauen Vorschau (Rot = zu wenig Material). Z / X / C wählt das Material. Rechtsklick baut schnell eine Wand.
Mit Rampe und Boden baust du dich auf eine höhere Ebene. Wände blockieren nur Spieler auf ihrer Ebene, Schüsse ebenso.

## Steuerung Handy (Querformat)
Linker Daumen: Stick (ganz außen = Sprint). Rechter Daumen: umschauen. FEUER schießt, schlägt oder setzt ein Bauteil. BAU schaltet den Baumodus, unten die Bauteile antippen. E hebt auf, R lädt nach, SPRUNG am Anfang. Slots und Materialien lassen sich antippen, die Karte antippen vergrößert sie. Beim Schießen hilft eine leichte Zielhilfe.
Die Auflösung passt sich automatisch an, damit das Spiel flüssig bleibt.

## Technik
Server maßgeblich (Bewegung, Schaden, Beute, Bauen werden dort geprüft), Client sagt nur die eigene Bewegung voraus. WebSocket, 20 Snapshots pro Sekunde, jeder Spieler bekommt nur sein Sichtfeld. Die 3D-Grafik ist ein eigener WebGL-Renderer (gl3d.js), es werden keine Bibliotheken aus dem Internet geladen.
Dateien: server.js, match.js, world.js, bots.js, ws.js (Server), shared.js (gemeinsame Regeln), index.html, client.js, gl3d.js (Browser).
