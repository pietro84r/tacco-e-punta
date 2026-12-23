# Calcio in punta di dito

Gioco a turni: un colpo a testa, sempre a bocce ferme. È una pagina web installabile, senza server: la partita vive in un gruppo Telegram.

## Regole
- Trascina indietro una tua pedina, come una fionda, e rilascia. Per annullare, torna vicino al punto di partenza.
- Il portiere si muove a mano, come tutti gli altri.
- **Fallo:** se tocchi un avversario prima della palla, il colpo è annullato e tocca all'altro.
- **Gol:** valido solo se la palla era già oltre la linea tratteggiata avversaria.
- I bordi fanno da sponda. Vince chi arriva a 3 gol (`WIN` in `docs/physics.js`).

## Pubblicazione su GitHub Pages
1. Crea un repository **pubblico** e carica questi file.
2. Nel repository: **Settings → Pages → Deploy from a branch**, ramo `main`, cartella `/docs`, **Save**.
3. Dopo qualche minuto il gioco è su `https://NOME.github.io/REPOSITORY/`.

## Prima partita
1. Apri la pagina e segui **Crea una nuova partita**: token di @BotFather, gruppo, nomi.
2. Nel gruppo ognuno tocca una volta **🔔 Sono NOME** e poi **Avvia**. Da lì in poi il bot manda il pulsante in privato solo a chi è di turno e nel gruppo scrive solo il testo.
   Chi non l'ha ancora fatto continua a trovare il suo pulsante nel gruppo.
   Il pallone ⚽ nel messaggio fissato apre il campo in sola visione.
3. Per installarla: menu del browser → **Aggiungi a schermata Home**. Se l'app non mostra la partita, incolla il link del tuo pulsante.

Ogni gruppo ospita una partita alla volta. Non togliere il messaggio fissato: contiene la partita.

## Sicurezza
Il token del bot non è nel codice: sta nei link del gruppo e nel browser di chi gioca. Chi è nel gruppo può vederlo, quindi usa un bot dedicato e non inoltrare i messaggi. Per annullarlo: @BotFather → `/revoke`.

## Prove
`npm test` esegue i test; `npm run dev` avvia il gioco in locale con un Telegram simulato.
