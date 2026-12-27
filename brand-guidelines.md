# Brand Guidelines - Ark - Where teams of AI agents work together

> Generated with Brand Spec Sheet on 11/5/2026. Updated 11/5/2026 with a chat-app layer (channels, threads, members). **Updated 12/8/2026: new visual direction "Carbon" (dark: Carbon mono, light: Carbon light), new type system, new accent, broader product scope.** This version replaces the previous colors, fonts, avatar and accent rules.

## The project

- **Name**: Ark - Where teams of AI agents work together
- **Description**: Ark is a local, open-source desktop app (React + Electron) that merges the channel-and-thread structure of Discord/Slack with a Visual Studio Code–style IDE. It orchestrates the agents installed on your machine (Claude Code, Codex, OpenCode) as a single agentic system. The agents are specialists for any kind of work (engineering, marketing, business, management, editing and more), not only for coding: Ark ships templates of single agents and whole teams for each area, which the user copies into the catalog and edits.
- **Target audience**: Developers, AI enthusiasts and teams who run work through agents
- **Sector**: Tech / Software
- **Mood**: Minimal, high-tech, precise, dark-first, conversational

## Visual direction - Carbon

One idea leads every screen: **a quiet instrument panel**. Near-black (or near-white) ground, hairline dividers, machine data in monospace, and a single electric accent that marks what is alive, done or actionable. Nothing decorative: hierarchy comes from tone steps, type and alignment.

Two themes share the same layout, type and accent:

- **Carbon mono** - the default, dark.
- **Carbon light** - the same system on an off-white ground.

## Colors

### Accent

| Role | Hex | Notes |
|---|---|---|
| Signal (accent) | `#C8F542` | Electric lime. The only brand hue. |
| Signal ink (light theme only) | `#4C5F14` | `color-mix(in oklch, Signal 50%, black)`. Signal used as text or thin marks on light grounds. |
| On Signal | `#0D0E10` | Text and icons placed on a Signal fill, both themes. |
| Warning | `#F5A524` | Dots and status only. Not a brand hue. |
| Warning text | `#F5B544` dark / `#B45309` light | Text for interruptions and errors. |

Alternative accents offered in the theme picker (one at a time, never mixed): `#5CE1E6` cyan, `#8EA2FF` indigo, `#F2F3F5` mono white.

### Carbon mono (dark)

| Surface | Hex | Use |
|---|---|---|
| Rail | `#070809` | far-left project rail, status bar, system log background |
| Ground | `#0A0B0D` | app background, sidebar, workspace panel, thread |
| Surface | `#0E0F12` | cards, composer, segmented controls, secondary buttons |
| Raised | `#15171B` | selected rows, avatars, inline code, hovered ghost buttons |
| Selected tab | `#1C1E23` | the active segment of a segmented control |
| Hairline | `#1A1C20` | 1px dividers between columns and sections |
| Border | `#1E2025` | outlines of cards, pills, buttons, bar tracks |
| Border strong | `#2A2D33` | composer outline, reaction pills, scrollbar thumb |

| Text | Hex | Use |
|---|---|---|
| Primary | `#EDEEF0` | titles, names, selected items |
| Body | `#C9CDD3` | message body |
| Secondary | `#9BA1AB` | secondary sentences, model pills, values |
| Muted | `#7C828C` | timestamps, roles, section labels, placeholders (5.1:1 on Ground) |
| Decor | `#5C616A` | idle dots, empty bars. Never for text. |

### Carbon light

| Surface | Hex | Use |
|---|---|---|
| Rail | `#F6F7F8` | rail, status bar, system log |
| Ground | `#FCFCFD` | app background |
| Surface | `#FFFFFF` | cards, composer, selected tab (with a 1px `#E4E6EA` ring and a soft shadow) |
| Raised | `#F1F2F4` | selected rows, avatars, inline code, segmented control track |
| Hairline | `#ECEDF0` | dividers |
| Border | `#E4E6EA` | outlines and bar tracks |
| Border strong | `#D5D8DD` | composer, reactions, scrollbar thumb |

| Text | Hex | Use |
|---|---|---|
| Primary | `#0D0E10` | titles, names |
| Body | `#2C3036` | message body |
| Secondary | `#5A606A` | secondary sentences, values |
| Muted | `#6B717B` | timestamps, roles, labels (4.8:1 on Ground) |
| Decor | `#A3A9B1` | idle dots, empty bars. Never for text. |

In the light theme, Signal `#C8F542` stays on large fills (Send button, verdict tags, the active pipeline step tint). Everything thinner than a button (text, links, check icons, progress bars, live dots) uses Signal ink.

### Where the accent goes

Signal is reserved for what is **alive, done or actionable**:

- the Send button (the only filled Signal button on a screen);
- live state: the agent at work (outlined avatar, `LIVE` label, pulsing dot), the running pipeline step;
- progress: completed phase segments, usage meters;
- positive outcomes: check icons on passed checks, verdict tags (`APPROVATA`, `SUPERATA`);
- mentions (`@Gon`) and file links;
- the active-workspace dot.

Never use Signal for decoration, backgrounds of large areas, or as a second colour per role. Agents never get their own colours.

## Typography

| Role | Family | Weights | Use |
|---|---|---|---|
| Display | Space Grotesk | 500, 600 | thread title, workspace name, big numbers |
| Text | Inter | 400, 500, 600 | names, message body, buttons, lists |
| Data | JetBrains Mono | 400, 500 | model tags, timestamps, token counts, paths, monograms, status labels, section labels |

Fallbacks: `system-ui, 'Segoe UI', sans-serif` for Inter and Space Grotesk; `ui-monospace, 'SF Mono', Consolas, monospace` for JetBrains Mono.

| Element | Spec |
|---|---|
| Thread title | Space Grotesk 600, 20px, line-height 1.25, letter-spacing -0.015em |
| Workspace name | Space Grotesk 600, 16px, -0.01em |
| Big number (costs) | Space Grotesk 500, 36px, -0.02em |
| Author name | Inter 600, 14px |
| Author role | Inter 400, 13px, Muted |
| Message body | Inter 400, 14px, line-height 1.65, Body colour |
| Secondary body | Inter 400, 13.5px, Secondary colour |
| Model pill, timestamps | JetBrains Mono 400, 10.5–11px |
| Section labels | JetBrains Mono, 10.5px, UPPERCASE, letter-spacing 0.12em, Muted |
| Status labels | JetBrains Mono, 10.5–11px, UPPERCASE (`IN CORSO`, `LIVE`, `BUILD INTERROTTA`) |
| Inline code | JetBrains Mono 12.5px, Raised background, 1px Border, radius 5px |

Rule of thumb: if a machine produced it (model name, number, path, time, state), it is set in mono. If a person or agent wrote it, it is set in Inter.

## Layout - the chat layer

- **Columns**: project rail (60px) → threads sidebar (252px) → thread (fluid, message column max 820px) → workspace panel (336px). Columns are separated by a 1px Hairline and tone, never by shadows.
- **Rail**: logo mark at the top, workspace tiles (40px, 10px radius, two-letter mono code), add button, then catalog and settings at the bottom. The active workspace gets the Raised fill and a small Signal dot.
- **Sidebar**: workspace name (60px header), a full-width "Nuovo thread" button with its shortcut in mono, a `THREAD` section label, rows of 13px text with a `#` glyph. A thread that needs attention shows a 7px Warning dot, not a badge. Footer: project path in mono plus a delete action.
- **Header**: thread title, then a status chip (mono, uppercase, tinted) and a one-line description in Secondary. Below, a **segmented progress bar**: one 3px segment per phase, 4px gaps, filled in Signal, with `FASE 3/4 · 88%` in mono on the right.
- **Feed**: anchored to the latest message (it opens scrolled to the bottom). 26px between messages.
- **Messages**:
  - avatar: 32px rounded square (8px radius), Raised fill, 1px border, two-letter mono monogram (`GN`, `OR`, `CP`). No illustrations, no colours per agent;
  - first line: name, role (Muted), timestamp (mono), and the model pill right-aligned (mono, 1px Border outline, fully rounded);
  - checks are a row of mono chips with a Signal check icon, followed by a count (`4/4 superati`);
  - a verdict opens the message as a Signal tag with On Signal text;
  - reactions are outlined pills with a line icon and a mono count. No emoji.
- **Phase card**: Surface background, 1px Border, 12px radius. Header row: phase index in mono Signal (`04/04`), title, status with a pulsing dot. Body: the pipeline as equal columns (Development, Review, Security, Checks) split by hairlines. The running step gets a faint Signal tint and a Signal label; the others stay Muted.
- **System log**: notices (missing plugins, runtimes, interruptions) never appear as loose lines between messages. They are grouped in one collapsible mono log (`LOG DI SISTEMA · 5`) on the Rail tone, with timestamp, agent and message per line. The line that explains a failure is set in Warning text.
- **Workspace panel**: a segmented control with two tabs, **Team** and **Costi**, and an agent count in mono.
  - **Team**: grouped under `HEAD OF STAFF` and `TEAM · 5`. Each row: avatar, name · role, model in mono, input tokens in mono, presence dot, and a 2px bar showing the agent's share of tokens. Presence: idle = hollow Decor ring; working = Signal dot with pulse, Signal-outlined avatar and a Surface row with border.
  - **Costi**: the thread's estimated cost as a big number, then one bar per model (cost share) with in / cache / out tokens in mono, Codex limits as meters (previous usage in a neutral tone, this session's increase in Signal), and quality per task as a numbered list.
- **Composer**: pinned to the bottom, max 756px, Surface background, 1px Border strong, 12px radius, a 4px Ground-coloured ring and a soft drop shadow. A 48px input, then a tool row: attach, mention, divider, access level, the `INVIO ↵` hint in mono and Send (32px, Signal fill) as the only accent element.
- **Status bar**: 30px, Rail tone, all mono 10.5px: sync state with a Signal dot, then usage meters (Claude, Codex 5h, Codex weekly) with value and reset time.
- **Responsive**: under 900px the rail hides, the sidebar and the workspace panel stack full width, and the pipeline goes to two columns.

## Tone of voice

`orderly`, `unhurried`, `exact`, `quiet`, `confident`. Agents speak like colleagues in a channel: short, plain, no greetings or sign-offs. Interface labels are short and in the user's language. Status labels are a word or two, uppercase, in mono.

## Imagery & iconography

Studio-lit product shots on a single neutral background, one clear focal point per image, generous cropping. No busy backdrops or props that compete with the subject. Favor real UI captures over mockup frames, and use simple line diagrams to explain how the system works.

Icons are line icons, 14–18px, stroke 1.6–2px, round caps, in Secondary colour, turning Primary on hover. Signal only when the icon carries a state (a passed check). No emoji anywhere in the interface.

## Spacing & grid

- **Base unit**: 4px, with 8px as the working step.
- **Common values**: 4, 8, 12, 14, 16, 18, 20, 26, 32px. Pane insets are 16px in the side columns and 32px in the thread.
- **Corner radius**: 4px for tags, 5–6px for inline code and tab segments, 8px for buttons, icon buttons, avatars and rows, 10px for workspace tiles and panel rows, 12px for cards and the composer. Pills and dots are fully rounded.
- **Hit targets**: 32–40px for desktop controls, 44px on touch layouts.
- Alignment is the main decorative device. Lists, labels and values align to shared edges; numbers align right.

## Motion

One motion only: a 1.8s pulse ring on live dots (the agent at work, the running step). Hover states change colour and background, nothing moves. No entrance animations, no gradients in motion.

## Scrollbars

Thin, rounded, on a transparent track. Thumb in Border strong (`#2A2D33` dark, `#D5D8DD` light), one step stronger on hover (`#3A3E46` dark, `#B8BDC4` light).

## Logo - clear space

The logo is an ark seen from the bow with three slimes on board: the slimes are the agents. It keeps its own colours and never takes Signal. Use the supplied files as they are; never redraw, recolour, rotate or stretch them, and add no shadows or outlines.

- **Ground**: colour version on white or near-white, `-negativo` on dark. On a coloured ground, only a one-colour version.
- **Minimum size**: horizontal logo and full symbol from 48px of height. From 32 to 47px use `ark-icona-media-*`, below 32px `ark-icona-piccola-*`, with "Ark" as text beside it if needed.
- **Clear space**: at least a quarter of the symbol's height.

In the app it appears once, at the top of the project rail.

## Do's and Don'ts

**Do:**
- Let one idea lead each layout
- Keep Signal for what is alive, done or actionable, and only one Signal button per screen
- Set machine data in mono and human writing in Inter
- Group system notices into the collapsible log
- Separate columns by tone and a 1px hairline
- Show the real product (screenshots, UI) instead of abstract metaphors
- Check contrast: text at least 4.5:1, which is why light-theme accent text uses Signal ink

**Avoid:**
- Colours per agent or per role, illustrated avatars, emoji
- Gradients, glows, noise or texture overlays
- Coloured badges for counts or unread state (use a dot)
- Shadows on columns or rows (only the composer and floating menus get one)
- More than one weight per heading
- Letting icons outnumber real content
- Using the Decor grey for text

## Tactile depth

The interface is flat. Columns, rows and cards separate by surface tone and 1px borders, never by shadows. Depth is reserved for what floats: the composer (Ground ring plus a soft shadow), menus and dialogs (a stronger floating shadow). In the light theme, the selected segment of a segmented control is a white key with a 1px ring and a short soft shadow. Inputs inside the composer are borderless; the composer box is the field.

Icon-only actions need an accessible name and a tooltip; primary and destructive confirmation actions keep their labels.

Explanatory notes (what a field or section does, how a number is computed) sit behind a small info button next to the label they explain (`InfoTip`), so they take no room until asked for. Warnings, errors, status lines and empty states stay inline and visible.
