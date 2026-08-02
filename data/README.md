# Sunshine Coast streets dataset

A reproducible street-level dataset for the Sunshine Coast suburbs in postcodes
**4551**, **4575** and **4553**.

## Files

| File | What it is |
| --- | --- |
| `sunshine-coast-suburbs.csv` | The suburb reference list — `suburb,postcode,lga`. Edit this to change which suburbs are included. |
| `sunshine-coast-streets.csv` | **Generated output** — `suburb,postcode,street_name,street_type,lga`. Produced by the generator below. |

## How the street data is produced

Street lists are **not hand-typed** (which would be incomplete and error-prone).
They are pulled from [OpenStreetMap](https://www.openstreetmap.org/) via the
[Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API), which is the
authoritative, verifiable, and repeatable way to answer "what streets are in this
suburb". For each suburb the generator:

1. Resolves the suburb's administrative boundary, restricted to a Sunshine Coast
   bounding box so same-named localities elsewhere in Australia are not picked up.
2. Collects every **named public road** inside that boundary (residential, tertiary,
   secondary, etc. — footpaths, tracks and private service roads are excluded).
3. De-duplicates, sorts, and writes the CSV.

## Running the generator

Requires Node 18+ and outbound access to an Overpass endpoint.

```bash
node scripts/build-streets-csv.mjs
# or point at a specific mirror:
OVERPASS_URL=https://overpass.kumi.systems/api/interpreter node scripts/build-streets-csv.mjs
```

If your environment blocks outbound HTTPS to Overpass, run the
**Build Sunshine Coast streets CSV** GitHub Actions workflow
(`.github/workflows/build-streets-csv.yml`) instead — GitHub-hosted runners have
open internet access and the workflow commits the generated CSV back to the branch.

## Notes on the suburb list

- The source request listed suburbs across postcodes 4551, 4575 and 4553.
- `Caloundra DC` was **excluded** — it is an Australia Post delivery-centre locality,
  not a residential suburb with streets.
- `Mooloolah` was folded into the gazetted locality **`Mooloolah Valley`** to avoid a
  duplicate.
- If a suburb reports **0 streets** when generating, check the spelling against the
  official Queensland locality name, or its OSM boundary coverage — the generator
  prints a warning listing any such suburbs.

## Licence / attribution

Street data is © OpenStreetMap contributors, available under the
[Open Database License (ODbL)](https://www.openstreetmap.org/copyright). Any published
product derived from `sunshine-coast-streets.csv` must credit OpenStreetMap accordingly.
