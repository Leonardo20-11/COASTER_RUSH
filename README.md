# COASTER RUSH — Alpine Edition 🏔️

Endless runner 3D in prima persona su una rotaia da montagne russe, ambientato in un paesaggio alpino. Il progetto conserva personaggio, ostacoli procedurali, monete, record, mappe, audio, controlli touch e integrazione CrazyGames.

## Migliorie grafiche
- Catene montuose procedurali a più profondità, con profili irregolari e cime innevate.
- Foreste di conifere, rocce e terreno con texture procedurale multi-scala.
- Materiali PBR più naturali per rotaie e traversine, illuminazione ACES e bloom ridotto.
- Atmosfera naturale con foschia e palette alpina.

## Avvio locale
Avvia un server statico dalla cartella del progetto:

```bash
python -m http.server 8080
```

Apri `http://localhost:8080`. L'SDK CrazyGames non è disponibile in locale; il gioco usa il fallback locale.

## Pubblicazione
Comprimi tutto il contenuto della cartella con `index.html` nella root dello ZIP e caricalo su CrazyGames Developer Portal.


## Versione con file singoli
Tutti i file sono nella root del repository. I prefissi nei nomi (js__, css__, vendor__) sostituiscono le cartelle originali; gli import e i percorsi sono stati aggiornati per questa struttura piatta.

## Novita grafiche (v3)
- Binari rifatti come montagna russa in legno: assi con fessure, rotaie tubolari in acciaio, parapetto rosso, tralicci di sostegno, tratteggio corsie.
- Ostacoli nuovi: barriere a strisce con lampeggianti, portale "ABBASSATI", vagoni con scaletta e fanali, cartelli di avviso con pittogrammi.
- Cielo riflesso sui metalli, ombre nitide che seguono il giocatore, antialiasing attivo, portale di partenza.
- Pulsanti a schermo (anche con il mouse) durante la partita: sinistra/destra, salta, abbassati.
