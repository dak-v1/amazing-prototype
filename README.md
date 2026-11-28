# Heirloom

Heirloom is a mobile-first Singapore heritage app for the **AI Voice Hackathon’s ElevenLabs track**. Explore three national monuments in 3D, listen to their stories, ask a voice guide about what you see, or use the Time Camera to reimagine your own photo across eras.

## How Heirloom uses ElevenLabs

- **Multilingual narration.** ElevenLabs Text to Speech powers 24 bundled tracks. Each of the three sites has a **Summary** and **Full story** in English, Mandarin, Malay, and Tamil, with a transcript.
- **Ask the guide.** ElevenLabs Scribe transcribes questions as visitors speak. They can review the transcript before sending it to an ElevenLabs Agent, which answers aloud in the question’s language using the current site, era, and story. The agent can move the 3D camera to a relevant hotspot or open a dated archive photograph.
- **Narrated Time Camera.** OpenAI generates the past views and compares the original photo with the reconstructions. ElevenLabs voices that comparison as the slider advances from **Now → 2010 → 1990 → 1950**. This tour is in English.

The live guide and Time Camera narration prefer ElevenLabs and can fall back to OpenAI. The bundled story audio can play without calling either provider.

## Featured sites

| Site | Area | Story |
| --- | --- | --- |
| Thian Hock Keng 天福宫 | Telok Ayer, Chinatown | Hokkien temple to Mazu on the old shoreline |
| Sri Mariamman Temple ஸ்ரீ மாரியம்மன் கோவில் | South Bridge Road, Chinatown | Singapore's oldest Hindu temple |
| Sultan Mosque مسجد سلطان | Kampong Glam | Royal mosque rebuilt by a whole community |

## Quick start

Requires Node.js **22.13 or newer** (the API uses the built-in `node:sqlite`).

```bash
npm install
npm run dev          # web app on http://localhost:5173, API on :8787 (proxied at /api)
```

Open http://localhost:5173 on a desktop browser, or use phone emulation at 375–430 px.

To try it on a phone (geolocation and the camera need HTTPS):

```bash
npm run dev:https    # serves https://<your-LAN-IP>:5173 with a self-signed certificate
```

Run the API alongside it with `npm run dev:api` in a second terminal.

### Demo without being in Singapore

Menu (☰) → **Demo tools** → *Simulate arrival*, or Map → *Demo: simulate arrival*. The arrival sheet is labelled **Demo** and never uses your real location. You can also pick any site on the Map/List and tap **I'm here**.

## Two-minute demo

1. Open **Thian Hock Keng** and start its 3D tour. Play the **Summary**, then switch the story language to hear another ElevenLabs track.
2. Open **Ask the guide** and say “Can you show me where the shoreline used to be?” Review the transcript and send it. The guide replies aloud and can move the camera to the shoreline.
3. Ask “Show me what it looked like back then” to open a dated photograph. Try a follow-up in Mandarin, Malay, or Tamil to hear the guide switch languages.
4. In a second tab, open **Now**, capture or choose a photo, and generate the timeline. Prepare the past views before the demo, then press **Play tour** to hear the narration as the slider advances.

## Offline prep

Photographs are hotlinked from Wikimedia Commons and map tiles come from OpenStreetMap.
- `npm run media:vendor` (needs internet once) downloads every Commons photo into `public/media/commons/` and writes `src/content/commons-local.json`, which the app then prefers. Restart the dev server (or rebuild for `npm start`).
- Map tiles can't be vendored. Without them the map page shows a notice and the accessible list, and every place still works.
- If a photo still fails, the app shows the paper background with "Photo unavailable", or a framed placeholder with *Try again*, instead of a broken image.
- The bundled ElevenLabs story audio plays locally. The live guide and Time Camera generation need internet access. The device voice can read stories if their prepared audio is unavailable.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server + API with auto-reload |
| `npm run build` | Type-check and build to `dist/` |
| `npm start` | Production: API + built app on `PORT` (default 8787) |
| `npm test` | Unit and API tests (Vitest) |
| `npm run assets` | Regenerate all artwork, icons, textures and 3D models |
| `npm run narration -- --dry-run` | Plan ElevenLabs narration (see below) |
| `npm run media:vendor` | Optional: download the Commons photos for offline demos |

## Configuration

Copy `.env.example` to `.env` to set up the live features. Bundled stories and the basic tours run without provider credentials. Keep API keys on the server and restart after changing `.env`.

| Variable | Used by | Purpose |
| --- | --- | --- |
| `PORT` | server | Port for `npm start` (hosting platforms set this) |
| `HEIRLOOM_GUEST_SECRET` | server | Signs anonymous guest tokens. Set a long random value in production |
| `HEIRLOOM_ADMIN_TOKEN` | server | Moderator token for `/api/admin/*`. Without it, memories can be submitted (pending) but not approved |
| `HEIRLOOM_DB_FILE` | server | SQLite file (default `server/data/heirloom.sqlite`) |
| `HEIRLOOM_DATABASE_URL` | server | Optional hosted Postgres connection string; takes precedence over SQLite |
| `ELEVENLABS_API_KEY` | server and narration script | Access Scribe, ElevenLabs Agents, and Text to Speech |
| `ELEVENLABS_AGENT_ID` | server | ElevenLabs Agent for **Ask the guide** |
| `ELEVENLABS_VOICE_ID` | server and narration script | Voice for the narrated Time Camera and generated story audio |
| `ELEVENLABS_VOICE_NAME`, `ELEVENLABS_MODEL_ID` | narration script | Optional display name and model override when generating story audio |
| `OPENAI_API_KEY` | server | Time Camera image editing and visual comparison, plus live guide and speech fallback |
| `OPENAI_IMAGE_MODEL` | server | Optional override for the Time Camera image editing model |

## Narration

The repository includes the prepared audio for all four languages. To regenerate it, set `ELEVENLABS_API_KEY` and `ELEVENLABS_VOICE_ID`, then run these commands from the repository root (PowerShell).

```powershell
npm run narration -- --langs en --dry-run
npm run narration -- --langs en
$env:ELEVENLABS_MODEL_ID = "eleven_v4"
npm run narration -- --langs "zh,ms,ta"
```

MP3s land in `public/audio/narration/` and are listed in `manifest.json`; the app then plays them, labelled "Synthetic voice generated with ElevenLabs". Files are cached by site, language, story version, voice and model, so each story is generated once.

### Ask the guide

Open a 3D tour and select **Ask the guide**. Tap to speak, then review the live transcript and select **Ask** to hear the reply. The microphone requires localhost or HTTPS. Guide keys stay on the server, and the server must restart after `.env` changes.

Ask “Show me what it looked like back then” to open that tour's dated archive photograph while the guide speaks.

The guide matches spoken English, Mandarin, Malay or Tamil. Keep the guide's language setting on **Auto** or choose a language to help recognition, especially for short questions or noisy rooms. The guide works independently of the story language.

- For ElevenLabs, create a voice-enabled Agent with an empty first message and PCM audio output. Enable the `audio`, `agent_response`, and `agent_response_complete` client events. Put its ID in `ELEVENLABS_AGENT_ID` and supply an `ELEVENLABS_API_KEY` with access to the Agent and Scribe. For visual actions, enable `client_tool_call` and add two client tools: `focus_hotspot` with a string `hotspot_id` to focus the 3D camera, and `show_archive` with a string `archive_id` to reveal a dated photograph. Heirloom passes the valid IDs to the Agent.
- The app sends the site and story context in a WebSocket contextual update at the start of the conversation.
- When both providers are available, the guide prefers ElevenLabs and can use OpenAI if the ElevenLabs connection or reply fails.
- For multilingual ElevenLabs replies, keep English as the Agent's default and add Chinese, Malay and Tamil under **Additional Languages**. Enable the **Language** override in the Agent's **Security** settings and add the **Language detection** system tool for short questions where transcription has no language result.

## Project layout

```
src/
  content/        curated data: sites, eras, hotspots, stories, games, stamps, badges, sources
  services/       storage, progress (earnStamp…), arrival detection, audio, memories API client
  state/          app-wide stores (progress, preferences)
  features/       home, map, location, site (Past View, Live preview), audio, game, completion, passport, profile, info
  components/     shell, buttons, sheets, toasts, framed images
server/           Express API for the live guide, Time Camera, guest identity and moderated memories
scripts/assets/   generators for stamps, badge pins, avatars, brand, decor and the 3D passport (GLB)
public/assets/    generated artwork (committed)
public/audio/     bundled ElevenLabs narration and playback manifest
tests/            Vitest unit + API tests
docs/             handoff, sources register, asset specs, acceptance results
```

## Deploying

Any Node 22.13+ host (Render, Railway, Fly.io, a VM): `npm install && npm run build`, then `npm start`. Serve over HTTPS. Set `HEIRLOOM_GUEST_SECRET` and `HEIRLOOM_ADMIN_TOKEN`, and give `HEIRLOOM_DB_FILE` a persistent disk if memories should survive redeploys.

Set the provider keys and IDs from [Configuration](#configuration) in the hosting dashboard to enable the live guide and Time Camera.

### Vercel

Vercel uses the catch-all API function in `api/[...route].mjs`; memory submissions are stored in hosted Postgres instead of the function's temporary filesystem. In the Vercel project, connect a Postgres provider from **Storage → Marketplace** (Neon is supported), make sure its connection string is available as `POSTGRES_URL` or `DATABASE_URL`, and add `HEIRLOOM_ADMIN_TOKEN` for moderation. Redeploy after connecting storage. `/api/health` should report `memories.storage: "postgres"`. The first API request creates the memory table and seeds the labelled demo memories. Do not point `HEIRLOOM_DB_FILE` at `/tmp` for production: that file is temporary and is not shared across function instances.

## Honesty notes

Archival photographs are real and credited, and their dates are only as precise as the archive's. English stories are curated from NHB Roots.sg and NLB sources. The 中文, Bahasa Melayu and தமிழ் stories are AI-assisted **draft** translations awaiting review. Soundscapes are synthesised in the browser and labelled illustrative. The passport is a keepsake, not an official document. Heirloom is not affiliated with NHB, NLB or the featured places of worship. Details are in [docs/CONTENT_SOURCES.md](docs/CONTENT_SOURCES.md).
