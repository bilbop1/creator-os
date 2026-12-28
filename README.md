# CreatorOS

Choose a shoot date, then add a clip. Put the headline in the on-screen field. Each line of spoken text becomes an editable beat. Open the card to set the reading pace, adjust the cues and save a draft.

Launch Prompter to rehearse with Scroll. Enable the camera and microphone only when ready. Press Record to start a take. Green means on pace, amber starts at 80% of the estimated read time, and red means overtime. Stop to review. Use a browser that records WebM.

Return to that date to download takes or mark editing and posting progress. Status changes stay local. The app has one SQLite library in `data/`. It also caches drafts and the last dashboard in browser storage for that address. A new port has separate browser storage. Save pending edits before stopping.

Edit `settings.json` to change the studio label and daily target. Rebuild the frontend after changing React components.

## Run locally

Use Python 3.11 or newer and Node 22 or newer. Tests also use FFmpeg with ffprobe and libvpx. Follow [the setup steps](AGENT-INSTALL.md) to install the dependencies and run the tests. Launch with `python studio.py` from the activated environment. Open the printed loopback URL. Close the tab and press Ctrl+C in the server terminal to stop.

The app is for one trusted local machine. Anyone using that machine can access the running studio. Keep it off shared networks and avoid publishing your working folder.

The application code uses the MIT license. Dependencies retain their own licenses.

Uploads are limited to 512 MiB per video. Takes must be longer than zero and no longer than one hour.
