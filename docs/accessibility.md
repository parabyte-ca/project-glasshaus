# Accessibility

LANTIX Projex targets **WCAG 2.1 level AA**.

## How it is checked

- **Automated (every CI run):** the Playwright suite in [`e2e/`](../e2e) runs
  [axe-core](https://github.com/dequelabs/axe-core) with the WCAG 2.0/2.1 A and AA rules on every main
  screen, sign-in, home, all five project layouts, the task drawer, report and settings, account, time,
  workload, dashboards, portfolios, goals, every admin tab, the command palette and the shortcut help ,
  in both light and dark themes, plus a phone-sized viewport (which also checks nothing scrolls
  sideways). Any violation fails the build.
- **Keyboard tests:** skip link, focus trapped in dialogs and returned on close, shortcuts and the
  palette.
- **Unit tests** use accessible queries (roles and labels), so unlabelled controls fail them.
- **Lint:** `eslint-plugin-jsx-a11y` in `make check`.

Automated tools find roughly a third of issues. Before a release, also check by hand:

- [ ] Every flow with the keyboard only (Tab, Shift+Tab, Enter, Space, arrows, Esc).
- [ ] A screen reader (NVDA + Firefox, or VoiceOver + Safari) on sign-in, creating and editing a task,
      the board, timeline and the command palette.
- [ ] 200 % and 400 % zoom (reflow at 320 CSS px), and Windows high-contrast mode.
- [ ] `prefers-reduced-motion` and dark mode.

## Built in

- Landmarks, a skip link, one `h1` per page and labelled form controls. Each page names the browser
  tab, and moving to another page puts focus on its heading.
- Visible focus indicators; dialogs (task drawer, palette, shortcut help, confirmations) trap focus and
  return it. Escape closes only the topmost layer, popovers and tips included, and leaving the task
  drawer saves the field being edited. When the control you used goes away (an approved suggestion, a
  removed row), focus moves to the nearest control still on the page instead of the top of the page.
- Destructive or far-reaching actions (deletes, revoking tokens, role changes, removing people) ask
  first in an in-app dialog whose button names the action.
- Short confirmations and background errors appear as toasts in always-present live regions. Errors stay
  until closed; a toast with an action (such as **Undo**) stays for 10 seconds.
- Leaving a page with unsaved changes (report builder, project assistant settings, directory sync) asks
  first.
- When the server can't be reached, is updating or is busy, messages say so in plain words.
- Tabs use arrow keys, Home and End with a single tab stop.
- Errors from the server mark the field they belong to (`aria-invalid`, message linked with
  `aria-describedby`).
- Date fields save when you leave them or press Enter (Escape restores the saved date), so partly
  typed dates are never stored.
- On phones a tab bar (Home, My tasks, Time, Dashboards) sits at the bottom, and its **More** button
  (`aria-expanded`) opens the full menu as a drawer: focus moves into it, Escape closes it, and it is hidden
  from assistive technology while closed. Buttons and menu links are at least 44 px tall. Wide tables scroll inside a labelled region.
- Board cards move with Alt+arrow keys or each card's **Move** menu (which also works on touch); focus
  follows the card and the move is announced. Timeline bars move and resize with arrow keys or by
  dragging on touch screens, and each move is announced. On phones the calendar is an agenda list.
  Charts have data tables.
- Small controls are at least 24 × 24 px; *Reduce motion* turns off animation and smooth scrolling.
- Scrolling regions (board, table, timeline, wide tables) are focusable so they scroll with the keyboard.
- Colour is never the only signal (status names, severity labels, text with every chart colour); text
  contrast is at least 4.5:1 in both themes and in every colour palette. The palettes live in `frontend/src/index.css` (`@theme`);
  the comment there lists the text and background pairs it was checked for.
- Keyboard shortcuts are single keys only outside text fields and can be ignored entirely; everything
  has a visible control too. Press **?** for the list.

## Reporting a problem

Open an issue with the screen, what you expected, and your browser and assistive technology.
