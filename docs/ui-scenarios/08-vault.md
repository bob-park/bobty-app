# 08-vault: Servers, folders, keys, snippets

- Priority: P0
- Preconditions: a test app with its own data folder and keychain items, never the installed app's: an `identifier` and `BOBTY_KEYCHAIN_SUFFIX` of the same new name ([development](../development.md#테스트용-ssh-서버)).

  ```bash
  BOBTY_KEYCHAIN_SUFFIX=uitest mise exec -- yarn dotenv -e .env.development.local -- yarn tauri dev --config '{"identifier":"com.bobpark.bobty.uitest"}'
  ```

  Test SSH server running. Vault tab shown, `vault.all` chosen in the folder tree.

## Steps
1. `vault.addServer`: leave the address empty and save. Then fill name `Test`, address `127.0.0.1`, port `2222`, user `bob`, password `hunter2`, tag `lab`, and save.
2. Type `lab` in the search field, then clear it. Switch to the list view and back.
3. Edit the server, change its name and press `escape`; answer `common.cancel`, then press the panel's `common.close` (X) and answer `vault.discard`. Edit it again, change the name, press `common.cancel` and answer `vault.discard`. Open it once more and press `escape` without changing anything. Edit it again, click into `vault.password`, replace the password with `hunter3` and save. Open the editor again and press the field's eye button. Connect.
4. Folders: with `vault.all` chosen press `vault.newFolder` (tree header) and name it `Ops`. Open `Ops`, make `Web` in it, open `Web`, make `Blue` in it. Collapse and expand `Ops` in the tree with the arrow keys.
5. Drag the `Test` card onto `Web` in the tree. Drag the `Blue` folder card onto `vault.all`. Drag `Test` onto `Ops` in the path above the list; then onto `Test`'s own folder; press `escape` during a drag.
6. Keyboard: focus `Test`, press `cmd+x` (`ctrl+x`), open `Web`, press `vault.moveHere`. Again with `cmd+v` (`ctrl+v`), and once more ending with `escape`. Then without the keyboard: open the menu `vault.menuOf` `Test` on its card, choose `vault.move`, open `Ops`, press `vault.moveHere`, then move it back into `Web` the same way; open `Web`, choose `vault.move` in the menu of its header, open `vault.all`, press `vault.moveHere`, then move `Web` back into `Ops` the same way.
7. With `vault.all` chosen, drag the `Blue` folder card onto `Web` in the tree; `Test` is in `Web` from step 6. Open `Web`, press `vault.deleteItem` `Web` in the header, cancel, then delete.
8. Keys: generate one, then import a protected key with a wrong passphrase, then the right one.
9. Edit `Test`, switch to `vault.sshKey`, open `vault.key`. Type part of a key name in `vault.searchKeys`, then text no key has, then clear it. Press `escape`, open it again, pick a key with the arrow keys and `enter`. Save.
10. Choose the key in the Keys list. Show and copy the private key and the passphrase; copy the public key.
11. `vault.editKey`: change the name and press X, answer `vault.discard`; do the same with `escape` and with Cancel. Then rename it and save. Edit again, paste another private key, save. Edit again, empty the private key, save.
12. `vault.exportKey`, save the file; check it with `ls -l` and `ssh-keygen -y -f`.
13. Snippets: add one. Known hosts: open the screen.
14. Choose `vault.sftp` in the server's menu, go back to the Vault, then delete the server.
15. Drag the sidebar's right edge, then focus it and press the arrow keys. Do the same with the folder tree's edge (`vault.resizeFolders`). Hide the sidebar with its button in the title bar and show it with `cmd+b` (`ctrl+shift+b`). Restart the app.
16. Menus: right-click a server card, a list row, a folder card and a folder in the tree, then press the `...` (`vault.menuOf`) of each. Right-click near the bottom right corner. Focus a card and press `shift+F10`; use the arrow keys, `home`, `end`, `escape`. Open a menu, press the name at its top, then `escape`.
17. Duplicate a server with a saved password from its menu: type the new last number of its IP address and press `enter`. Duplicate it again and press `common.cancel`. Change the name of a server in the editor, then choose `vault.duplicate` in the menu of another one. Edit a server, press `vault.duplicate` in the panel, then `escape`.
18. Open one folder. In the tree, duplicate another one that has a folder and a server inside, then delete the copy. Choose `vault.addServer` in the menu of a folder inside another one, delete that folder in the tree, fill in the form and save.

## Expected
- Step 1: the first save keeps the panel open with an error at the address field; the second closes it and the server appears.
- Step 2: only `Test` is listed while searching, whatever folder is open.
- Step 3: with unsaved edits, `escape`, X and Cancel ask `vault.discardTitle` (as opening another item, Duplicate and a move do); Cancel in the question keeps the editor and the edit, `vault.discard` closes it and the name stays as it was. Without edits the panel closes without asking. After it closes, the focus is back on the button that opened it. The password field shows a fixed row of dots until it is entered; then it holds the saved password, ready to edit. There are no Replace/Remove buttons and no "Saved" text. The eye button shows `hunter3`, and the server logs in with it. Emptying the field and saving removes the saved password (a login then asks).
- Step 4: the tree shows `Blue` inside `Web` inside `Ops`, each one level further in; the dialog for `Web` says `vault.newFolderIn` "Created in “Ops”." / "“Ops” 안에 만들어요.". Right expands, left collapses, `enter` opens.
- Step 5: only places it may go are highlighted while dragging, and the card or row being dragged follows the pointer. `Test` lands in `Web`, `Blue` at the top. Its own folder and `escape` change nothing. Counts in the tree include servers in folders below.
- Step 6: `vault.moving` shows in a bar; `vault.moveHere` and `cmd+v` move it (`vault.moved`), `escape` leaves it where it was. `vault.move` shows the same bar; `Test` lands in `Ops` and then back in `Web`; `Web` at the top and then back in `Ops`.
- Step 7: the dialog names what moves and where (`vault.deleteFolderBody`: "1 folder and 1 server inside move to “Ops”. Nothing in it is deleted."); Cancel keeps it. After deleting, `Ops` is shown with `Blue` and `Test` in it.
- Step 8: the key appears with its type and public key; the wrong passphrase shows `errors.KEY_PASSPHRASE_WRONG` next to the passphrase field.
- Step 9: the list shows only names containing the text, case ignored; with no match `vault.noKeyFound`. The first `escape` closes only the list, not the panel.
- Step 10: the details show `vault.keyServers` (here `Test`), the fingerprint, `vault.publicKey`; the private key is hidden until its eye button is pressed. The passphrase row shows only for a key that has one.
- Step 11: X, `escape` and Cancel ask `vault.discardTitle` and then go back to the key's details, which stay open. The rename shows at once. With a server using it, the other key asks first (`vault.replaceKeyTitle`, naming `Test`); after Replace the fingerprint and public key change. Saving with the private key emptied shows `vault.required` at that field and saves nothing.
- Step 12: the file is `-rw-------`, named after the key, and gives the public key shown in the details.
- Step 14: the SFTP tab opens with that server on the right. A dialog names the server; Cancel keeps it.
- Step 15: the sidebar width follows between 140 and 280 px, the tree between 140 and 360 px; widths, opened folders and visibility survive the restart.
- Step 16: both ways open the same menu and neither connects, opens a folder or starts a drag. All of it is inside the window. After `escape` the focus is back where it was.
- Step 17: the "Add server" panel opens with the values of the server, the name `vault.copyName` (empty when the server is named by its address) and the last number of the address selected. The copy logs in with the same password. Cancel leaves no copy. With unsaved edits it asks `vault.discardTitle` first. After `escape` the focus is back where the edit was opened. A server whose password was dropped by a reset says `vault.passwordNotCopied` at the field.
- Step 18: `vault.duplicateFolderBody` names what is copied; the copy is next to the folder and has everything in it. The open folder stays open during both. The new server is in the folder above the deleted one.
- After the first connection, the server's icon is the logo of its system, everywhere the server is listed.
- No `role="alert"` except in steps 1 and 8.

## UX checks
- At 900×600, does nothing overlap or get cut off? With the editor open the tree hides and the path and folder cards still move between folders.
