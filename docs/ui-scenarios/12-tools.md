# 12-tools: Tool sidebar and port forwarding

- Priority: P0
- Preconditions: as 08-vault, with the test server saved and connected in a tab. The server allows TCP forwarding (Alpine's `sshd_config` says no: set `AllowTcpForwarding yes`) and runs a web server on 3000 and one on 8000. This computer runs another one on 8000. Docker panels need a server with Docker.

## Steps
1. Hide and show the sidebar with its title bar button and `cmd+b` (`ctrl+shift+b`). Drag its left edge, then focus it and press the arrow keys. Go through the icons with the arrow keys. Restart the app.
2. `tools.stats`: compare with `top` and `free` in the terminal. Split the pane, click from pane to pane.
3. `tools.processes`: sort by each column, search for a user, start `yes >/dev/null` in the terminal and stop it.
4. `tools.docker`: every kind. Stop, start and pause a container, open its logs and its shell, delete a stopped one. Then connect to a server without Docker.
5. `tools.files`: upload with the button and by a drop from Finder, make a file and a folder, take a name that exists, download, close the tab during a download.
6. `tools.snippets`: run one, paste one, press `+`.
7. `tools.ports`: open 3000 in the browser, copy an address, close a port and connect it again by hand. Type `abc`, then `8000:3000`.
8. Settings, General: switch `settings.portForwarding` off and on with the main window in view.
9. Close the tab. Run `lsof -nP -iTCP -sTCP:LISTEN | grep bobty`.

## Expected
- Step 1: the width stays between 300 and 560 px. Visibility, width and the last tool survive the restart.
- Step 2: values follow within 3 s and agree roughly. The graph goes on when panes of the same server take turns.
- Step 3: `yes` is on top while it runs.
- Step 4: logs and shell open as new panes named after the container. Deleting asks first. What Docker refuses shows in Docker's words. Without Docker: `errors.DOCKER_MISSING`.
- Step 5: the taken name shows `errors.ALREADY_EXISTS` in the dialog. The download goes to Downloads and ends without the tab.
- Step 6: "run" sends the command with Enter, "paste" without. The terminal has the focus afterwards. `+` opens the Vault's snippets.
- Step 7: 3000 keeps its number, 8000 gets 8001, both with `tools.auto`; the badge and the status bar show the count. `abc` shows `tools.portWrong`, `8000:3000` shows `errors.PORT_IN_USE`.
- Step 8: ports, their icon, the badge and the count go at once and come back within a second.
- Step 9: nothing is listed.

## UX checks
- At 900×600 with the widest sidebar, are the terminal and every button still usable?
