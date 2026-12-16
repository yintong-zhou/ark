# Come agiscono i bot e chi prende le decisioni

Analisi di un repository pubblico al 15 dicembre 2026, commit `28564bf`. Le fonti rimandano a questa revisione. L'analisi è statica. Gli esempi illustrano percorsi possibili, senza simulare risultati di prove dal vivo.

**L'autonomia nasce dalla combinazione di tre meccanismi.** Il server decide quando avviare o riprendere il lavoro. Il modello del bot interpreta l'obiettivo, sceglie i passi e valuta i risultati. Il motore e il sistema stabiliscono quali azioni possono essere eseguite con le autorizzazioni correnti. Un modello ausiliario può intervenire in decisioni circoscritte, per esempio scegliere il destinatario di un messaggio.

Questa distinzione spiega perché un bot può controllare la posta senza essere interpellato, preparare una bozza e poi aspettare una persona prima di inviarla. Ogni passaggio dipende da una scelta diversa.

| Per capire... | Vai a |
| --- | --- |
| Come funziona un singolo bot | [Anatomia](#1-anatomia-di-un-bot) e [ciclo di lavoro](#2-dal-messaggio-al-risultato) |
| Chi risponde e quale modello usa | [Scelta dei modelli](#3-i-diversi-modelli-e-le-quattro-decisioni-da-distinguere) |
| Come il bot riusa una procedura e accede alle app | [Skill, memoria e strumenti](#4-skill-memoria-e-strumenti) |
| Chi può delegare e autorizzare il lavoro | [Collaborazione](#5-come-collaborano-i-bot) |
| Quando il bot parte, si ferma o riprova | [Autonomia nel tempo](#6-autonomia-nel-tempo) |
| Come i pezzi funzionano insieme | [Esempio sulla posta](#7-esempio-completo---dalla-posta-alla-risposta) |
| Come dare priorità alla richiesta e superare gli ostacoli | [Algoritmo proposto per Ark](#8-proposta-per-ark---dare-priorità-al-risultato-richiesto) |

## 1. Anatomia di un bot

| Componente | Cosa cambia nel comportamento |
| --- | --- |
| Identità e istruzioni | Nome, ruolo, descrizione e regole permanenti in `SOUL.md` orientano la risposta. Nome e ruolo aiutano anche a scegliere chi coinvolgere in una stanza. |
| Motore e modello | Il motore gestisce il protocollo, la sessione e le capacità disponibili. Il modello elabora il contenuto del turno. Due bot possono usare lo stesso modello con istruzioni e strumenti diversi. |
| Conversazione | Il thread conserva la storia di un lavoro e può avere un modello proprio. Il server valuta se riprendere la sessione nativa o ricostruire il contesto. |
| Memoria | Le note del bot possono attraversare più conversazioni. Le informazioni caricate a ogni turno e quelle recuperabili su richiesta hanno costi di contesto diversi. |
| Skill | Una procedura riutilizzabile indica come affrontare un tipo di compito, quali dati raccogliere e in quale formato restituirli. |
| Strumenti, computer e app | Definiscono le operazioni disponibili, il luogo in cui avvengono e gli account utilizzabili. Un bot può anche lavorare con il computer disattivato. |

Il compositore delle istruzioni (`server/system-prompt.ts`) assembla sezioni che dipendono dal lavoro corrente, come profilo della persona, regole comuni, identità del bot, squadra, incarico, piano, file e ambiente. La costruzione del contesto (`server/turn-context.ts`) gestisce separatamente la continuità del dialogo. Questa separazione consente di riusare lo stesso bot in un messaggio diretto, in una stanza e in una routine.

## 2. Dal messaggio al risultato

```mermaid
flowchart TD
    A[Messaggio, evento o scadenza] --> B{Serve un turno?}
    B -->|Nessuna novità| C[Registra il controllo]
    B -->|Sì| D[Individua bot e thread]
    D --> E[Seleziona modello e prepara contesto]
    E --> F{Prossima scelta del bot}
    F -->|Risposta conclusiva| G[Registra e consegna il risultato]
    F -->|Strumento| H{Azione consentita?}
    H -->|Sì| I[Esegui e restituisci esito]
    H -->|No| J[Restituisci il rifiuto]
    H -->|Serve consenso| K[Attendi la persona]
    K -->|Approva| I
    K -->|Rifiuta| J
    I --> F
    J --> F
    F -->|Delega con risposta| L[Avvia un incarico e attendi il risultato]
    L --> E
```

Lo schema sintetizza i percorsi principali. Il controllo iniziale riguarda soprattutto le routine con verifiche preliminari. Un turno può anche terminare per errore, interruzione o superamento dei limiti.

1. **Il server identifica l'origine.** Distingue persona, routine, webhook, API, passaggio da un altro bot e continuazione. L'origine influisce sui permessi e sulle ottimizzazioni applicabili. Tipi di turno (`server/agents-turn.ts`)
2. **Il motore presenta contesto e strumenti.** Il modello può rispondere, chiedere dati, proporre una chiamata con argomenti o affidare parte del compito a un collega. Il codice non prescrive un piano universale per tutti i bot.
3. **L'esito modifica il passo successivo.** Nel driver chat compatibile con OpenAI (`server/drivers/openai-chat.ts`), il runtime raccoglie le richieste di strumenti, gestisce l'approvazione e reinserisce i risultati nella conversazione. Se manca un file, il modello può cercarlo, chiedere dove si trovi o spiegare il blocco. Con un agente nativo parte del ciclo avviene nel relativo motore.
4. **Il runtime conserva lo stato.** Una richiesta di intervento umano può sospendere il lavoro. Il completamento di una delega può risvegliare il richiedente con l'esito. Una risposta testuale e la registrazione di un'azione eseguita sono evidenze diverse.

## 3. I diversi modelli e le quattro decisioni da distinguere

### Chi risponde nella stanza

Le menzioni esplicite, `@everyone`, gli obiettivi di squadra e le modalità con destinatari prestabiliti seguono regole proprie. In modalità Auto, davanti a un messaggio senza menzioni, il sistema può interrogare un modello di selezione. Gli invia informazioni sulla stanza, membri attivi con ruolo e descrizione, messaggi recenti e nuova richiesta.

| Risultato del selettore | Comportamento |
| --- | --- |
| Un membro valido con punteggio almeno 0,60 | Risponde quel membro. |
| Opzione collettiva con punteggio almeno 0,60 | Rispondono tutti i membri attivi. |
| Punteggio inferiore, risposta malformata, servizio assente o timeout | Si torna al referente precedente della stanza o, in sua assenza, al primo membro. |

La soglia riguarda la scelta del destinatario. Non misura la correttezza della risposta finale. Codice della selezione (`server/decider/room-routing.ts`) e regole delle stanze (`docs/decision-model.md`)

### Quale modello svolge il lavoro

Il registro dei driver (`server/drivers/builtIn.ts`) comprende, tra gli altri, Claude, Codex, Grok, Antigravity, agenti via ACP come Gemini e OpenCode ed endpoint compatibili con OpenAI. Il catalogo effettivo dipende da installazione, account e capacità del motore. Un nome nel registro non garantisce l'accesso a un modello specifico.

- Un thread ordinario segue il modello del bot, anche quando si riapre una conversazione vecchia.
- Un modello scelto esplicitamente nel thread resta associato a quel thread. Un nuovo thread aperto dal bot a partire da quello può ereditarlo.
- Una routine con un modello dedicato usa quel modello per i propri thread. Cambiare il modello del bot lascia intatte queste scelte esplicite.

Esempio illustrativo. Se Ada passa da Claude a Codex, una chat che segue Ada passa a Codex. Una chat fissata a un modello Claude lo conserva. Una routine configurata con un terzo modello continua a usare il proprio. Regole di ereditarietà (`docs/thread-models.md`)

### Quando il server può usare un modello più rapido

Il percorso delle chat dirette (`server/turn-route.ts`) applica una classificazione scritta in TypeScript per lo stile conversazionale, quando il thread segue il modello del bot e il turno non è automatico. Una routine, una delega o un thread con modello esplicito non prendono questa scorciatoia.

Tra i segnali di complessità ci sono più di 280 caratteri, più di quattro righe, codice, URL, immagini o video, oltre due punti interrogativi e attività di strumenti nel turno precedente salvo brevi ringraziamenti riconosciuti. Il codice cerca anche verbi d'azione e formule di continuazione.

Per un turno semplice cerca nel catalogo una variante rapida dello stesso fornitore, riconoscibile da nomi come `mini`, `flash` o `haiku`. Se il contesto misurato supera il 60% della finestra nota del candidato, conserva il modello originale. In assenza di un'alternativa rapida può abbassare lo sforzo configurato, se supportato.

**Limite per chi scrive in italiano.** I verbi riconosciuti sono soprattutto inglesi. A parità di contesto pulito, “Analizza i costi” può passare come semplice, mentre “Analyze costs” intercetta un verbo della lista. È una conseguenza delle espressioni regolari e non una valutazione linguistica del compito.

### Quanto ragionamento richiedere

Con la funzione automatica abilitata, un account idoneo e nessuno sforzo o variante già imposto, il selettore dello sforzo (`server/decider/turn-effort.ts`) considera testo, allegati e uso precedente di strumenti. Se esiste un solo livello lo usa direttamente. Con più opzioni accetta una scelta supportata con punteggio almeno **0,80**. In caso di errore o incertezza lascia il parametro non specificato. Una sessione già aperta può mantenere il suo valore precedente.

Il codice di selezione del servizio ausiliario (`server/decider/index.ts`) privilegia un endpoint personalizzato in modo esclusivo, se selezionato. Altrimenti cerca il primo account idoneo nell'ordine Jev, Workers AI, servizio incluso nel cloud per le operazioni ammesse, OpenRouter e infine Gemini. Quest'ultima possibilità compare nel codice oltre all'elenco della guida. È una priorità di configurazione, senza garanzia che ogni errore provochi un nuovo tentativo presso il fornitore successivo.

**Implicazione per i dati.** Anche con un esecutore locale, una scelta automatica affidata a un servizio remoto può inviargli testo della conversazione. Per capire dove passano i dati occorre controllare sia il modello di lavoro sia le funzioni ausiliarie (`docs/decision-model.md`).

### Come verificare le regole nel repository

Tre suite di test documentano casi limite utili per interpretare il comportamento. I test delle stanze (`server/decider/room-routing.test.ts`) confrontano il valore esatto di 0,60 con un valore inferiore. I test del modello rapido (`server/turn-route.test.ts`) escludono la sostituzione di un modello personalizzato e il passaggio a un altro fornitore. I test sullo sforzo (`server/decider/turn-effort.test.ts`) verificano anche che il percorso locale di un allegato non finisca nella richiesta al selettore.

## 4. Skill, memoria e strumenti

Immaginiamo che il bot prepari ogni venerdì un report commerciale. **La memoria** può conservare il significato aziendale di “cliente attivo”. **La skill** può prescrivere un confronto con la settimana precedente e una tabella con tre indicatori. **Lo strumento** legge i dati dal servizio collegato. **La routine** stabilisce quando ripetere il lavoro. Se il collegamento al servizio scade, conoscere la procedura non basta per ottenere dati aggiornati.

### Come viene scelta una skill

1. Il server risolve le skill disponibili per quel bot, comprese quelle assegnate dalla libreria. Esclude quelle spente e quelle con `disable-model-invocation: true` dalla selezione autonoma. Filtro delle skill (`server/skill-model-invocation.ts`)
2. Inserisce nelle istruzioni un indice con descrizioni e percorsi, dando precedenza alle procedure apprese. Limiti di numero e dimensione possono lasciare fuori alcune voci. Il prompt segnala le omissioni e suggerisce `skills_list` se disponibile. Costruzione dell'indice (`server/skills-index.ts`)
3. Il modello valuta la corrispondenza con la richiesta e riceve l'istruzione di leggere il relativo `SKILL.md`. Il codice stabilisce cosa presentare. L'aderenza alla procedura dipende anche dalla capacità del modello di riconoscerla e seguirla.
4. Le procedure apprese dalla persona specificano ordine, formato e campi richiesti. Il prompt chiede di aggiornarle quando la persona corregge il metodo. Le skill importate hanno valore di riferimento e restano subordinate alle istruzioni della persona e del sistema. La scrittura dipende dalle funzioni abilitate e dalle approvazioni. Salvataggio da una conversazione (`server/skill-learn.ts`) e strumenti di gestione (`server/drivers/agents-skill-tools.ts`)

Un esempio concreto è data-dashboards (`skills/data-dashboards/SKILL.md`). La descrizione aiuta il modello a riconoscere richieste di grafici e KPI. La procedura spiega come produrre una pagina con `show_html` e distingue la visualizzazione in chat dalla pubblicazione con `publish_page`. Salvare una skill modifica ciò che il bot potrà leggere nei turni futuri, senza addestrare di nuovo il modello.

### Cosa resta tra due conversazioni

La memoria del bot (`docs/memory.md`) usa file Markdown nel workspace. `MEMORY.md` contiene le note caricate abitualmente, mentre `memory/<argomento>.md` raccoglie approfondimenti da leggere quando servono. L'interfaccia espone modifiche e ripristino. Disattivare la memoria interrompe caricamento automatico e manutenzione, ma conserva i file. Un bot con accesso al filesystem potrebbe ancora leggerli.

### Quali funzioni può usare

| Area | Esempi e condizioni |
| --- | --- |
| Computer | Operare su file, terminale o browser nell'ambiente assegnato. Il tipo di computer e le autorizzazioni determinano quali risorse si possono raggiungere. |
| App collegate | Consultare posta e calendario, creare bozze o inviare messaggi con un account autorizzato. La possibilità di leggere e il consenso all'invio sono distinti. |
| Produzione di contenuti | Mostrare pagine, creare report, utilizzare immagini, video o voce quando il relativo servizio è disponibile. |
| Lavoro di squadra | Consultare colleghi, assegnare lavori, pubblicare aggiornamenti in una stanza e raccogliere risultati. |
| Automazioni | Elencare eventi disponibili con `trigger_info`, creare o modificare attivazioni con `trigger`, rimuoverle con `delete_trigger`. |

Il catalogo degli strumenti (`server/drivers/agents-catalog.ts`) dipende dal turno. Per risparmiare spazio nel contesto, soprattutto sui modelli locali compatibili, il bridge (`docs/agents-tool-bridge.md`) può mostrare un insieme ridotto. Il modello cerca gli altri strumenti con `find_tool` e li invoca con `use_tool`. Restano validi gli stessi controlli della chiamata diretta.

## 5. Come collaborano i bot

In una stanza, far rispondere più persone virtuali produce diversi contributi alla conversazione. Una **delega** crea invece un incarico tracciato, con un richiedente, un destinatario, una provenienza e un esito. Il modello decide se coinvolgere un collega. Il coordinatore (`server/coordinator.ts`) gestisce il passaggio attraverso `coordinate_bots`.

| Modalità interna | Cosa si chiede al collega | Esempio |
| --- | --- | --- |
| `consult` | Un parere basato sulle conoscenze disponibili, senza compiere azioni | «Quale definizione di margine useresti?» |
| `work` | Eseguire un compito usando i propri strumenti | «Calcola il margine dal foglio di dicembre.» |
| `notify` | Ricevere una comunicazione unidirezionale | «Il report è stato approvato.» |

Il protocollo interno (`server/runtime/types.ts`) distingue la ripresa automatica del richiedente (`resume`), il recupero successivo dell'esito (`poll`) e l'assenza di risposta (`none`). Il destinatario può lavorare in un thread dedicato o riutilizzarne uno. Il richiedente può quindi integrare il risultato, chiedere una revisione o riferire un fallimento.

### Chi autorizza le azioni

I livelli di approvazione (`docs/approval-levels.md`) dipendono dal motore. In modalità supervisionata le richieste rilevanti arrivano alla persona. Alcuni motori accettano automaticamente le modifiche ai file. Con *Approve for me* interviene il revisore previsto dal motore, dove disponibile. Codex offre anche una configurazione personalizzata.

**Full access può consentire azioni esterne senza una nuova conferma.** Per le app abilitate conta anche l'impostazione di invio per conto della persona. Con *Ask every time* serve consenso. In Full access, la guida indica che anche l'assenza di una preferenza esplicita di invio può consentire l'invio automatico.

Un punto particolarmente importante riguarda il Chief of Staff. Il calcolo del livello delegato (`server/host/delegated-level.ts`) risale la catena fino alla conversazione del Chief più vicino. Nei casi previsti il suo livello può aumentare quello del thread ricevente e persistere nel thread. In una stanza vale per quel turno. Il meccanismo può propagarsi a un ulteriore passaggio, preserva un livello già superiore e rispetta la configurazione Custom. Un Chief in modalità Ask non trasmette questo aumento. Le richieste di origine esterna sono escluse dall'eredità.

Di conseguenza, per spiegare perché un'azione è partita senza una domanda bisogna ricostruire anche chi ha aperto il lavoro e con quale livello.

## 6. Autonomia nel tempo

Il sistema di routine (`server/routines.ts`) può avviare il lavoro a orario, a intervalli, per webhook o in risposta a un evento di un'app. L'esecuzione richiede un ambiente disponibile. Un webhook ricevuto solo in locale dipende dalla raggiungibilità del ricevitore. Modalità di attivazione (`README.md`)

La routine proattiva Keep an eye on my day (`docs/proactive-routines.md`) mostra come ridurre le chiamate ai modelli. Dove disponibile, è assegnata a un bot predefinito o, se assente, al Chief principale.

- Il codice controlla calendario, nuovi messaggi e risultati di altre routine, rispettando app e account ammessi. Un controllo periodico senza novità può registrare soltanto l'ora e terminare.
- Promemoria e conflitti di calendario possono essere gestiti direttamente dal programma. Per la posta, nella configurazione Workers AI, Clairic può estrarre dettagli e Clef classificare il messaggio. Le tre opzioni di classificazione (`server/decider/inbox-triage.ts`) distinguono richiesta di risposta, informazione importante e contenuto rimandabile.
- Il lavoro che richiede elaborazione può essere raggruppato in un turno. Identificativi già visti e cursori limitano i duplicati. Il cursore avanza dopo il salvataggio del risultato. Un errore di lettura non equivale a una casella vuota.

### Cosa succede se il lavoro si blocca

Il contratto del runtime (`docs/runtime-contract.md`) distingue incarichi in coda, attivi, in attesa di colleghi o di una persona, conclusi, falliti e annullati. Limita richieste, esecuzioni e riattivazioni in assenza di progressi. Per le continuazioni dello stesso incarico, due continuazioni consecutive senza strumenti riusciti, quando il conteggio è noto, oppure tre errori identici possono arrestare il ciclo.

Dopo un riavvio, un incarico interrotto senza nuovi sottoincarichi può essere ritentato una volta. Se il sistema ha registrato un'azione esterna già eseguita, per esempio un invio, evita di ripetere automaticamente quel turno e segnala l'interruzione. La protezione dipende dalle evidenze disponibili. Se il sistema non ha registrato l'invio, resta un rischio di duplicazione.

## 7. Esempio completo - Dalla posta alla risposta

Supponiamo che il Chief abbia accesso alla posta e una routine di controllo. Una collega virtuale, Ada, usa un modello diverso e dispone del calendario. La persona ha impostato la conferma obbligatoria per gli invii.

| Passaggio | Chi decide | Risultato osservabile |
| --- | --- | --- |
| 1. Controllo del mattino | Scheduler e codice della routine | Se non ci sono novità, il controllo si chiude qui. |
| 2. Arriva una richiesta di incontro | Classificatore ausiliario, se configurato | Il messaggio viene classificato come richiesta di risposta. |
| 3. Preparazione | Modello del Chief | Riconosce la skill per le risposte commerciali e individua un dato mancante, la disponibilità. |
| 4. Delega | Il Chief sceglie Ada, il coordinatore registra il lavoro | Una richiesta `work` con `resume` consente ad Ada di consultare il calendario. Il server determina il livello delegato. |
| 5. Verifica | Modello di Ada e connettore del calendario | Ada restituisce gli orari disponibili oppure segnala che l'account va ricollegato. |
| 6. Sintesi | Il Chief riprende il lavoro | Con orari verificati prepara la bozza. Se manca l'accesso, può chiedere di ripristinarlo senza inventare disponibilità. |
| 7. Invio | Persona e connettore | Il consenso abilita il tentativo. Solo l'esito del connettore permette di riferire se l'invio è riuscito. |

In questo esempio il selettore della stanza non interviene perché la routine ha già un proprietario. Il classificatore della posta, il modello del Chief e quello di Ada possono essere tre servizi diversi. Il numero di bot visibili in chat, da solo, non permette di stimare quante chiamate avverranno né quali dati lasceranno il computer.

## 8. Proposta per Ark - Dare priorità al risultato richiesto

Questa sezione descrive una proposta progettuale. Le sezioni precedenti descrivono il repository analizzato. Il codice di Ark citato qui serve a localizzare dove applicare le modifiche.

**Regola principale.** Finché resta una parte della richiesta insoddisfatta e c'è un passo autorizzato che può farla avanzare, il bot lo esegue. Se una strada si chiude, conserva il lavoro valido, aggiorna ciò che sa del problema e cerca un'altra strada. Chiede aiuto solo per la parte che richiede davvero l'intervento della persona.

Nessun algoritmo può garantire il successo di ogni richiesta. Può però evitare di abbandonare un obiettivo al primo ostacolo, ripetere una strategia inefficace o dichiarare concluso un lavoro senza prove sufficienti.

### 8.1 Dove migliorare il comportamento osservato

| Punto del documento | Comportamento attuale | Modifica proposta |
| --- | --- | --- |
| §2 - Esito del turno | Una chiamata riuscita dà al bot un risultato intermedio. | Associare ogni azione a un requisito dell'utente e specificare quale prova lo soddisfa. Leggere un file non dimostra che la modifica richiesta funzioni. |
| §3 - Scelta del modello | Il percorso rapido del repository analizzato usa anche lunghezza e verbi inglesi. | Per scegliere lo sforzo, considerare prima rischio, dipendenze, incertezza e tentativi falliti. Una richiesta breve come “Ripristina i dati” richiede più cautela di un lungo riassunto. |
| §4 - Skill | Il modello riconosce e legge una procedura pertinente. | Esplicitare prerequisiti, risultato atteso, verifica e alternativa. Se manca uno strumento della skill, valutare un equivalente ammesso che conservi il risultato richiesto. |
| §5 - Delega | Un collega può eseguire un incarico e restituire un esito. | Passargli requisito aperto, prove, ipotesi escluse e vincoli. Richiedere una diagnosi diversa o una verifica indipendente. Una nuova delega non azzera i tentativi. |
| §6 - Arresto | Il runtime analizzato (`server/runtime/runtime.ts`) può chiudere un incarico senza progressi. | Prima di consumare l'ultimo tentativo, cambiare strategia o isolare il problema. Conservare il motivo dell'arresto e la condizione che permetterà di riprendere. |

In Ark, [le regole della build](../src/main/services/threads/build-rules.ts) condividono tra controlli e revisioni un limite di [due cicli di correzione](../src/shared/thread.ts). Una fase minore passa già a un livello più alto dopo una bocciatura. Manca nella decisione di `fail()` un confronto tra le cause dei tentativi. Inoltre il [conductor](../src/main/services/threads/conductor.ts) distingue i controlli saltati nel resoconto, mentre `afterChecks()` valuta `every(r => r.ok)`, che vale anche per un elenco vuoto. Un requisito esplicito come “verifica la build” ha bisogno di un esito positivo effettivo, anche se il flusso può proseguire con altre attività.

### 8.2 Tradurre la richiesta in condizioni verificabili

Il responsabile conserva la richiesta originale, le successive correzioni della persona e un elenco di risultati obbligatori. Per ciascuno registra dipendenze, stato, prova attesa, ultima prova valida e ostacolo. Le attività facoltative restano fuori dalla coda finché c'è lavoro utile sugli obiettivi richiesti.

Esempio per “Correggi l'esportazione CSV, mantieni i filtri e verifica la build”.

| Requisito | Prova di completamento | Prova insufficiente |
| --- | --- | --- |
| Il CSV contiene le righe attese | Confronto tra dati di prova e contenuto del file generato | Il pulsante risponde |
| I filtri restano applicati | Un test include una riga visibile ed esclude una filtrata | Il file esiste |
| La build funziona | Build conclusa con successo sulla revisione finale | Script assente, controllo saltato o esito di una revisione precedente |

Se l'utente cambia richiesta, il responsabile aggiorna i requisiti prima della prossima azione. Una modifica invalida le prove che dipendono da ciò che è cambiato. Le altre restano utilizzabili. Un risultato parziale conserva valore ma rimane dichiarato come tale.

### 8.3 Come scegliere la prossima mossa

L'ordine è intenzionale. Un'azione economica non può compensare una violazione dei vincoli né scavalcare un requisito prioritario.

1. **Applicare i vincoli.** Rispettare stop, modifiche della persona, ambiente, ruoli, permessi, revisione e limiti di spesa. Una strategia alternativa deve rispettare anche gli eventuali vincoli sul metodo. Se è stato chiesto lavoro offline, un servizio remoto è escluso.
2. **Individuare il lavoro utile.** Per ogni requisito aperto generare azioni che lo soddisfano, lo verificano, sbloccano una dipendenza o discriminano tra due ipotesi. Scartare le attività senza un legame con la richiesta.
3. **Evitare tentativi equivalenti.** Confrontare requisito, causa, metodo, input rilevanti e stato dell'ambiente. Cambiare il nome del bot o riformulare il prompt non basta. Un nuovo dato, una correzione o il ripristino di un servizio possono giustificare un nuovo tentativo.
4. **Ordinare le alternative.** Prima l'eventuale priorità esplicita dell'utente, poi il numero di requisiti obbligatori che l'azione può sbloccare, poi la possibilità di produrre una prova diretta. A parità di risultato preferire l'azione più reversibile e meno costosa.
5. **Verificare il progresso.** Contano una prova valida, una dipendenza risolta o un'ipotesi realmente esclusa da un test discriminante. Un piano riscritto o una seconda opinione identica non rinnovano il budget.

### 8.4 Cosa fare dopo un errore

| Evento | Prima alternativa | Quando riprendere o chiedere aiuto |
| --- | --- | --- |
| Timeout durante una lettura | Verificare disponibilità e dimensione della richiesta. Riprovare con attesa crescente o leggere in parti. | Programmare la ripresa entro il limite disponibile e lavorare sugli altri requisiti. |
| Test fallito | Riprodurre il caso minimo e confrontare atteso e osservato. | Se la stessa causa ricompare, usare il secondo ciclo per un'ipotesi diversa. Ripetere infine il controllo originale. |
| Tool o dipendenza assente | Cercare un equivalente già autorizzato e verificare che copra lo stesso requisito. | Se il metodo era obbligatorio, segnalare la verifica mancante. |
| Modello incerto o fuori quota | Conservare il contesto, verificare gli strumenti deterministici disponibili e valutare un altro modello consentito. | Rispettare un modello fissato dall'utente, i limiti di costo e la destinazione autorizzata dei dati. |
| Permesso mancante o rifiutato | Separare la parte bloccata. Proseguire con analisi, preparazione e verifiche consentite. | Chiedere una sola volta il permesso necessario. Un rifiuto esclude anche percorsi equivalenti per ottenere lo stesso effetto. |
| Timeout dopo un invio o una scrittura | Cercare la ricevuta o leggere lo stato di destinazione. | Ritentare solo se è provata la mancata esecuzione o il servizio garantisce la deduplicazione. Altrimenti sospendere quell'effetto. |
| Richiesta incompatibile o dato indispensabile assente | Identificare la decisione minima e produrre le parti indipendenti. | Porre una domanda mirata indicando cosa cambia tra le opzioni. |

### 8.5 Algoritmo di selezione

Il modello propone alternative e spiega quale risultato si aspetta. Il coordinatore valida dipendenze, permessi e prove, quindi sceglie la prossima azione. La funzione seguente è un esempio JavaScript eseguibile della sola selezione. I dati di autorizzazione, i contatori e le prove provengono dal runtime.

```js
function scegliPasso(stato) {
  if (stato.stop) return { tipo: "ferma" }
  if (stato.richiestaAggiornata) return { tipo: "riallinea" }

  const aperti = stato.requisiti.filter(r => !r.provaValida)
  if (!stato.requisiti.length) return { tipo: "definisciRequisiti" }
  if (!aperti.length) return { tipo: "concludi" }
  if (stato.passiResidui <= 0) return { tipo: "salvaParziale", motivo: "limite" }

  const candidati = []
  for (const a of stato.azioni) {
    if (!a.autorizzata || !a.pronta || a.effettoIncerto !== false) continue
    if (stato.tentativi.has(a.chiave) || a.costo > stato.credito) continue
    const serviti = aperti.filter(r => a.sblocca.includes(r.id))
    if (!serviti.length) continue
    candidati.push({
      azione: a,
      priorita: Math.max(...serviti.map(r => r.priorita)),
      copertura: serviti.length
    })
  }
  candidati.sort((x, y) =>
    y.priorita - x.priorita || y.copertura - x.copertura ||
    Number(y.azione.provaDiretta) - Number(x.azione.provaDiretta) ||
    x.azione.rischio - y.azione.rischio || x.azione.costo - y.azione.costo
  )
  if (candidati.length) return { tipo: "esegui", id: candidati[0].azione.id }
  if (stato.puoRiformulare) return { tipo: "cambiaStrategia" }
  if (stato.domandaNecessaria) return { tipo: "chiedi", domanda: stato.domandaNecessaria }
  if (stato.ripresaPrevista) return { tipo: "attendi", evento: stato.ripresaPrevista }
  return { tipo: "salvaParziale", motivo: "alternative esaurite" }
}
```

Il chiamante valida i tipi e i valori prima della selezione. `priorita` cresce con l'importanza esplicita, `rischio` e `costo` crescono con l'onere. `sblocca` include solo i requisiti a cui l'azione contribuisce realmente. Una verifica dello stato di un invio è un'azione di lettura distinta dall'invio potenzialmente duplicato.

**Il ciclo esterno deve garantire la terminazione.** Prima di ogni esecuzione registra la chiave e scala il budget condiviso con i delegati. Anche la ricerca di un'altra strategia consuma un passo. È ammessa una sola riformulazione per lo stesso insieme di prove e cause. Una ripetizione per guasto temporaneo riceve una nuova chiave solo alla scadenza dell'attesa prevista e finché rimangono tentativi. Ogni azione ha una scadenza. Nessun cambio di modello, agente o thread azzera il limite totale.

Dopo ogni passo, il coordinatore salva esito, prove e ostacoli, rigenera i candidati e richiama la funzione. In attesa, salva la condizione di ripresa e libera il processo. Una domanda già inviata resta pendente senza essere ripetuta. Una risposta, una scadenza o la disponibilità di una risorsa riattivano la selezione. Se non rimane nessuna via praticabile, il resoconto distingue ciò che è verificato, ciò che manca e la condizione precisa per ripartire.

### 8.6 Esempio di recupero senza perdere l'obiettivo

Per provare la funzione, si può eseguire questo caso subito dopo il blocco precedente. La build ha priorità maggiore, ma il servizio è momentaneamente indisponibile. Il bot usa il tempo per verificare il CSV e torna alla build appena possibile.

```js
const verifica = {
  autorizzata: true, pronta: true, effettoIncerto: false,
  costo: 1, rischio: 0, provaDiretta: true
}
const stato = {
  requisiti: [{ id: "csv", priorita: 1 }, { id: "build", priorita: 2 }],
  azioni: [
    { ...verifica, id: "testCSV", chiave: "csv-v1", sblocca: ["csv"] },
    { ...verifica, id: "build", chiave: "build-v1", sblocca: ["build"], pronta: false }
  ],
  credito: 4, passiResidui: 4, tentativi: new Set()
}
console.assert(scegliPasso(stato).id === "testCSV")
stato.azioni[1].pronta = true
console.assert(scegliPasso(stato).id === "build")
```

Il test del CSV fallisce. Il primo tentativo corregge il formato, ma il file contiene ancora una riga esclusa dal filtro. Il coordinatore conserva la prova sul formato e passa al builder il confronto tra righe attese e ottenute. Il secondo tentativo verifica la sorgente dei dati e scopre che l'esportazione legge la collezione completa. Il builder applica la selezione filtrata e riesegue il test.

Se la build è temporaneamente indisponibile, il bot può intanto controllare i casi con filtro vuoto e più filtri. Il requisito relativo alla build resta aperto. Alla ripresa esegue il comando sulla revisione finale e attende le revisioni richieste. Se il controllo continua a mancare, il resoconto indica “CSV e filtri verificati, build ancora da verificare”.

### 8.7 Criteri per valutare la modifica

Provare la logica attuale e quella proposta sugli stessi incarichi, con gli stessi strumenti, modelli e limiti. Misurare come indicatore principale la quota di richieste con **tutti** i requisiti verificati. Registrare anche ripetizioni equivalenti, interventi umani evitabili, tempo, costo e recuperi riusciti dopo il primo errore. Contare separatamente completamenti dichiarati senza prova, azioni duplicate e violazioni dei permessi. Un miglioramento apparente ottenuto saltando un controllo va scartato.

Per Ark il primo intervento proposto riguarda la scelta della correzione in `build-rules.ts` e le prove raccolte da `conductor.ts`. Il builder resta l'unico ruolo che modifica il worktree nella fase di build. Il cambio di strategia preserva le approvazioni e le revisioni previste dal thread.
