# Hosting the camp board

## Start it on a Mac

Install Node.js 24 or later. From the checkout, run the command below in Terminal or double-click **Start-Board.command** in Finder. The installer copies the app into your user account, starts a login service on port 8787, and checks the sign-in page. It needs no administrator password or npm packages.

```sh
./Start-Board.command
```

On the first run, open **http://127.0.0.1:8787/join** on the same Mac. Enter the one-hour code printed in your terminal, choose your handle and set your passphrase. Sign in as the owner and open **Invitations** to issue a single-use code for each person. The code lasts seven days. A person can join from another device after the public address is connected. Share the URL and code privately. Each member sees the topic board and their own conversations. The machine operator and anyone with a readable database backup can read message text.

The service starts when you log in and restarts after a crash. Leave the Mac plugged in. The launcher runs the server under `caffeinate -s` for as long as it is serving on AC power. The displays can sleep. With a supported closed-lid configuration, leave an external display, keyboard and pointing device connected. Verify with the lid closed and the displays asleep by loading the board on a phone over cellular. A shutdown or a logout stops this login service.

If launchctl reports “Bootstrap failed: 5,” the same board can run immediately in a Terminal tab. Run `./Start-Board.command --foreground` and leave the tab open. It uses the same database and any unexpired owner code. Ctrl-C stops this foreground process. To replace a lost or expired code, use the owner command under Backups and recovery.

To install an update, rerun the launcher. It remembers the configured address. The private database lives in `~/Library/Application Support/BlackSheepZone/board.sqlite`. Logs are in `server.log` beside it. After stopping the service, use the launcher to start it again.

```sh
launchctl print "gui/$(id -u)/org.badassblacksheep.board"
launchctl bootout "gui/$(id -u)/org.badassblacksheep.board"
```

## Publish badassblacksheep.org

The Mac listens only on loopback. The proposed public route uses an outbound Cloudflare Tunnel. Porkbun can remain the registrar. The free Cloudflare full-zone setup uses Cloudflare authoritative DNS and HTTPS at its edge. This requires no router port forwarding or fixed home IP. Member pages send private/no-store cache headers. Leave custom caching rules off for the board.

1. In Porkbun, save a private copy of the existing DNS records and nameservers. The December 2026 inspection found four GitHub Pages A records, four GitHub Pages AAAA records and three verification TXT records. Check again before cutover. Add the domain to the Cloudflare Free plan and compare every imported record against the export. Preserve verification, mail and any later additions. Follow Cloudflare's DNSSEC transition instructions if a DS record is present. Once the destination zone matches, enter the two nameservers assigned specifically to this zone at Porkbun. Wait for Cloudflare to mark it active. Keep the old web target during this phase.
2. In Cloudflare, create a named Cloudflare Tunnel for the camp. Use the dashboard's macOS connector instructions on the serving Mac. Keep its installation token private. Wait for the connector status to show **Healthy**. Set **SSL/TLS → Edge Certificates → Always Use HTTPS** on this zone, and confirm its edge certificate is active.
3. On the Mac, run `./Start-Board.command --public`. For a foreground pilot, stop the local process with Ctrl-C and run `./Start-Board.command --foreground --public` instead. Both use the same database and configure the exact origin **https://badassblacksheep.org**. Check the local service with `curl -fsS -H 'Host: badassblacksheep.org' http://127.0.0.1:8787/ | head`. Leave the service running.
4. In Cloudflare's DNS zone replace the eight apex GitHub Pages A/AAAA records with the tunnel's proxied apex route. In the tunnel dashboard add a **Published application** with an empty subdomain, domain **badassblacksheep.org** and service **HTTP → 127.0.0.1:8787**. The DNS record created by that route points the apex to the tunnel's UUID under `cfargotunnel.com`. Preserve the visitor's original Host header. Keep a copy of the previous web records so the cutover is reversible.
5. Load **https://badassblacksheep.org** from a phone on cellular. Confirm the certificate is valid, HTTP redirects to HTTPS, and a signed-out visit to `/mail` returns to sign-in. Sign in again at the public hostname. Test an invitation, a topic, and a private reply with a second account before distributing camp invites.

To roll back the web cutover, restore the saved apex A/AAAA records in the authoritative zone after removing the conflicting apex tunnel record. To return the board to Mac-only use, run `./Start-Board.command --local` and sign in at the loopback URL. These changes preserve the database.

[Cloudflare domain setup](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/) · [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/) · [Apple’s Mac display guide](https://support.apple.com/guide/mac-help/connect-an-external-display-mchl7c7ebe08/mac)

## Backups and recovery

Use a separate, access-controlled disk or encrypted backup destination for completed snapshots. The backup command takes a consistent SQLite snapshot while the board is running. The following commands run in the same Terminal session. Choose a new filename for each backup.

```sh
camp_dir="$HOME/Library/Application Support/BlackSheepZone"
export BOARD_DB="$camp_dir/board.sqlite"
node "$camp_dir/app/manage.mjs" backup "$camp_dir/board-$(date +%Y%m%d-%H%M%S).sqlite"
node "$camp_dir/app/manage.mjs" reset MEMBER_HANDLE
```

The reset command prints a one-hour recovery code for that member. Send it privately. Redeeming it at `/join` replaces the passphrase and invalidates the member’s existing sessions. To get a fresh first-owner code before the owner exists, run `node "$camp_dir/app/manage.mjs" owner` with the same environment.

## Move to a headless Linux NUC

Use a supported 64-bit Linux installation, SSH key access, Node.js 24 or later, and a dedicated unprivileged service account. Stop the Mac board before the final snapshot, copy the snapshot privately, and install the same application revision on the NUC. Set `BOARD_DB` to the restored SQLite file, `PORT=8787` and `BOARD_ORIGIN=https://badassblacksheep.org`. Have systemd launch `node /absolute/path/to/board/server.mjs` as that account with `Restart=on-failure` and `UMask=0077`. Disable automatic suspend for the headless host. Test the restored accounts, topics and mail against loopback with the production Host header. Stop the Mac's tunnel connector before activating the NUC connector, then verify over cellular. Keep the Mac and snapshot available until the new host is confirmed. Two writers using separate copies of this database can diverge.

## Run in a development checkout

With Node.js 24 or later, run `npm test` for the membership and privacy tests, `npm run test:http` for the real loopback listener, and `npm start` for a temporary local installation. In another terminal in the same directory, `npm run owner` issues the first code. Development uses `data/board.sqlite` under the checkout. Git ignores that directory. Production uses the host-private path above.

## Work-party board

The launcher installs the work-party pages with the rest of the board. After an update, open `/build` as the owner and select **Create a party**. Enter a neighborhood in the public location field and put directions in private arrival instructions. Add roles and optional panel assignments to the draft, then publish. Members can change their seat until the start. Once the session begins, choose an outcome for every assigned panel and close the party. The organizer’s **Carry forward** list attaches outstanding work to another draft.

Recap photos accept JPEGs up to 8 MiB and 36 megapixels. The Mac host uses the system image decoder. On a Linux host install ImageMagick (`magick` or `convert`) to enable uploads. Saving a photo creates a private preview. Check the picture and caption before choosing **Publish recap photo**. The sanitized pixels, caption, event records and cached panel geometry all live in the SQLite snapshot made by the existing backup command.

The bundled catalog contains the Panel Workshop’s canonical IDs and 3-D panel outlines. To update it, run the following from this checkout with a local BAAABS checkout, the generated workshop GLB for that checkout, and its full commit SHA, review the generated diff, and ship the updated catalog with the board.

```sh
node scripts/import-panel-workshop.mjs /path/to/baaabs FULL_COMMIT_SHA
npm test
```

The importer checks the GLB’s panel IDs and material names against the register and records the model’s SHA-256. The board serves the resulting lightweight panel geometry locally.

On startup the board retains each previous catalog and its assignments. Unchanged IDs with identical geometry retain progress across consecutive revisions. A changed or retired surface appears in the organizer’s review list. Its original recap remains tied to the old revision. Reassign affected draft panels before publishing.
