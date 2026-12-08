---
type: handoff
date: 2026-12-08
status: in corso (restyling applicato e verificato, non committato; restano punti aperti)
seq: 1
prev: nessuno
tags: [ui, brand, carbon, renderer]
---

## Obiettivo

Portare la UI di Ark alla nuova direzione visiva "Carbon" di `brand-guidelines.md` (aggiornata il 2026-12-08: dark "Carbon mono" e light "Carbon light", accent Signal `#C8F542`, Space Grotesk / Inter / JetBrains Mono, tutto piatto, un solo movimento). Riferimento: due screenshot dell'utente (dark e light, thread "Correggi un problema..." in progetto getstead). Il testo UI resta in inglese (`CLAUDE.md`) anche se gli screenshot sono in italiano.

## A che punto siamo

Applicato e verificato (typecheck, lint, 1174 test, build verdi; app lanciata in dev e confrontata a occhio con gli screenshot in dark e light):

- Token, font, raggi, utility piatte in `src/renderer/index.css`.
- Bottoni, campi, card, segmented control, Choice, tab del workspace.
- Header di pane con `StatusChip`; progresso a segmenti per fase (`Segments`); log di sistema unico e collassabile; phase card a colonne; pill del modello con contorno; reazioni con icona; mention in Signal ink.
- Presence: pallino Signal con pulse = al lavoro, pallino Warning = aspetta l'utente, anello vuoto = idle. Pallino Warning anche su righe sidebar e rail.
- Composer: bordo forte, anello Ground, tasto `@`, hint `ENTER ↵`.
- Status bar, TokenLine, ProgressRow in mono. Colori di title bar Electron, Monaco e xterm allineati (Monaco/xterm leggono i token CSS).
- Logo (`assets/logo.png`) e avatar con le facce animate (`faces.tsx` + `SlimeImage.tsx`) RIPRISTINATI su richiesta dell'utente: devono restare come prima.

Non committato. `git status`: ~34 file modificati, `EmojiPicker.tsx` eliminato, `package.json`/`package-lock.json` cambiati per i font.

## Cosa abbiamo provato che NON ha funzionato

- **SVG inline al posto del logo e monogrammi al posto delle facce**: scartato dall'utente ("usa sempre i logo e avatar che abbiamo"). Non riproporlo: le linee guida dicono "niente avatar illustrati", ma l'utente le ha sovrascritte su questo punto.
- **Python per editare file** (`python3` non esiste su questa macchina): usare `node -e` / script node o l'Edit tool.
- **`node -e` con regex contenenti `\/` dentro virgolette bash**: l'escape si perde. Per i test con regex usare l'Edit tool (es. `tests/renderer/cards.test.ts` ora usa `new RegExp` con `\\/`).
- **`/tmp` in Git Bash non coincide con `/tmp` di node su Windows** (`D:\tmp`): per file temporanei usare la scratchpad o percorsi relativi.
- **Un `sed -i` su tutto `src/renderer`** ha fatto comparire ~90 file come "modificati" finché l'indice non si è rinfrescato (`autocrlf=true`); dopo `git status` ripulito restano solo i 34 realmente cambiati.

## Problemi incontrati e come li abbiamo risolti

- Test che asseriscono testo/ordine UI: `tests/renderer/cards.test.ts` (PhaseCard ora a colonne, label sopra valore) e `tests/renderer/permission-select.test.ts` (emoji sostituito da "Mention an agent", serve `team: ['dev']` nel thread di test perché il tasto `@` compare solo se ci sono mention).
- Testo su riempimento Signal: nel light `primary` è quasi bianco, quindi `bg-accent text-primary` era illeggibile. Ora `text-on-accent` (`#0D0E10`) ovunque (CTA, CTA_ICON, GitView).
- `section` + `font-body font-normal` annullavano il mono: rimossi gli override (SideLabel, TeamPanel).
- Rail.tsx: dopo il ripristino del logo erano spariti/duplicati `TILE`, `tone`, `Lit`; sistemato.

## Decisioni prese

- **Mappatura dei token senza rinominare**: `primary`=Rail, `content`/`sidebar`=Ground, `secondary`=testo Primary, `neutral-light`=Body, `muted`, `divider`=Hairline. Aggiunti `surface`, `selected`, `track`, `border`, `border-strong`, `text-2`, `decor`, `accent-ink`, `on-accent`, `warning`, `warning-text`. Scartato rinominare tutto (centinaia di usi).
- **`--spacing: 8px` invariato** (tutte le `size-4`/`w-8` ne dipendono).
- **Accent diviso**: `accent` = riempimento, `accent-ink` = testo/segni sottili (Signal in dark, `#4C5F14` in light).
- **Segmento selezionato** = utility `segment-key` (Selected tab in dark; chiave bianca con anello e ombra corta in light); `control-raised` ora è solo il fill Raised.
- **Emoji picker rimosso** dal composer e sostituito da `@` (le linee guida mostrano solo attach, @, accesso, hint, Send). `EmojiPicker.tsx` eliminato. Alternativa scartata: tenerlo. L'utente NON ha ancora risposto se lo rivuole.
- **Reazioni**: il valore salvato resta l'emoji `'👍'/'👎'` (dato), il rendering è con icone lucide (`good`/`bad`).
- **Testi UI in inglese**: `ENTER`, `System log`, `Live`, `In progress`.

## File toccati

- `src/renderer/index.css` — nuovi token dark/light, utility piatte, `segment-key`, `mono`, `section` mono uppercase, pulse-ring, slime-idle ripristinato.
- `src/renderer/main.tsx`, `package.json`, `package-lock.json` — font: via Outfit/Hanken, dentro Inter, Space Grotesk, JetBrains Mono.
- `src/renderer/components/ui.ts` — BUTTON/CTA/FIELD piatti.
- `Avatar.tsx` — monogramma (fallback), facce e custom image con anello Signal se `live`.
- `Page.tsx` (`StatusChip`, `PaneHeader.chip`), `ThreadView.tsx` (chip, Segments, SystemLog, pill modello, reazioni, indent 60/72px), `Cards.tsx` (PhaseCard a colonne), `Composer.tsx`, `TeamPanel.tsx`, `Shell.tsx` (Presence, dot Warning), `Rail.tsx`, `Bar.tsx` (`Segments`), `Choice.tsx`, `ProgressRow.tsx`, `TokenLine.tsx`, `StatusBar.tsx`, `Icons.tsx` (good/bad/mention), `Editor.tsx`, `terminal/terms-store.ts` (JetBrains Mono), `editor/monaco.ts` (line number da token), `pages/Threads.tsx` (tablist).
- `src/main/index.ts`, `src/main/ipc/index.ts` — colori title bar/background (`#070809`, `#0A0B0D`, `#F6F7F8`).
- `tests/renderer/cards.test.ts`, `tests/renderer/permission-select.test.ts` — adattati al nuovo markup.
- Eliminato: `components/EmojiPicker.tsx`.

## Dove vogliamo andare

1. Chiedere all'utente se rivuole l'emoji picker (altrimenti lasciare `@`).
2. Rilanciare l'app in dev (`npx electron-vite dev -- --remote-debugging-port=9333`) e riguardare dark+light dopo il ripristino di logo/facce: in particolare avatar rotondi accanto a pallini/outline `live`, e l'allineamento nel thread (colonna avatar `w-4`).
3. Ritocchi ancora aperti rispetto alle linee guida: pulsante "New thread" a tutta larghezza con `Ctrl N` in mono; tab del pannello workspace Team / Costs (oggi Team/Files/Git a icone, costi dentro Team); selettore accenti alternativi (cyan `#5CE1E6`, indigo `#8EA2FF`, mono white `#F2F3F5`); hover del thumb scrollbar.
4. Conflitto da decidere con l'utente: "un solo movimento" contro le animazioni d'ingresso in `motion.tsx` (`Reveal`, `Highlight`, `arrive`, rise dei messaggi). Non toccate.
5. Se l'utente è soddisfatto: commit (messaggio via file, vedi memoria `git-commit-message-via-file`) su un branch, non su `main`.

## Da sapere prima di toccare qualcosa

- Non committare su `main` senza che l'utente lo chieda; non è stato fatto nessun commit.
- Le facce (`face-01..24`) sono salvate nei file degli agenti: non rinumerare, non rimuovere `faces.tsx`/`SlimeImage.tsx`.
- Tailwind 4 con `--color-*: initial` e `--text-*`/`--radius-*` azzerati: si possono scrivere solo classi del brand; valori arbitrari con `[...]` per i 4px.
- Le varianti `not-first:` e `max-sm:nth-3:` della PhaseCard sono usate ma non ho verificato visivamente la vista a 2 colonne (finestra stretta).
- `npm run test:live` costa token: non lanciarlo senza chiedere.
- `landing/` è un package a parte: non toccato.
- Per catturare screenshot: script CDP in scratchpad (`shot.mjs`); per chiudere il dev server uccidere solo i processi in ascolto su 9333/5173, non tutti gli Electron.
