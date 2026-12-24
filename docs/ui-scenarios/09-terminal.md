# 09-terminal: Terminal sessions

- Priority: P0
- Preconditions: test SSH server running and saved as `Test` ([development](../development.md#테스트용-ssh-서버)). `127.0.0.1:2222` is not in Known hosts. Type into a terminal with single `press` calls; `type` sends only the first letter.

## Steps
1. Open `Test`. Read the fingerprint, choose `terminal.trust`.
2. Run `vim`. Split right (`main.splitRight`), run `yes` in the new pane, split down.
3. In the third pane, type a command while `yes` prints.
4. Open `Test` in a second tab, then drag the first tab onto the left edge of its pane.
5. Drag a pane header onto the top bar.
6. `docker restart bobty-test-sshd`, then `terminal.reconnect` in a pane.
7. Replace the server's host keys (`rm /etc/ssh/ssh_host_*; ssh-keygen -A` in the container, restart it), then reconnect.
8. Delete the entry in Known hosts, remove the saved password, connect, enter a wrong password, then the right one.
9. Split a tab. Run `exit` in one pane, then in the other. In a new tab run `sleep 15; exit`.

## Expected
- Step 1: the fingerprint equals `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` in the container. The status line shows `bob@127.0.0.1` and the latency.
- Step 3: the command answers without a noticeable delay.
- Steps 4 and 5: `vim` and `yes` keep running (`docker exec bobty-test-sshd ps`).
- Step 6: every pane shows `errors.DISCONNECTED` and keeps its output; the new session starts below it and has the keyboard.
- Step 7: `errors.HOST_KEY_CHANGED` with `terminal.hostKeyChanged`; `docker logs` shows no login attempt.
- Step 8: `terminal.wrongPassword`, then a shell.
- Step 9: each pane closes at once, the last one with its tab. After `sleep 15; exit` the pane stays with `terminal.ended`.

## UX checks
- Are all terminal colors readable in both themes?
