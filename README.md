# STURMFALL – 2D Battle Royale im Browser

100 Spieler pro Runde, eine Insel, ein Sieger. Eine Runde dauert etwa 8 bis 10 Minuten.

## Starten
Voraussetzung: Node.js 18 oder neuer. Es werden keine Pakete installiert.

    cd sturmfall
    npm start

Dann `http://localhost:3000` öffnen. Mitspieler im selben WLAN nutzen die angezeigte Netzwerk-Adresse.
Für Spieler im Internet muss der Server auf einem öffentlich erreichbaren Rechner laufen (z. B. VPS, Render, Railway, Fly.io). Der Port wird über `PORT` gesetzt.

## Einstellungen (Umgebungsvariablen)
- `PORT` (3000) – Port des Servers
- `LOBBY` (30) – Wartezeit in Sekunden, bis die Runde startet
- `BOTS=0` – nur echte Spieler, keine Bots
- `FILL` (100) – bis zu dieser Spielerzahl werden freie Plätze mit Bots gefüllt
- `MAX_MATCHES` (4) – gleichzeitige Runden

## Steuerung
WASD laufen, Shift sprinten, Maus zielen, Linksklick schießen oder schlagen, Rechtsklick Wand bauen (Z/X/C Holz/Stein/Metall), E aufheben oder Kiste öffnen, 1–5 Slots, Q Spitzhacke, R nachladen, G fallenlassen, M große Karte, Leertaste Absprung.

## Spielablauf
Der Flugbus überquert die Insel, alle springen ab, gleiten kurz und landen. Waffen, Munition und Heilung liegen in Häusern, in Truhen und auf dem Boden. Die Spitzhacke baut Bäume, Felsen und Wände ab und liefert Material zum Bauen. Der Sturm schrumpft in 6 Phasen, Versorgungskisten fallen in den sicheren Kreis. Wer als Letzter lebt, gewinnt.

## Technik
Der Server ist maßgeblich (Bewegung, Schaden und Beute werden dort geprüft), der Client sagt nur die eigene Bewegung voraus. Kommunikation per WebSocket, 20 Snapshots pro Sekunde, jeder Spieler bekommt nur sein Sichtfeld.
