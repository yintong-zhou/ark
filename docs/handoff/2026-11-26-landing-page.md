---
type: handoff
date: 2026-11-26
status: in corso
seq: 1
prev: null
tags: [ark, landing, vercel, react, motion, brand]
---

# Handoff - Landing page pubblica di Ark

Branch `feat/landing-page`, creato da `main` (non da `feat/agent-activity`), 1 commit: `24cb10c`. Mai pushato, nessuna PR.

## Obiettivo

Un sito pubblico di presentazione del prodotto, in `landing/`, da pubblicare su Vercel (stack React). Deve seguire grafica e colori di `brand-guidelines.md` e usare `motion` per transizioni ed effetti. Il sito serve a far capire Ark (agenti che lavorano insieme, in locale, sulle proprie sottoscrizioni) e a portare chi legge sul repository.

## A che punto siamo

Funziona e verificato: `landing` passa `npm run typecheck` e `npm run build`; vista in Chrome a 1440, 768, 390 e 360px senza scroll orizzontale; il click sulle risposte rapide dell'hero funziona.

Sezioni (tutte in `landing/src/sections/`): Header, Hero con `ThreadDemo` (copia scriptata di un thread di Ark, parte una volta quando entra nello schermo), Usage (barre che si riempiono, cifre d'esempio), Threads (diagramma a linea che si disegna), Control (card di approvazione cliccabile), Tools (tab Files/Terminal/Git/Browser), Install (build da sorgente con copia comandi), Footer.

Non ancora fatto: nessun deploy, nessun push, nessuna PR, nessuna immagine Open Graph, nessun test automatico per la landing (solo typecheck e build).

## Cosa abbiamo provato che NON ha funzionato

- **Screenshot con `chrome --headless --virtual-time-budget`**: le animazioni di `motion` restano congelate a metà (messaggi del thread a opacity 0, pallini assenti). Non è un bug della pagina: il tempo virtuale non fa avanzare bene il loop di animazione. Per vedere la sequenza reale serve tempo reale: lo script CDP `shot.mjs` (Node + WebSocket, porta 9333) nello scratchpad della sessione, che apre Chrome, scorre fino all'hero, aspetta 7 secondi e fa lo screenshot. Il file non è nel repo.
- **Preview su porta 4173**: era già occupata da un altro progetto (iLoveStock), e `curl` rispondeva 200 con un altro sito. Usare `--strictPort` e controllare il `<title>` della risposta prima di fidarsi di uno screenshot.
- **`gh` non è installato** su questa macchina: per sapere se il repo è pubblico e se ha release ho usato `curl` sull'API di GitHub.

## Problemi incontrati e come li abbiamo risolti

- **Nodi del diagramma Threads allargati a pillole su desktop**: il `li` era `md:block` con il cerchio `w-auto`. Corretto con `md:flex-col md:items-center` e cerchio `min-w-10`.
- **Pallini di presenza invisibili nel pannello Team**: `motion.span` è inline e `size-2` non si applica. Corretto con `block`.
- **Viewport mobile allargato a 453px**: le griglie a una colonna crescevano con il contenuto con scroll (`overflow-x-auto` della barra dei tab, `pre` dei comandi). Corretto con `grid-cols-1` e `min-w-0` sui figli in Tools, Install, Usage e Control.
- **Nome thread troncato nella sidebar** accanto alla pillola "Your turn": rinominato da `fix-checkout-total` a `fix-cart-total` e pillola `shrink-0 whitespace-nowrap`.

## Decisioni prese

- **Cartella separata `landing/` con package e lockfile propri**, scartata l'idea di un workspace o di import dal codice dell'app. Motivo: su Vercel con Root Directory `landing` installa solo da lì, e non deve vedere `node_modules` della radice.
- **Pulsante principale = "View on GitHub", non "Download"**. Scartato `releases/latest` perché il repo è pubblico ma non ha release (l'API risponde 404). Quando esisterà un installer, cambiare `landing/src/content.ts` e il testo di `Install.tsx`.
- **Hero costruita in codice, non con screenshot**: nel repo non ci sono screenshot del prodotto, e le linee guida chiedono UI reale. Scartati mockup astratti.
- **`faces.tsx` copiato** da `src/renderer/components/faces.tsx` (letto da `main`), non importato: la landing non deve dipendere da file fuori dalla sua cartella. Da tenere allineato a mano.
- **Niente `vercel.json`**: per una pagina statica Vite basta Root Directory = `landing`.
- **Solo tono scuro**, nessuna sezione chiara, nessun gradiente, nessun rumore (richiesto dalle linee guida). Il testo sull'accent è `#0E1013`. Il focus visibile è in Light neutral, non in accent.
- **Copy conservativo**: solo ciò che dice il README (Windows, Claude Code e Codex eseguono, OpenCode solo rilevato). Niente promesse su checkpoint, memoria condivisa o chiavi API. Le cifre di Usage sono dichiarate "Example figures".
- **Solo trattino (-) nei testi**, mai il trattino lungo, come da regole del progetto.

## File toccati

- `landing/` (nuovo, 29 file): `package.json` e lockfile, `vite.config.ts`, `tsconfig.json`, `index.html`, `README.md`, `public/{logo,icon}.png`, `src/{main,App,index.css,motion,content,cn,Icon,Avatar,Section,faces}` e `src/sections/*.tsx`. I token del brand sono in `src/index.css` (`@theme`).
- `eslint.config.js`: aggiunto `landing/**` agli ignores, altrimenti `npm run lint` della radice linta il sito con la config di Electron.
- `CLAUDE.md`: una riga nel Layout su `landing/`.

## Dove vogliamo andare

1. Decidere se pubblicare: collegare il repo a Vercel con Root Directory `landing` e controllare la preview reale (font, immagini, comportamento mobile).
2. Se si vuole un link di download vero: pubblicare una release con l'installer e aggiornare `content.ts` e la sezione Install.
3. Poi, a scelta: immagine Open Graph (`og:image`), dominio, eventuale pagina di privacy se si aggiungono statistiche. Nessuna di queste è iniziata.

## Da sapere prima di toccare qualcosa

- I test della radice (`npm test`) hanno 19 falli su 1066 in 2 file: sono timeout su operazioni Git e su `listDir` (5 s su stage/unstage, 53 s su `listDir`). Non c'entrano con la landing (nessun file in `src/` toccato), ma non ho verificato se falliscano anche su `main`: controllare prima di dare la colpa a questo branch.
- `npm run lint` e `npm run typecheck` della radice non vedono `landing/`: i suoi controlli sono `cd landing && npm run typecheck && npm run build`.
- Le animazioni sono guidate da `useInView` e timer: in uno screenshot headless con tempo virtuale sembrano rotte, ma non lo sono (vedi sopra).
- Il file di handoff è l'unica cosa non committata sul branch.
