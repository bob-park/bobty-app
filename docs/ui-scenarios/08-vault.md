# 08-vault: Servers, keys, snippets

- Priority: P0
- Preconditions: app running with its own data folder ([development](../development.md#테스트용-ssh-서버)). Vault tab shown.

## Steps
1. `vault.addServer`: leave the address empty and save. Then fill name `Test`, address `127.0.0.1`, port `2222`, user `bob`, password `hunter2`, tag `lab`, and save.
2. Type `lab` in the search field, then clear it. Switch to the list view and back.
3. Edit the server, change its name, open the folder dropdown and press `escape`, then press `escape` again. Show the saved password with the eye button.
4. Keys: generate one, then import a protected key with a wrong passphrase.
5. Snippets: add one. Known hosts: open the screen.
6. Press the server's `vault.openFiles` button, go back to the Vault, then delete the server.
7. Drag the sidebar's right edge, then focus it and press the arrow keys. Hide the sidebar with its button in the title bar and show it with `cmd+b` (`ctrl+shift+b`). Restart the app.

## Expected
- Step 1: the first save keeps the panel open with an error at the address field; the second closes it and the server appears.
- Step 2: only `Test` is listed while searching, whatever folder is open.
- Step 3: the first `escape` closes only the list; at the second a dialog asks before the change is lost. The saved password shows on click and is hidden again when the panel opens the next time.
- Step 4: the key appears with its type and public key; the import shows `errors.KEY_PASSPHRASE_WRONG` next to the passphrase field.
- Step 6: the SFTP tab opens with that server on the right. A dialog names the server; Cancel keeps it.
- Step 7: the width follows, between 140 and 280 px; width and visibility survive the restart.
- After the first connection, the server's icon is the logo of its system, everywhere the server is listed.
- No `role="alert"` except in steps 1 and 4.

## UX checks
- At 900×600, does nothing overlap or get cut off?
