# 09-terminal: Terminal sessions

- Priority: P0
- Preconditions: a test app with its own `identifier` and `BOBTY_KEYCHAIN_SUFFIX` ([08-vault](./08-vault.md)), never the installed app's data. Test SSH server running and saved as `Test` ([development](../development.md#테스트용-ssh-서버)). `127.0.0.1:2222` is not in Known hosts. Type into a terminal with single `press` calls; `type` sends only the first letter.

## Steps
1. Open `Test`. Watch the pane while it connects. Read the fingerprint, choose `terminal.trust`.
2. Run `vim`. Split right (`main.splitRight`), run `yes` in the new pane, split down.
3. In the third pane, type a command while `yes` prints.
4. Open `Test` in a second tab, then drag the first tab onto the left edge of its pane.
5. Drag a pane header onto the top bar.
6. `docker restart bobty-test-sshd`, then `terminal.reconnect` in a pane.
7. Replace the server's host keys (`rm /etc/ssh/ssh_host_*; ssh-keygen -A` in the container, restart it), then reconnect.
8. Delete the entry in Known hosts, remove the saved password, connect, enter a wrong password, then the right one.
9. Split a tab. Run `exit` in one pane, then in the other. In a new tab run `sleep 15; exit`.
10. `docker stop bobty-test-sshd`. Open `Test` in a new tab. Start the container again and press `terminal.reconnect` there. In a pane that was connected before, stop the container and press `terminal.reconnect`.
11. Open `Test` and press `common.cancel` under the steps while it connects (a slow server, or while the host key or password question is open).

## Expected
- Step 1: until the shell is open the pane shows the server's icon, its name, `bob@127.0.0.1:2222` and four steps: `terminal.steps.tcp` "TCP connection" / "TCP 연결" (`127.0.0.1:2222`), `terminal.steps.handshake`, `terminal.steps.auth` ("Logging in as bob"), `terminal.steps.shell`. A finished step has a check, the current one a turning circle, the rest are dimmed; the state is also in the text (`terminal.stepStates`). The host key question opens over the steps. The fingerprint equals `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` in the container. Then the steps go and the status line shows `bob@127.0.0.1` and the latency.
- Step 3: the command answers without a noticeable delay.
- Steps 4 and 5: `vim` and `yes` keep running (`docker exec bobty-test-sshd ps`).
- Step 6: every pane shows `errors.DISCONNECTED` and keeps its output; the reconnecting pane shows the steps over its output, then the new session starts below the old output and has the keyboard.
- Step 7: the steps stop at `terminal.steps.handshake` with `errors.HOST_KEY_CHANGED` and `terminal.hostKeyChanged`; `docker logs` shows no login attempt.
- Step 8: `terminal.wrongPassword`, then a shell.
- Step 9: each pane closes at once, the last one with its tab. After `sleep 15; exit` the pane stays with `terminal.ended`.
- Step 10: the new tab fails at `terminal.steps.tcp` with the reason under it, and `common.close` and `terminal.reconnect` buttons; reconnect starts again from TCP and ends in a shell. The pane that had output shows the steps while reconnecting, and its failure in the bar below the old output, which stays readable.
- Step 11: the pane closes, like closing its tab. Cancelling a question instead ends with `errors.CANCELLED` at the step it stopped at, with `terminal.reconnect`.

## UX checks
- Are all terminal colors readable in both themes?
- In a low split pane the icon and the detail lines hide, and the steps still fit or scroll.
