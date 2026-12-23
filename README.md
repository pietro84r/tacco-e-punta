# Tacco e Punta

Calcio da tavolo a turni, sempre a bocce ferme. È una pagina web installabile, senza server: la partita vive in un gruppo Telegram.

## Regole
- Trascina indietro una tua pedina, come una fionda, e rilascia. Per annullare, torna vicino al punto di partenza.
- **Colpi per turno**, secondo la posizione della palla: 3 nella propria metà campo, 2 fino alla linea dei 3/4, 1 oltre. Si possono usare anche senza toccare la palla.
- Il portiere si muove a mano, come tutti gli altri.
- **Fallo:** se tocchi un avversario prima della palla, il colpo è annullato e il turno finisce.
- **Gol:** valido solo se, prima del tiro, la palla era già oltre la linea dei 3/4.
- I bordi fanno da sponda. Vince chi arriva a 3 gol.
- Prima di ogni partita i due scelgono formazione e colore; i colori uguali o troppo simili sono bloccati.

La guida completa si apre nel gioco con il pulsante (i). Regole e formazioni sono in `docs/physics.js`.

## Pubblicazione su GitHub Pages
1. Crea un repository **pubblico** e carica questi file.
2. Nel repository: **Settings → Pages → Deploy from a branch**, ramo `main`, cartella `/docs`, **Save**.
3. Dopo qualche minuto il gioco è su `https://NOME.github.io/REPOSITORY/`.

## Prima partita
1. Apri la pagina e segui **Crea una nuova partita**: token di @BotFather, gruppo, nomi, formazione e colore.
2. Nel gruppo ognuno tocca una volta **🔔 Sono NOME** e poi **Avvia**. Da lì in poi il bot manda il pulsante in privato solo a chi è di turno e nel gruppo scrive solo il testo.
   Chi non l'ha ancora fatto continua a trovare il suo pulsante nel gruppo.
   Il pallone ⚽ nel messaggio fissato apre il campo in sola visione.
3. Per installarla: menu del browser → **Aggiungi a schermata Home**. Se l'app non mostra la partita, incolla il link del tuo pulsante.

Ogni gruppo ospita una partita alla volta. Non togliere il messaggio fissato: contiene la partita.

## Sicurezza
Il token del bot non è nel codice: sta nei link del gruppo e nel browser di chi gioca. Chi è nel gruppo può vederlo, quindi usa un bot dedicato e non inoltrare i messaggi. Per annullarlo: @BotFather → `/revoke`.

## Prove
`npm test` esegue i test; `npm run dev` avvia il gioco in locale con un Telegram simulato.
