# Cybercab Radar

Cybercab Radar tracks Tesla Robotaxi service areas across the United States, plus how many Cybercabs are registered with the Texas DMV for driverless operation.
Built by Hess Cone. Unofficial fan site, not affiliated with Tesla.

The live site stays at https://hesscone.github.io/cybercab-tracker/. cybercabradar.com is the name Hess picked for later. This repo does not set a custom domain yet, so existing links keep working.

The map and the city list read `data/zones.json` (live and coming soon). The US total tracked is computed in the browser as the sum of per-state registry counts: Texas from `data/latest.json` (the live TxDMV roster, counted by VIN prefix) plus the non-Texas registries in `data/states.json`. Arizona is an ADOT MVD public-records snapshot from Oct 6, 2026 (99 Model Ys, 0 Cybercabs) via [robotaxitracker.com/permits/arizona](https://robotaxitracker.com/permits/arizona). VIN overlap across states is not verified. Florida is a manual override in `data/x_count.json`: 589 registered robotaxis (215 Cybercabs, 374 Model Ys) as reported on X by [@SawyerMerritt on Dec 10, 2026](https://x.com/SawyerMerritt/status/2131072935544623383), from Florida DHSMV records. While `florida.enabled` is true, that count is included in the US total. Set it to `false` to go back to the earlier Robotaxi Tracker sightings line (Tampa 28, Miami 19, Orlando 13), which is left out of the sum. The GitHub Action's `fetch.py` only writes `latest.json`, `history.json` and `vins.json`, so it never overwrites `x_count.json`. California has no sourced roster and is not in the total. Austin zone sightings are not added on top of the Texas roster. Tesla's December 3, 2026 post said there are over 1,000 Cybercabs in Texas and that the fleet has passed 10 million autonomous miles. That is not a VIN-by-VIN national fleet, and this site does not present the Texas roster or the US total tracked as one.

## How it works
- **Source:** the Texas DMV (TxDMV Motor Carrier Credentialing System) publishes each company's automated-vehicle roster:
  `https://txmccs.txdmv.gov/api/TruckStop/companies/81edcff1-8a6e-4ed0-be1f-60668515e223/automated-motor-vehicles?limit=100&offset=0`
- **Counting:** VINs starting with `5YJAJEEU` = Cybercab, `7SAYGDEE` = Model Y, anything else = other.
- `fetch.py` (Python standard library only) pages through the whole roster and writes:
  - `data/latest.json` – current counts, check time, every VIN with type + first-seen time
  - `data/history.json` – counts over time (one point per change, at least one per day)
  - `data/vins.json` – first-seen time for every VIN (VINs new since the last run = "added")
- `fetch_news.py` (also standard library only, no API key) reads public RSS feeds and writes `data/news.json`. It never touches the roster files. A separate GitHub Action runs it. `data/miles.json` stores Tesla's Robotaxi miles at one check, plus how fast that counter was moving. The page keeps counting at that pace while it is open. The fetch scripts do not write this file.
- History points marked `"backfilled": true` came from public @fsd_database posts on X (each has its post link). Their Model Y numbers are fleet total minus Cybercabs.
- The site (`index.html`, `style.css`, `app.js`) is plain static files that read `data/*.json`. Chart.js loads from a CDN. No build step.
- `data/states.json` holds the non-Texas state figures. The page adds a state into the US total tracked only when that file marks it `in_total`. Florida is stored there as reported sightings and is left out of the sum. When `data/x_count.json` has `florida.enabled` true, the page uses that X-reported Florida count instead and includes it in the US total.
- `data/sightings.json` is a separate, hand-edited list of Cybercab sightings from public posts on X. `fetch.py` and `fetch_news.py` do not write it. `sightings` is an array. Each entry needs `id`, `date` (`YYYY-MM-DD`), `city`, `state`, `lat`, `lng` (city center only, never a street address), `source_url` (a public X post), and `author` (the X handle). `note` is optional. The list starts empty. The page adds a pin per city and links each one to its post. Do not add a row unless the post is real.

## Run locally
```bash
python3 fetch.py                 # update Texas roster
python3 fetch_news.py            # update headlines
python3 -m http.server 8000      # then open http://localhost:8000
```

## Put it online for free (a parent needs to make the account)

### Option A: GitHub Pages (auto-updates every hour)
1. Create a new public repo on GitHub and upload everything in this folder (including the hidden `.github` folder and `.nojekyll`).
2. Repo **Settings → Pages → Build and deployment**: Source = "Deploy from a branch", Branch = `main`, folder `/ (root)`. Save.
3. Repo **Settings → Actions → General → Workflow permissions**: choose "Read and write permissions". Save.
4. **Actions** tab → "Update Cybercab count" → **Run workflow** once to test. After that it runs every hour and commits new data, and Pages republishes automatically.
5. Your site is at `https://<username>.github.io/<repo>/`.

### Option B: Netlify
1. Sign in at netlify.com → "Add new site" → "Import from Git" → pick the GitHub repo above (keeps the hourly GitHub Action for data).
2. Build command: leave empty. Publish directory: `.`
3. Every data commit from the Action triggers a redeploy.

(Netlify drag-and-drop also works, but then the numbers only update when you re-upload.)

## Photographs

The photos in `images/` are real Tesla Cybercabs from Wikimedia Commons. Each file is the original photo resized to at most 1,600 pixels wide (plus an 800-pixel copy for phones) and saved as WebP. The page credits the photographer, the license, and the Commons file under every picture.

| File | Where | Photo | License | Source |
| --- | --- | --- | --- | --- |
| `cybercab-i280-palo-alto.webp` | Beside the headline | Daniel Lu, Interstate 280 near Palo Alto, September 19, 2026 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Commons](https://commons.wikimedia.org/wiki/File:Tesla_Cybercab_on_Interstate_280_near_Palo_Alto_dllu.jpg) |
| `cybercab-harrison-sf.webp` | Photographs | 9yz, Harrison Street, San Francisco, June 12, 2026 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [Commons](https://commons.wikimedia.org/wiki/File:Tesla_Cybercab_-_San_Francisco_-_June_2026.jpg) |
| `cybercab-santana-row.webp` | Photographs | Dllu, Santana Row, November 10, 2024 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Commons](https://commons.wikimedia.org/wiki/File:Tesla_Cybercab_at_Santana_Row_oblique_view_dllu.jpg) |
| `cybercab-auto-zurich.webp` | Photographs | Alexander Migl, Auto Zürich 2026, November 4, 2026 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Commons](https://commons.wikimedia.org/wiki/File:Tesla_Cybercab_Auto_Zuerich_2026_IMG_9169.jpg) |
| `cybercab-x-takeover.webp` | Photographs | Steve Jurvetson, X Takeover in San Mateo, July 26, 2025 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [Commons](https://commons.wikimedia.org/wiki/File:Tesla_Cybercab_July_2025_(54693064262).jpg) |
| `cybercab-interior-santana-row.webp` | Photographs | Dllu, Santana Row interior, November 10, 2024 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Commons](https://commons.wikimedia.org/wiki/File:Tesla_Cybercab_at_Santana_Row_interior_dllu.jpg) |

Resizing and converting to WebP is noted in each caption. The photos are not a fleet count, and they are separate from the roster files the hourly script updates.

`og-image.jpg` is the link-preview card (1200×630). It adapts Daniel Lu’s Interstate 280 photo: the car is cropped into the card and the site name is added. The credit on the image is “Photo: Daniel Lu, CC BY-SA 4.0”. That card stays under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). It does not include fleet counts.

## Notes
- GitHub may pause scheduled workflows in repos with no activity for 60 days; the hourly data commits normally keep it active.
- Registration ≠ cars giving rides. The live VIN roster this site reads is the Texas DMV list. Arizona is a dated public-records snapshot, not a live feed. Florida’s figure is the X-reported registration count and is part of the US total while `florida.enabled` is true. The sightings line is left out when that override is off. VIN overlap across states is not verified. A nationwide equivalent has not been verified.
- Where a zone card shows a car count, the source is Robotaxi Tracker. Those figures are not this site's own per-city totals.
