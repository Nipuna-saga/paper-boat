# Paper Boat

Fold a paper boat, set it on the sea near you, and watch real currents and wind carry it.

**Try it:** https://nipuna-saga.github.io/paper-boat/

## Run

    python3 -m http.server 8000 --bind 127.0.0.1

Then open http://localhost:8000.

## Saved boats

Signing in with Google or GitHub lets you save up to 5 boats; a saved boat has a short link
that opens it with its full history. Without signing in, the link replays the voyage instead.
There is a cap of 1,000 saved boats in total.

The `boats` table stores only the boat and the owner's user id. Supabase's own sign-in system
keeps the email and profile that Google or GitHub provide. Project settings are in `config.js`;
the database rules are in `supabase/migrations`. Enable both providers in the Supabase dashboard.

## Test

    node test.mjs

## How it works

- `sim.js` moves the boat hour by hour: ocean current plus 3% of the wind.
- `weather.js` gets both from [Open-Meteo](https://open-meteo.com/).
- `places.js` names the sea and nearest country for the log.
- `data/` holds Natural Earth 1:50m coastline, sea and country outlines (public domain).

**Copy a link to this boat** packs the name, note, launch point and time into the link, so
another device can replay the voyage for about 3 months. The replayed path may differ a little.

The boat is saved in your browser and catches up whenever you open the page.
For its first week it is pushed gently out to sea; after that it can wash ashore.

## Privacy

Your exact location is not saved. The launch point (on the water near you) is saved in
your browser, and the boat's position is sent to Open-Meteo.

## Limits

- The coastline is coarse, so small islands and narrow inlets may be missing.
- Data goes back about 3 months. After a longer absence the boat skips the gap.
