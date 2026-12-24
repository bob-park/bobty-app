# 13-sync: Sync through a Gist

- Priority: P0
- Preconditions: a debug build, so it can use another server than GitHub. Two devices are two builds with different identifiers and different `BOBTY_KEYCHAIN_SUFFIX` values; `tauri build` writes the same binary path each time, so copy each binary away before building the next. Never use a real token here.

  ```bash
  node scripts/fake-gist.mjs 4848 /tmp/gists.json
  # once per device, with its own name
  yarn tauri build --debug --no-bundle --config '{"identifier":"com.bobpark.bobty.uitest"}'
  BOBTY_GIST_API=http://127.0.0.1:4848 BOBTY_KEYCHAIN_SUFFIX=uitest <the binary>
  ```

  Tokens: any text works, one with `bad` is rejected, one with `noscope` may not use Gists.

## Steps
1. Device A, with servers, a key and a snippet: Settings, `settings.tabs.sync`. Switch on. Try `ghp_bad`, `ghp_noscope`, then `ghp_a`.
2. Enter a passphrase that is too short, then two different ones, then a good one twice. `sync.start`.
3. Device B, with an empty Vault: press `vault.importFromGist`. Same token, a wrong passphrase, the right one. Look at the counts, then `sync.import`.
4. Connect to a server on B. Add a server on A. Wait, then press `sync.now` on B.
5. On A make a tree three levels deep with a server in each level (`Ops` › `Web` › `Blue`). Sync A, then B.
6. On B drag `Blue` onto `Ops`. Sync B, then A.
7. Switch sync off on B. On A delete `Web`; on B add a folder `Green` inside `Web`. Sync A, switch B on and sync, then sync A.
8. On A edit a key a server uses and paste another private key (`vault.replaceKey`). Put its new public key on the test server. Sync both, then connect to that server on B.
9. A v0.1.0 build (commit `ae3e230`; there is no tag) with its own identifier and suffix, connected to the same Gist now: `vault.importFromGist` with the same token and passphrase, and `sync.now` if it gets that far.
10. Switch sync off on both. Rename the same server differently on both, switch on A, then B, then sync A.
11. Open a server's editor on B, rename that server on A, sync both, save on B.
12. Delete a server on A and sync both.
13. Stop the fake server, change something, press `sync.now`, start the server again and wait 5 minutes or press again.
14. Change the passphrase on A. Sync B, enter the old one, then the new one.
15. Delete the Gist (`curl -X DELETE -H 'authorization: Bearer x' …/gists/<id>`), sync A.
16. Change the token with `ghp_bad`, then a good one. Disconnect.
17. Search `/tmp/gists.json`, both `app.db` files and both logs for the token, the passphrases and a saved password.

## Expected
- Step 1: `errors.SYNC_TOKEN_REJECTED`, `errors.SYNC_TOKEN_SCOPE` under the field, which has the focus again.
- Step 2: `sync.tooShort`, `sync.different`. Then `sync.synced`, and the cloud with a check in the title bar. While syncing a turning circle takes the place of the check in both.
- Step 3: `errors.SYNC_PASSPHRASE_WRONG`. Nothing is in the Vault before `sync.import`. After it, servers log in without asking for a password.
- Step 4: A's server appears on B without a restart, and B's terminal stays connected.
- Step 5: B shows the same tree, the same servers in each folder and the same counts.
- Step 6: A shows `Blue` directly in `Ops`.
- Step 7: on both, `Green` is at the top and nothing else is gone; what was in `Web` is in `Ops`.
- Step 8: B logs in with the new key without any change on B.
- Step 9: v0.1.0 shows `errors.SYNC_TOO_NEW` and leaves the Gist as it is.
- Step 10: both show the later name and a copy with "(conflict copy)" or "(충돌 사본)", once each.
- Step 11: `errors.ITEM_CHANGED`; the form keeps its text, and the server keeps A's name.
- Step 13: `sync.offline` and the crossed-out cloud, no other message. Afterwards the change is on the other device.
- Step 14: B shows `errors.SYNC_PASSPHRASE_CHANGED` with the form open and a `!` on the cloud.
- Step 15: `errors.SYNC_GONE`. No new Gist until the user starts one.
- Step 16: the old token stays after `ghp_bad`. After disconnecting the servers and the Gist are still there and the cloud is gone.
- Step 17: nothing.

## UX checks
- Does every step fit the settings window without scrolling, in both languages and themes?
- Can all of it be done with the keyboard alone?
