# Tacco e Punta

Calcio da tavolo a turni, sempre a bocce ferme. È una pagina web installabile, senza server: la partita vive in un gruppo Telegram.

## Regole
Ispirate alle [regole FISTF](https://fistf.com/wp-content/uploads/2020/02/FISTF-Rules-V.-5.2.pdf) del calcio da tavolo, adattate al gioco a distanza.
- **Comandi:** tocca una pedina, trascina sul campo per la direzione, poi scorri la barra per la forza e rilascia.
- **Azione:** si continua finché si tiene la palla, per 6 colpi al massimo e 3 di fila con la stessa pedina. La prima palla mancata è una mossa libera.
- **Palla persa** se la para il portiere avversario, se la si manca, per fallo (avversario toccato prima della palla) o tiro da lontano.
- **Difesa:** a fine azione chi ha perso palla ha 2 mosse, senza toccare nulla.
- **Portiere automatico:** riflessi e area di parata, da 1 a 5, si decidono con un allenamento di 5 tiri prima della partita. Nessuna casualità.
- **Gol:** valido solo se, prima del tiro, la palla era tutta nella zona tiro (la fascia gialla davanti alla porta avversaria). La pedina può partire da qualsiasi punto.
- **Durata:** due tempi da 5 azioni a testa, vittoria immediata a 3 gol; in parità un'altra azione a testa, poi 3 tiri finali per uno.
- Prima di ogni partita i due scelgono formazione e colore; i colori uguali o troppo simili sono bloccati.

Le partite iniziate con le regole precedenti finiscono con quelle.

La guida completa si apre nel gioco con il pulsante (i). Fisica e portiere sono in `docs/physics.js`, azioni e tempi in `docs/state.js`, l'allenamento in `docs/training.js`.

## Pubblicazione su GitHub Pages
1. Crea un repository **pubblico** e carica questi file.
2. Nel repository: **Settings → Pages → Deploy from a branch**, ramo `main`, cartella `/docs`, **Save**.
3. Dopo qualche minuto il gioco è su `https://NOME.github.io/REPOSITORY/`.

## Prima partita
1. Apri la pagina e segui **Crea una nuova partita**: token di @BotFather, gruppo, nomi, formazione e colore.
2. A fine turno il bot scrive nel gruppo a chi tocca, con un solo pulsante: quello di chi deve giocare.
   Il pallone ⚽ nel messaggio fissato apre il campo in sola visione.
3. Per installarla: menu del browser → **Aggiungi a schermata Home**. Se l'app non mostra la partita, incolla il link del tuo pulsante.

Ogni gruppo ospita una partita alla volta. Non togliere il messaggio fissato: contiene la partita.

## Sicurezza
Il token del bot non è nel codice: sta nei link del gruppo e nel browser di chi gioca. Chi è nel gruppo può vederlo, quindi usa un bot dedicato e non inoltrare i messaggi. Per annullarlo: @BotFather → `/revoke`.

## Prove
Per provare da soli, giocando per entrambe le squadre: **Prova da solo** nella schermata iniziale, oppure l'indirizzo della pagina seguito da `#prova`.

`npm test` esegue i test; `npm run dev` avvia il gioco in locale con un Telegram simulato.
