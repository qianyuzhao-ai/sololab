---
name: SoloLab v3.0
colors:
  background: '#ffffff'
  on-background: '#000000'
  surface: '#ffffff'
  surface-dim: '#f3f3f3'
  surface-bright: '#ffffff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f9f9f9'
  surface-container: '#f3f3f3'
  surface-container-high: '#ebebeb'
  surface-container-highest: '#e5e5e5'
  surface-variant: '#f3f3f3'
  on-surface: '#000000'
  on-surface-variant: '#646464'
  inverse-surface: '#111111'
  inverse-on-surface: '#ffffff'
  outline: '#a6a6a6'
  outline-variant: '#e8e8e8'
  surface-tint: '#202020'
  primary: '#202020'
  on-primary: '#ffffff'
  primary-container: '#191919'
  on-primary-container: '#fcfcfc'
  inverse-primary: '#fcfcfc'
  secondary: '#f3f3f3'
  on-secondary: '#000000'
  secondary-container: '#f9f9f9'
  on-secondary-container: '#646464'
  tertiary: '#3e63dd'
  on-tertiary: '#ffffff'
  tertiary-container: '#e8eefb'
  on-tertiary-container: '#3e63dd'
  error: '#dc3e42'
  on-error: '#ffffff'
  error-container: '#fbe8e8'
  on-error-container: '#dc3e42'
typography:
  display-title:
    fontFamily: Inter, -apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 40px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Inter, -apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Inter, -apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif
    fontSize: 21px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Inter, -apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 22px
    letterSpacing: -0.01em
  body-editorial:
    fontFamily: Inter, -apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 27px
    letterSpacing: '0'
  body-ui:
    fontFamily: Inter, -apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 24px
    letterSpacing: '0'
  nav-item:
    fontFamily: Inter, -apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif
    fontSize: 13px
    fontWeight: '500'
    lineHeight: 18px
    letterSpacing: '0'
  label-ui:
    fontFamily: Inter, -apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif
    fontSize: 12px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: '0'
  eyebrow:
    fontFamily: Inter, -apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif
    fontSize: 11px
    fontWeight: '600'
    lineHeight: 14px
    letterSpacing: 0.04em
  code-mono:
    fontFamily: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 22px
    letterSpacing: '0'
rounded:
  sm: 4px
  md: 6px
  DEFAULT: 8px
  lg: 8px
  xl: 12px
  2xl: 16px
  3xl: 24px
  full: 9999px
spacing:
  unit: 4px
  xs: 4px
  gutter: 6px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  margin-mobile: 16px
  margin-desktop: 24px
---

# Design System: SoloLab v3.0
**Project ID:** `12370052794359734782`

## 1. Visual Theme & Atmosphere

SoloLab v3.0 is a local-first macOS personal AI workbench designed around an **Oreo minimalist monochrome palette paired with native Apple floating cards**. Almost the entire interface lives in disciplined black, white, and neutral grays so that user content—AI coding streams, diffs, notes, and voice interactions—commands full attention. Decorative brand gradients and ornamental color blocks are strictly avoided; color is reserved exclusively for semantic states (progress, success, warning/approval, error/destructive, code diffs, and note callouts).

Both Light and Dark modes preserve an unmistakable three-tier depth hierarchy through surface luminance, single `1px` translucent hairline borders, and pure diffused drop shadows (never stacked double borders). In **Light Mode**, pure white floating cards (`#ffffff`) rest inside a whisper-light alabaster base (`#f9f9f9`) with crisp `rgba(0,0,0,0.09)` borders. In **Dark Mode**, a calibrated three-step charcoal ladder separates the main floating card (`#111111`), the elevated window base and sidebar (`#191919`), and lifted overlays/cards (`#222222`)—ensuring clear structural layering even when shadows are subtle.

---

## 2. Color Palette & Roles

### Primary Foundation
- **Pure Canvas White / Deep Obsidian Card** (`#ffffff` light / `#111111` dark) — Primary floating card canvas and main reading surface (`--background`).
- **Alabaster Base / Elevated Charcoal Shell** (`#f9f9f9` light / `#191919` dark) — Window shell, sidebar background, and pill input track (`--surface-elevated` / `--sidebar`).
- **Floating Surface White / Lifted Slate** (`#ffffff` light / `#222222` dark) — Popovers, dropdown menus, dialogs, and raised cards (`--card` / `--popover` / `--surface`).
- **Soft Neutral Fill / Charcoal Muted** (`#f3f3f3` light / `#222222` dark) — User message bubbles, segmented control tracks, code block surfaces, and secondary tags (`--secondary` / `--muted`).
- **Subtle Hover Wash** (`rgba(0,0,0,0.05)` light / `rgba(255,255,255,0.06)` dark) — Sidebar rows, menu items, and list hover/active fills (`--accent`).
- **Single Hairline Border** (`rgba(0,0,0,0.09)` light / `rgba(255,255,255,0.11)` dark) — Floating card edges, dividers, and overlay strokes (`--border`).
- **Control Input Stroke** (`rgba(0,0,0,0.12)` light / `rgba(255,255,255,0.15)` dark) — Text inputs and select triggers (`--input`).

### Accent & Interactive
- **Oreo Obsidian Primary / Crisp Chalk Primary** (`#202020` light / `#fcfcfc` dark) — Primary buttons, send/stop main actions, and active toggles (`--primary`).
- **Inverse Primary Ink** (`#ffffff` light / `#000000` dark) — Text and icons placed on primary actions (`--primary-foreground`).
- **Focus Ring** (`rgba(0,0,0,0.35)` light / `rgba(255,255,255,0.45)` dark) — Subtle keyboard focus halo (`--ring`).

### Typography & Text Hierarchy
- **Pure Ink / Pure White** (`#000000` light / `#ffffff` dark) — Headings, body copy, and active navigation labels (`--foreground`).
- **Graphite Secondary / Silver Secondary** (`#646464` light / `#b4b4b4` dark) — Supporting descriptions, secondary buttons, and default sidebar navigation (`--muted-foreground`).
- **Ash Tertiary** (`#838383` light / `#7b7b7b` dark) — Section eyebrows, timestamps, counters, and low-emphasis metadata (`--text-tertiary`).
- **Muted Placeholder** (`#8d8d8d` light / `#6e6e6e` dark) — Input placeholder text (`--text-placeholder`).

### Functional Status & Semantic Colors
- **Progress Cobalt** (`#3e63dd`, subtle `rgba(62,99,221,0.12)`) — Active agent running dots, live progress indicators, and info badges (`--status-progress`).
- **Success Teal** (`#12a594`, subtle `rgba(18,165,148,0.12)`) — Connected MCP servers, authorized status, and completed tasks (`--status-success`).
- **Warning Amber-Orange** (`#ef5f00`, subtle `rgba(239,95,0,0.12)`) — Tool approval cards, pending OAuth authorization, and high context usage warnings (`--status-warning`).
- **Error Crimson** (`#dc3e42`, subtle `rgba(220,62,66,0.12)`) — Destructive confirmations (solid red button with white text), delete actions, and error banners (`--status-error` / `--destructive`).
- **Code Diffs** — Green (`#16a34a` / `#4ade80`) for additions, Red (`#dc2626` / `#f87171`) for deletions, Amber (`#d97706` / `#fbbf24`) for modifications.
- **Note Callout Pastels** — 9 soft Notion-aligned light washes (Gray `#ebeced`, Brown `#e9e5e3`, Red `#fbe4e4`, Orange `#f6e9d9`, Yellow `#fbf3db`, Green `#ddedea`, Blue `#ddebf1`, Purple `#eae4f2`, Pink `#f4dfeb`) with low-saturation dark OKLCH counterparts (`L ≈ 0.27–0.29`).

---

## 3. Typography Rules

### Font Families & Character
- **UI & Editorial Sans**: Native Apple/CJK system stack (`-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Helvetica Neue", sans-serif`), represented by **Inter** in Figma/Stitch specifications. Kerning (`"kern" 1`) and grayscale antialiasing are enabled so mixed Chinese/English copy stays crisp in dark mode.
- **Code & Technical Mono**: System monospace (`ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`) for code blocks, inline code pills, file paths, and numeric telemetry.

### Fixed UI & Reading Hierarchy
| Role | Size | Weight | Line Height | Tracking | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Notes Page Title** | `32px` | `700` Bold | `1.25` | `-0.02em` | BlockNote document title |
| **Page Title** | `22px–24px` | `600` SemiBold | `1.3` | `-0.015em` | New chat empty state, Settings headers |
| **Dialog Title** | `15px` | `600` SemiBold | `1.4` | `-0.01em` | Modal & alert dialog headings |
| **Notes Body** | `16px` | `400` Regular | `1.70` | `0` | Relaxed long-form editorial notes (H1 `26px` → H2 `21px` → H3 `18px`) |
| **Coding Stream** | `14px` default (`12px` compact / `16px` large) | `400` Regular | `1.75` (`1.5` input) | `0` | AI chat responses, bubbles, composer |
| **Nav & Menus** | `13px` | `400–500` | `1.4` | `0` | Sidebar rows, menu items, breadcrumbs, dialog descriptions |
| **Controls & Meta** | `12px` | `400–500` | `1.35` | `0` | Compact buttons, select triggers, composer meta bar |
| **Eyebrow & Micro** | `11px` | `600` / `400` | `1.3` | `0.04em` | Uppercase group labels (`GENERAL`, `AI & AGENTS`), timestamps, badges |
| **Code Block** | `13px` default (`11px` compact / `14px` large) | `400` Regular | `1.65` | `0` | Syntax-highlighted code and diffs |

---

## 4. Component Stylings

### Shapes & Concentric Radius (`--radius: 8px`)
- **Micro (`4px` / `rounded-sm`)**: Inline code chips, tiny tags.
- **Compact (`6px` / `rounded-md`)**: Small icon buttons, compact badges, inner nested pills.
- **Standard Control (`8px` / `rounded-lg`)**: Buttons, inputs, select triggers, sidebar rows, menu items.
- **Floating Containers (`12px` / `rounded-xl`)**: Workspace floating cards, dropdown menus, popovers, settings group cards. Inner corner tabs maintain ~`6px` inset padding for concentric corner harmony.
- **Modals (`16px` / `rounded-2xl`)**: Dialogs, alert dialogs, window outer frame.
- **Pills (`24px` / `rounded-3xl` & `9999px` / `rounded-full`)**: Prompt Composer pill shell, segmented pills, resize grabber pill (`3×32px`), circular send/stop controls, status dots.

### Elevation & Borders (Pure Drop Shadow, Single Hairline Stroke)
Never combine an outer `0 0 1px` shadow ring with a CSS border. Every elevated surface uses **one** `1px` `border-border/80` stroke plus a clean drop shadow:
- **Default**: Subtle lift (`0 4px 16px rgba(0,0,0,0.04)` light / `0.28` dark) for standard cards.
- **Active**: Dragged or active elements (`0 6px 12px rgba(0,0,0,0.06)` light / `0.36` dark).
- **Floating**: Dropdowns, selects, popovers, and Context Ring popover (`0 6px 24px rgba(0,0,0,0.08)` light / `0 8px 28px rgba(0,0,0,0.5)` dark).
- **Overlay**: Modal dialogs and image previews (`0 12px 48px rgba(0,0,0,0.12)` light / `0 16px 48px rgba(0,0,0,0.64)` dark).

### Core Primitives
- **Buttons**: Compact desktop heights (`24px` xs, `28px` sm, `32px` default, `36px` lg), `8px` corners, subtle `1px` active press. Primary uses `#202020`/`#fcfcfc` inverted Oreo contrast; destructive confirmations use solid `#dc3e42` with white text; ghost/outline use translucent hover washes.
- **Menus & Popovers**: `rounded-xl`, `4px` padding, `bg-popover`, `13px` items with `rounded-lg` highlights, `14px` icons at `stroke-width: 1.6`, inset dividers, and `#dc3e42` destructive rows. Optional native macOS Liquid Glass style (`backdrop-filter: blur(32px) saturate(190%)`, `14px` radius).
- **Dialogs & AlertDialogs**: `rounded-2xl`, `20px` padding, `15px` SemiBold title, `13px` muted description, and a clean right-aligned action footer with **no** top divider line and **no** gray footer slab.
- **Icons**: `lucide-react` throughout; `14px–16px` with `1.6px` stroke width in sidebars and menus for refined visual lightness.

### Domain-Specific AI Workbench Components
- **3-Tier Pill Prompt Composer**: Fixed at the bottom of the card even in empty states. Upper lightweight context row (project/branch), middle `rounded-3xl` pill input (`+` attachment left, mic + primary action right), lower meta row (model/thinking/permission selector left, circular **Context Ring** token meter right).
- **Distinct Dual Stop Controls**: When the agent is running while voice input is active, voice stop (inline red dot/waveform pill) and agent abort (high-contrast monochrome square button) are visually and spatially distinct.
- **Collapsible Thinking & 3-State Execution Plan**: Thinking traces render with a thin vertical rule and muted secondary text; Execution Plan cards show live progress while running, collapse to a single summary bar on completion, and expand detailed tool traces on click.
- **Interactive Questionnaire & Compact Summary**: Agent questions render as clean selectable option cards that collapse into a compact submitted summary card after confirmation.

---

## 5. Layout Principles

- **Always-Floating Card Skeleton**: Every primary view—single pane, up to 4-pane split view, right utility pane (Terminal/Git/Files/Browser/Notes/Canvas), and Settings—lives inside an independent `rounded-xl` floating card with a uniform `6px` outer margin (`p-1.5`).
- **Unified `260px` Sidebar**: Single calm sidebar with secondary-gray default text and `1.6` stroke icons; only the active item rises to high-contrast primary ink. Supports drill-down views for Notes and Canvas.
- **Header & Traffic-Light Alignment**: Sidebar header is `44px`; card inner header is `38px` (`6px` margin + `38px` = `44px`) with **no** bottom border line—content dissolves softly via top/bottom scroll-fade masks.
- **Split-Pane Pill Grabbers**: Between adjacent floating cards only (never on the sidebar edge), a `10px` gutter holds a centered `3×32px` pill resize handle.
- **Content Width & Controls**: Semantic reading widths (`Standard 720px`, `Wide 960px`, `Ultra-wide 1200px`, `Full`) and compact `<Select>` dropdowns for multi-option settings rather than wide button rows.
- **Auto-Hiding Minimal Scrollbars & Accessibility**: `6px` pill scrollbars appear only during scroll/hover (or hide completely when configured), with full `prefers-reduced-motion` and `prefers-reduced-transparency` fallbacks.

---

## 6. Design System Notes for Stitch Generation

### Language to Use
Describe interfaces as **"an Oreo minimalist monochrome Apple-native AI workbench with independent rounded-xl floating cards, single 1px translucent hairline borders, and pure diffused elevation shadows."** Emphasize **pure white (`#ffffff`) cards on alabaster (`#f9f9f9`) in Light Mode** or **three-tier charcoal (`#111111` card / `#191919` shell / `#222222` overlay) in Dark Mode**, **high-contrast monochrome `#202020` / `#fcfcfc` primary buttons**, **thin `1.6px` Lucide icons**, and **strictly functional semantic color accents (`#3e63dd` progress, `#12a594` success, `#ef5f00` approval, `#dc3e42` destructive)**. Avoid decorative gradients, purple/neon AI glows, double borders, and gray modal footer slabs.

### Adapting to Mobile / iOS Screens
When applying SoloLab v3.0 to iOS AI Agent screens in this project:
- Keep the exact **Oreo monochrome surface hierarchy** (`#ffffff` / `#f9f9f9` / `#f3f3f3` in Light; `#111111` / `#191919` / `#222222` in Dark) and identical semantic status dots (`#3e63dd`, `#12a594`, `#ef5f00`, `#dc3e42`).
- Translate the **3-tier pill Prompt Composer** into a bottom-anchored floating `rounded-3xl` capsule with attachment (`+`), voice waveform, and high-contrast monochrome send/stop controls.
- Keep headers borderless with subtle scroll fades, use `rounded-xl` (`12px`) cards and `rounded-2xl` (`16px`) sheets/dialogs, maintain `14px–16px` readable CJK/English body copy (`1.65–1.75` line-height), and reserve vivid color purely for live voice/agent state indicators and approvals.
