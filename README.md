# CreatorOS

Choose a shoot date, then add a clip. Put the headline in the on-screen field. Each line of spoken text becomes an editable beat. Open the card to set the reading pace, adjust the cues and save a draft.

Launch Prompter to rehearse with Scroll. Enable the camera and microphone only when ready. Press Record to start a take. Green means on pace, amber starts at 80% of the estimated read time, and red means overtime. Stop to review. Use a browser that records WebM.

Return to that date to download takes or mark editing and posting progress. Status changes stay local. The app has one SQLite library in `data/`. It also caches drafts and the last dashboard in browser storage for that address. A new port has separate browser storage. Save pending edits before stopping.

Edit `settings.json` to change the studio label and daily target. Rebuild the frontend after changing React components.

## Run locally

Use Python 3.11 or newer and Node 22 or newer. Tests also use FFmpeg with ffprobe and libvpx. Follow [the setup steps](AGENT-INSTALL.md) to install the dependencies and run the tests. Launch with `python studio.py` from the activated environment. Open the printed loopback URL. Close the tab and press Ctrl+C in the server terminal to stop.

The app is for one trusted local machine. Anyone using that machine can access the running studio. Keep it off shared networks and avoid publishing your working folder.

## Use the teleprompter on your phone

Phone browsers only allow the camera over HTTPS. The server accepts nothing but its own `127.0.0.1` address by default. To reach it from your own devices through [Tailscale Serve](https://tailscale.com/kb/1312/serve), set the exact name before you launch:

```sh
CREATOR_OS_TRUSTED_HOSTS=studio.example.ts.net python studio.py
```

In PowerShell run `$env:CREATOR_OS_TRUSTED_HOSTS = "studio.example.ts.net"` first. Then run `tailscale serve PORT` with the port from the printed URL and open the HTTPS address on your phone. The port changes on every launch, so run Serve again after a restart.

Separate several names with commas. Add the port if the HTTPS address has one. Wildcards, IP addresses and URLs stop the server at startup. The server still listens on loopback only. Page requests from any other site are refused.

Anyone on your tailnet who can open that address can read, edit and upload in the studio, because there is no login. Limit access in your tailnet policy. Never use Tailscale Funnel, which is public. Requests that Funnel marks are refused.

The application code uses the MIT license. Dependencies retain their own licenses.

Uploads are limited to 512 MiB per video. Takes must be longer than zero and no longer than one hour.
