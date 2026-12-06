---
name: SoloLab
colors:
  background: '#ffffff'
  on-background: '#0a0a0a'
  surface: '#ffffff'
  surface-dim: '#f5f5f5'
  surface-bright: '#ffffff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#fafafa'
  surface-container: '#f5f5f5'
  surface-container-high: '#ececec'
  surface-container-highest: '#e5e5e5'
  on-surface: '#0a0a0a'
  on-surface-variant: '#737373'
  inverse-surface: '#222222'
  inverse-on-surface: '#f0efed'
  outline: '#a1a1a1'
  outline-variant: '#e5e5e5'
  surface-tint: '#171717'
  primary: '#171717'
  on-primary: '#fafafa'
  primary-container: '#2a2a2a'
  on-primary-container: '#f0efed'
  inverse-primary: '#e5e5e5'
  secondary: '#f5f5f5'
  on-secondary: '#171717'
  secondary-container: '#f5f5f5'
  on-secondary-container: '#171717'
  tertiary: '#1447e6'
  on-tertiary: '#fafafa'
  tertiary-container: '#ddebf1'
  on-tertiary-container: '#171717'
  error: '#e7000b'
  on-error: '#ffffff'
  error-container: '#fbe4e4'
  on-error-container: '#e7000b'
  surface-variant: '#f5f5f5'
typography:
  display-title:
    fontFamily: -apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 40px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: -apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif
    fontSize: 26px
    fontWeight: '700'
    lineHeight: 34px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: -apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif
    fontSize: 21px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: -apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 25px
    letterSpacing: -0.005em
  body-editorial:
    fontFamily: -apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 27px
    letterSpacing: '0'
  body-ui:
    fontFamily: -apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
    letterSpacing: '0'
  label-ui:
    fontFamily: -apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif
    fontSize: 12px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: '0'
  code-mono:
    fontFamily: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 23px
    letterSpacing: '0'
rounded:
  sm: 6px
  md: 8px
  DEFAULT: 10px
  lg: 10px
  xl: 14px
  2xl: 18px
  full: 9999px
spacing:
  unit: 4px
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  gutter: 12px
  margin-mobile: 16px
  margin-desktop: 24px
---

# Design System: SoloLab
**Project ID:** `5705068619355393647`

## 1. Visual Theme & Atmosphere

SoloLab is a calm, native-feeling macOS personal workbench uniting an AI coding cockpit, a Notion-inspired block note editor, and an infinite Excalidraw canvas under one quiet roof. Built on the shadcn/ui `radix-nova` foundation with Tailwind CSS v4, its visual philosophy is **monochrome restraint paired with tactile macOS craft**: almost the entire chrome lives in a disciplined achromatic scale so that code syntax highlighting, semantic diff markers, and user-authored notes carry the only color in the room.

The interface balances two distinct rhythms across its dual light/dark themes. In **Light Mode**, pure white canvases (`#ffffff`) sit inside a barely tinted alabaster window shell (`#fafafa`) with crisp hairline borders (`#e5e5e5`), creating a bright, paper-like studio. In **Dark Mode**, the app shifts into a custom low-glare charcoal hierarchy—deep graphite workspace (`#222222`), lifted slate-charcoal sidebars and cards (`#2a2a2a`), and warm parchment-white ink (`#f0efed`)—avoiding harsh pure black while preserving long-session reading comfort. On macOS Electron, native window vibrancy subtly bleeds through the top title bar and narrow left icon rail, framing an inner solid rounded-xl workspace panel that keeps dense content crisp and legible.

---

## 2. Color Palette & Roles

SoloLab manages color strictly through semantic OKLCH CSS tokens toggled via `.dark` on `<html>`. Both light and dark themes share the same functional grammar.

### Primary Foundation
- **Studio Pure White** (`#ffffff`) — Light mode primary canvas, editor background, cards, and popovers.
- **Alabaster Shell** (`#fafafa`) — Light mode sidebar, left navigation rail, and subtle outer chrome (`--sidebar`).
- **Whisper Neutral Surface** (`#f5f5f5`) — Light mode secondary fills, muted blocks, composer container, table headers, and hover washes (`--muted`, `--secondary`, `--accent`).
- **Crisp Hairline Gray** (`#e5e5e5`) — Light mode structural borders, dividers, and input strokes (`--border`, `--input`).
- **Deep Graphite Canvas** (`#222222`) — Dark mode primary workspace and note editor background (`oklch(0.252 0 0)`).
- **Elevated Charcoal Chrome** (`#2a2a2a`) — Dark mode sidebars, cards, and popover surfaces (`oklch(0.285 0 0)`).
- **Soft Slate Fill** (`#323232`) — Dark mode muted blocks, composer surface, and subtle hover states (`oklch(0.317 0 0)`).
- **Translucent White Hairline** (`rgba(255, 255, 255, 0.11)` / `0.16`) — Dark mode borders and input strokes that let layered charcoal planes separate cleanly without heavy lines.

### Accent & Interactive
- **Obsidian Ink Primary** (`#171717`) — Light mode primary action fills (solid buttons, active checkboxes) and dark mode text on primary buttons.
- **Chalk White Primary** (`#e5e5e5`) — Dark mode primary action fill paired with `#171717` text for inverted monochrome emphasis.
- **Focus Steel Ring** (`#a1a1a1` light / `#737373` dark) — Keyboard focus ring (`3px` at 50% opacity) ensuring clear accessibility without loud neon outlines.
- **Cobalt Sidebar Accent** (`#1447e6`) — Dark mode `--sidebar-primary` accent reserved for strong sidebar highlights.

### Typography & Text Hierarchy
- **Carbon Ink** (`#0a0a0a`) — Light mode primary headings, body text, and active UI labels.
- **Warm Parchment White** (`#f0efed`) — Dark mode primary foreground (`oklch(0.952 0.003 84.56)`), subtly warm-tinted to prevent halation on dark graphite.
- **Muted Pewter** (`#737373` light / `#a9a9a9` dark) — Secondary descriptions, timestamps, placeholders, list bullets, and inactive icons.
- **Subdued Sidebar Silver** (`#b6b6b6`) — Dark mode sidebar navigation text, stepping down visual weight so the main workspace remains the focal point until an item is active (`#f0efed`).

### Functional States
- **Signal Crimson** (`#e7000b` light / `#ff6467` dark) — Destructive buttons (`bg-destructive text-white` or translucent tint), validation errors, deleted diff lines, and macOS-style modal close dots.
- **Diff Addition Emerald** (`#16a34a` light / `#4ade80` dark) — Added lines in code diffs and update-ready indicator dots (`text-green-600 dark:text-green-400`).
- **Caution Amber** (`#d97706` light / `#fbbf24` dark) — Modified states and warning callouts (`text-amber-600 dark:text-amber-400`).
- **Editorial Callout Pastels (Light)** — Soft Notion-aligned tint washes for note callout cards: Gray `#ebeced`, Brown `#e9e5e3`, Red `#fbe4e4`, Orange `#f6e9d9`, Yellow `#fbf3db`, Green `#ddedea`, Blue `#ddebf1`, Purple `#eae4f2`, Pink `#f4dfeb` (automatically mapped to low-saturation dark OKLCH equivalents around `L=0.345–0.365` in dark mode).

---

## 3. Typography Rules

### Hierarchy & Weights
SoloLab relies on the native Apple/CJK system sans-serif stack (`-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Helvetica Neue", sans-serif`) for seamless macOS integration and crisp mixed Chinese/English rendering, paired with the system monospace stack (`ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`) for code blocks, diffs, terminal output, and inline code pills.

| Role | Size | Weight | Line Height | Tracking | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Page Title** | 32px (`2rem`) | 700 Bold | 1.25 | `-0.02em` | Note page main title |
| **Heading 1** | 26px (`1.625rem`) | 700 Bold | 1.30 | `-0.015em` | Major document sections, settings modal title (`24px` semibold) |
| **Heading 2** | 21px (`1.3125rem`) | 600 SemiBold | 1.35 | `-0.01em` | Subsection headers |
| **Heading 3** | 18px (`1.125rem`) | 600 SemiBold | 1.40 | `-0.005em` | Card group headings, note H3 |
| **Body Editorial** | 16px (`1rem`) | 400 Regular | 1.70–1.75 | `0` | BlockNote paragraphs and AI Markdown responses |
| **Body UI** | 14px (`0.875rem`) | 400–500 | 1.45 | `0` | Buttons, inputs, sidebar items, card body |
| **Code & Inline Pill** | 14px / `0.875em` | 400 Regular | 1.65 | `0` | Code blocks (tab-size 2) and translucent inline code chips |
| **Caption / Meta** | 12px (`0.75rem`) | 400–500 | 1.35 | `0` | Group labels, keyboard shortcut badges, file captions |

### Spacing Principles
- **Breathing Editorial Rhythm**: Long-form Chinese/English reading (Notes and Coding Markdown) uses generous `1.7–1.75` line-height, kerning enabled (`font-feature-settings: "kern" 1`), and grayscale antialiasing (`-webkit-font-smoothing: antialiased`) so dark-mode CJK strokes stay crisp rather than bloated.
- **Proportional Heading Cadence**: Document headings use generous top padding (`28px` for H1, `22px` for H2, `16px` for H3) and tight bottom padding (`4–6px`) to visually bind each heading to its following paragraph; the first heading in a document collapses its top margin to `4px`.
- **Tabular Numerals**: Ordered lists and usage metrics apply `font-variant-numeric: tabular-nums` for vertical alignment.

---

## 4. Component Stylings

### Buttons
- **Shape**: Consistent `rounded-lg` (`10px` base radius, stepping down to `8px` on `sm`/`xs` sizes); icon-only send/stop controls inside composers use `rounded-full`.
- **Sizing**: Compact desktop-native heights — `xs` (`24px`), `sm` (`28px`), `default` (`32px`, `px-2.5`, `gap-1.5`), `lg` (`36px`), with matching square icon variants (`size-6` to `size-9`).
- **Variants**:
  - *Primary*: Solid `#171717` (light) or `#e5e5e5` (dark) with inverted text, hovering to 80% opacity.
  - *Outline*: `1px` border with transparent/subtle surface fill, hovering into `--muted`.
  - *Secondary*: `--secondary` fill (`#f5f5f5` / `#323232`) with a subtle 5% foreground color-mix on hover.
  - *Ghost*: Borderless until hover (`--muted` wash), used heavily in toolbars and the navigation rail.
  - *Destructive*: Soft tinted crimson background (`10%` light / `20%` dark) with crimson text, or solid `bg-destructive text-white` for irreversible actions.
- **Interaction**: Tactile `1px` downward press (`active:translate-y-px`), pointer cursor on enabled interactive controls, and `3px` soft focus ring.

### Cards & Containers
- **Corner Radius**: `rounded-xl` (`14px`) for cards, workspace frame, and dialogs—slightly softer than buttons (`10px`) to establish container-vs-control hierarchy.
- **Borders & Elevation**: Flat, border-driven architecture instead of heavy drop shadows. Cards use a crisp `1px` ring (`ring-1 ring-foreground/10`) on `--card` surface; the main workspace frame uses `shadow-xs ring-1 ring-border`.
- **Padding**: Driven by `--card-spacing` (`16px` default, `12px` compact `sm` variant), with footers separated by a `1px` top border and a `50%` muted fill.

### Navigation
- **Outer macOS Window Chrome**: A `43px` (`h-10.75`) draggable top title bar (leaving `80px` left padding on macOS for traffic lights) paired with a `43px` (`w-10.75`) vertical left icon rail.
- **Module Rail**: Top-aligned module icons (Coding, Notes, Canvas) with bottom-aligned utilities (Screenshot, Settings + green update badge). Tooltips appear on the right with inline `<Kbd>` shortcut pills (`⌘1`, `⌘2`, `⌘3`, `⌘,`).
- **Internal Sidebars**: Solid `--sidebar` surface (`224px` / `w-56` in Settings; resizable split panes in Coding/Notes) with muted uppercase/small group headers and active items highlighted via `--sidebar-accent`.

### Inputs & Forms
- **Standard Input**: `32px` height (`h-8`), `rounded-lg` (`10px`), `1px` `--input` border, transparent fill in light mode (`bg-input/30` in dark mode), transitioning smoothly to a `3px` `--ring/50` halo on `focus-visible`.
- **Validation**: Invalid states shift border and ring to `--destructive` (`20%` light / `40%` dark).
- **Text Selection**: Disabled globally on macOS UI chrome (`user-select: none`) and explicitly enabled on inputs, contenteditable editors, and `[data-selectable]` content containers.

### Domain-Specific Components
- **AI Chat Composer (`Composer`)**: A signature rounded container (`rounded-xl` in Coding, `rounded-2xl` in default chat) with `--muted` fill and `1px` `--border`. Supports inline `@` / `/` atomic mention tokens, drag-and-drop file overlay (`bg-background/95`), real-time dimmed voice-transcription pending text, and circular send (`ArrowUp` / `CornerDownLeft`) or destructive stop (`Square`) action buttons.
- **BlockNote Editorial Callouts & Code Blocks**: Callout blocks wrap multi-paragraph content inside `rounded-[12px]` cards (`16px 20px` padding) with hover-revealed top-right color pickers across 10 semantic tints. Code blocks sit in `1px` bordered `--muted` frames with `14px` monospace text, collapsible views, and Shiki dual-theme highlighting.
- **Minimal Auto-Hiding Scrollbars & Scroll Fades**: Global `6px` pill scrollbars (10px track with 2px transparent inset) remain invisible until actively scrolling (`[data-scrolling="true"]`) or hovered. Coding message lists apply dual top-and-bottom CSS mask scroll fades so messages dissolve softly into the header and composer.

---

## 5. Layout Principles

### Grid & Structure
- **Desktop-First App Shell**: Full-viewport `h-dvh` flex shell (`TitleBar` top + `Rail` left + single `rounded-xl` `data-workspace-frame` content panel inset by `6px` on the right and bottom).
- **Resizable Multi-Pane Workbenches**: Coding and Notes use `react-resizable-panels` to split collapsible left navigation sidebars, central primary work areas, and optional right auxiliary panes (built-in browser, terminal, diff viewer, or notes panel).
- **Modal Architecture**: Three strict 4px-grid dialog widths—Small Confirmation (`420px`), Medium Form (`520px`), and Large Split-Sidebar Settings (`1000px` wide × `700px` tall, capped at `calc(100dvh - 2rem)`).

### Whitespace Strategy
- **4px Base Grid**: All spacing, icon sizes, toolbar heights, and modal widths derive from Tailwind's `4px` base unit (`--spacing`).
- **Chrome vs. Content Contrast**: Outer window chrome and toolbars stay tight and space-efficient (`4px–10px` gaps, `32px` controls) to maximize canvas area, while inner reading surfaces (Settings content `px-8 pt-8`, Note editor, Markdown chat stream) open up with comfortable breathing room.

### Alignment & Visual Balance
- **Left-Aligned Hierarchy**: Navigation, settings forms, document trees, and chat streams anchor cleanly to the left for fast scanning.
- **Surface Separation Without Clutter**: Visual depth relies on subtle luminance steps (`#ffffff` vs `#fafafa` vs `#f5f5f5` in light; `#222222` vs `#2a2a2a` vs `#323232` in dark) and hairline `1px` borders rather than heavy shadows or saturated fills.

### Responsive Behavior & Touch
- **Container-Aware Narrow Panes**: Embedded side panels (such as Notes inside the Coding right drawer) use CSS container queries (`@container (max-width: 560px)`) to tighten horizontal padding while preserving a `48px` left gutter for block drag handles.
- **Adaptive Modals**: The Settings modal collapses its `224px` left sidebar into a horizontal scrollable nav strip below the `sm` (`640px`) breakpoint.
- **Reduced Motion & Contrast**: All mascot animations and launch transitions disable cleanly under `prefers-reduced-motion: reduce`; native macOS vibrancy falls back to solid `--sidebar` under `prefers-reduced-transparency: reduce`; scrollbars increase opacity under `prefers-contrast: more`.

---

## 6. Design System Notes for Stitch Generation

### Language to Use
Describe SoloLab interfaces as **"a quiet, native macOS personal workbench with monochrome restraint, hairline borders, and subtle surface elevation."** Emphasize **"crisp neutral grays," "warm parchment-white text on deep graphite charcoal (dark mode)"** or **"pure studio white framed by an alabaster macOS window shell (light mode),"** **"compact 32px desktop controls,"** and **"generous editorial reading line-height for mixed CJK and English text."** Avoid decorative gradients, glossy neon accents, or heavy drop shadows.

### Color References
- **Light Mode**: Studio Pure White (`#ffffff`) main workspace, Alabaster Shell (`#fafafa`) sidebar/rail, Whisper Neutral (`#f5f5f5`) muted surfaces and composer, Crisp Hairline (`#e5e5e5`) borders, Obsidian Ink (`#171717`) primary buttons, Carbon Ink (`#0a0a0a`) primary text, Muted Pewter (`#737373`) secondary text, Signal Crimson (`#e7000b`) destructive actions.
- **Dark Mode**: Deep Graphite (`#222222`) main workspace, Elevated Charcoal (`#2a2a2a`) sidebar and cards, Soft Slate (`#323232`) muted blocks and composer, translucent white hairline borders, Chalk White (`#e5e5e5`) primary buttons with `#171717` text, Warm Parchment White (`#f0efed`) primary text, Muted Silver (`#a9a9a9`) secondary text, Signal Crimson (`#ff6467`) errors.

### Component Prompts
1. **Desktop Coding Workbench Shell**: *"Design a macOS desktop AI coding workbench in dark mode with a narrow 43px left icon rail and subtle top title bar in Elevated Charcoal (`#2a2a2a`) framing a rounded-xl Deep Graphite (`#222222`) workspace with a crisp hairline border. Include a collapsible left session sidebar, a clean central Markdown conversation stream with Warm Parchment White (`#f0efed`) typography and translucent inline code pills, and a bottom rounded-xl Soft Slate (`#323232`) chat composer with inline `@mention` chips and a circular monochrome send button."*
2. **Settings Modal with Split Sidebar**: *"Design a 1000px-wide macOS desktop preferences modal with a 224px left navigation sidebar in Alabaster Shell (`#fafafa`) featuring grouped navigation items ('Personal', 'Coding') and a pure white (`#ffffff`) scrollable right content pane. Use compact 32px controls, 10px rounded inputs and buttons, hairline `#e5e5e5` borders, and a macOS-style crimson close dot in the top-left corner."*
3. **Editorial Block Note Canvas**: *"Design a calm, Notion-inspired local note editor canvas in Light Mode (`#ffffff`) with a 32px bold page title, relaxed 16px body copy, a soft pastel blue (`#ddebf1`) rounded callout card containing nested paragraphs, and a `1px` bordered Whisper Neutral (`#f5f5f5`) monospace code block with clean syntax highlighting."*

### Incremental Iteration
- **Start with the shell first**: Lock in the outer `TitleBar + Left Rail + Rounded-XL Workspace Frame` silhouette before detailing inner panes.
- **Keep color strictly functional**: When iterating on screens, strip away any decorative blue/purple gradients and pull interactive states back to monochrome neutral washes (`#f5f5f5` / `#323232`), reserving green, amber, and red exclusively for diff lines, status dots, and destructive actions.
- **Verify both themes**: After finalizing layout and density in one mode, test the alternate theme using the exact luminance steps (`#ffffff` → `#fafafa` → `#f5f5f5` vs `#222222` → `#2a2a2a` → `#323232`) to preserve visual hierarchy.
