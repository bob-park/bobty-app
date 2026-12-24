# 10-shortcuts: Changeable shortcuts and server search

- Priority: P0
- Preconditions: as 09-terminal, one terminal open. Note changed shortcuts so they can be restored.

## Steps
1. `cmd+k` / `ctrl+shift+k`: type `test`, `return`.
2. Try each default from the design spec: split, next and previous pane and tab, pane to a new tab, tab next to its neighbor, clear, new tab, close pane.
3. Settings → Shortcuts: record `cmd+t` / `ctrl+shift+t` for `shortcuts.actions.clear`, then cancel. Record `cmd+l` / `ctrl+shift+p` instead.
4. Use the new key in the open main window.
5. Record `ctrl+d` for copy, then `shortcuts.resetAll`.

## Expected
- Step 1: the palette opens with the search field focused and opens a new tab.
- Step 2: each works with the Korean input source on, too. Clear keeps the line being typed and sends nothing.
- Step 3: `shortcuts.conflict` names the other action and offers `shortcuts.move`; nothing changes on cancel.
- Step 4: works without a restart.
- Step 5: `shortcuts.warnCtrlLetter`, then every default is back.

## UX checks
- Is it clear that a row is waiting for keys?
