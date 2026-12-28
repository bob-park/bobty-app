# 11-sftp: Files and transfers

- Priority: P0
- Preconditions: as 08-vault, with the test server saved. A local folder with a file of about 500 MB, a small text file, a file with a Korean name, and a folder of 1,000 small files that also holds a symbolic link.

## Steps
1. SFTP tab: choose the server from the list in the right pane, by search and through a folder. Press its name to change it, then go back. Go through folders by double-click, `return`, `cmd+up` and the parent button. Click the first row of a list that scrolls. Sort by each column, search, show hidden files. In both panes type `~`, `..`, an absolute path and a missing one into `files.path`, each with `return`; press `escape` during another.
2. Right pane: make a folder with a Korean name and a space, try the same name again, rename it, delete it.
3. Open a folder without permission, then go back.
4. Select all on the left, upload. While it runs, open a terminal and type, close its tab, hide the window, show it again.
5. Upload the same files again: answer one question with the mouse, put one off with `escape` and take it up with `files.answer` from the Vault tab, then `files.applyToRest`.
6. Drag a file from pane to pane, press `escape` during another drag, drop a file from Finder on the server pane.
7. Download a file and press its "Show in Finder" button.
8. Cancel a large upload. Restart the server during another one, then reconnect and press `files.retry`.
9. Hide the window during a transfer (an app bundle; a dev run can't notify).
10. Quit during a transfer (01-launch-quit, step 6).

11. SFTP tab: open the history with `files.showHistory`. It lists the transfers of the steps above: a done one, a failed one, a cancelled one. Quit and start the app again, look once more. Press `files.retryTransfer` while the right pane shows another server, then with the right one. Delete a downloaded file and press its "Show in Finder". Press `files.clearHistory`, cancel, then confirm.

## Expected
- Step 1: the clicked row is selected and the list doesn't jump. A typed path opens and the list has the focus; a missing one shows `files.noSuchPath` under the field and the folder stays; `escape` brings the shown path back. Selected rows next to each other stay apart.
- Step 2: the taken name shows `errors.ALREADY_EXISTS` in the dialog; deleting asks first.
- Step 4: cards at the bottom right on every tab; the terminal answers at once; the transfer goes on. Plain successes leave after 5 s, the folder stays with `files.skippedLinks`.
- Step 5: the original stays until the new file is complete.
- Step 6: the pane that takes the files is marked and no card covers it. `escape` ends the drag without a transfer.
- Step 8: no `.bobty-*` file stays after the cancel; the lost connection shows as a failure and the retry completes. Checksums are equal.
- Step 9: one notification for transfers that end together.

- Step 11: the newest is on top, under its day; the transfer that the quit stopped is there as `files.cancelled`. The retry is off with `files.connectToRetry` until its server is connected, then starts a new transfer. For a server that was deleted it stays off with `files.deletedHostRetry`. A folder that failed also shows the reason of its first failure. A missing file shows `errors.NOT_FOUND`. After the clear the panel shows `files.noHistory`, also after a restart; the files stay.

## UX checks
- At 900×600, can every row and button still be reached with cards on screen? And with the history open?
