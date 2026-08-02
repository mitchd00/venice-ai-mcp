#!/usr/bin/env node
// Build a street-level CSV for a set of Sunshine Coast suburbs from OpenStreetMap.
//
// Data source: OpenStreetMap via the Overpass API. For each suburb we resolve its
// administrative boundary (restricted to a Sunshine Coast bounding box to avoid
// same-name collisions elsewhere in Australia) and collect every named public road
// inside it. The result is authoritative and reproducible — no hand-typed lists.
//
// Usage:
//   node scripts/build-streets-csv.mjs
//   OVERPASS_URL=https://overpass.kumi.systems/api/interpreter node scripts/build-streets-csv.mjs
//
// Requires network egress to an Overpass endpoint. If your environment blocks
// outbound HTTPS to Overpass, run this on a machine (or CI runner) that can reach it
// — see .github/workflows/build-streets-csv.yml for a ready-made GitHub Actions job.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const INPUT = join(ROOT, 'data', 'sunshine-coast-suburbs.csv');
const OUTPUT = join(ROOT, 'data', 'sunshine-coast-streets.csv');

// Mirrors are tried in order; the first that answers wins. Override with OVERPASS_URL.
const ENDPOINTS = process.env.OVERPASS_URL
	? [process.env.OVERPASS_URL]
	: [
			'https://overpass-api.de/api/interpreter',
			'https://overpass.kumi.systems/api/interpreter',
			'https://overpass.openstreetmap.fr/api/interpreter',
		];

// Bounding box covering the Sunshine Coast region (south,west,north,east) used to
// disambiguate suburb names that also exist elsewhere in Australia.
const BBOX = '-27.25,152.70,-26.55,153.30';

// Highway classes that count as named public streets (excludes footpaths, tracks,
// private service roads, cycleways and the like).
const ROAD_CLASSES = [
	'motorway',
	'trunk',
	'primary',
	'secondary',
	'tertiary',
	'unclassified',
	'residential',
	'living_street',
	'road',
];

// Recognised Australian street-type suffixes -> canonical label.
const STREET_TYPES = new Set([
	'Street', 'Road', 'Avenue', 'Drive', 'Court', 'Place', 'Lane', 'Way', 'Close',
	'Crescent', 'Circuit', 'Terrace', 'Parade', 'Boulevard', 'Esplanade', 'Highway',
	'Grove', 'Rise', 'Parkway', 'Promenade', 'Quay', 'Cove', 'Circle', 'Mews',
	'Vista', 'View', 'Walk', 'Track', 'Green', 'Glade', 'Gardens', 'Loop', 'Nook',
	'Outlook', 'Pocket', 'Ridge', 'Row', 'Chase', 'Concourse', 'Corner', 'Crest',
	'Entrance', 'Gate', 'Grange', 'Junction', 'Key', 'Links', 'Mall', 'Pass',
	'Passage', 'Retreat', 'Waters', 'Wynd', 'Bend', 'Boulevarde',
]);

function parseCsv(text) {
	const lines = text.trim().split(/\r?\n/);
	const header = lines.shift().split(',');
	return lines.map((line) => {
		const cells = line.split(',');
		return Object.fromEntries(header.map((h, i) => [h.trim(), (cells[i] ?? '').trim()]));
	});
}

function csvEscape(value) {
	const s = String(value ?? '');
	return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function streetType(name) {
	const last = name.trim().split(/\s+/).pop();
	return STREET_TYPES.has(last) ? last : '';
}

function query(suburb) {
	// Prefer an admin-level 10 locality boundary; fall back to any administrative
	// boundary with the name inside the Sunshine Coast bbox.
	return `[out:json][timeout:180];
(
  relation["boundary"="administrative"]["admin_level"="10"]["name"="${suburb}"](${BBOX});
  relation["boundary"="administrative"]["name"="${suburb}"](${BBOX});
)->.b;
.b map_to_area->.a;
way(area.a)["highway"]["name"];
out tags;`;
}

async function overpass(suburb) {
	const body = new URLSearchParams({ data: query(suburb) });
	let lastError;
	for (const endpoint of ENDPOINTS) {
		for (let attempt = 1; attempt <= 3; attempt++) {
			try {
				const res = await fetch(endpoint, { method: 'POST', body });
				if (res.status === 429 || res.status === 504) {
					await sleep(5000 * attempt);
					continue;
				}
				if (!res.ok) throw new Error(`HTTP ${res.status} from ${endpoint}`);
				return await res.json();
			} catch (err) {
				lastError = err;
				await sleep(2000 * attempt);
			}
		}
	}
	throw lastError ?? new Error('All Overpass endpoints failed');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
	const suburbs = parseCsv(readFileSync(INPUT, 'utf8'));
	const rows = [];
	const summary = [];

	for (const { suburb, postcode, lga } of suburbs) {
		process.stderr.write(`Fetching ${suburb} (${postcode})… `);
		let names = new Set();
		try {
			const data = await overpass(suburb);
			for (const el of data.elements ?? []) {
				const tags = el.tags ?? {};
				if (!tags.name) continue;
				if (!ROAD_CLASSES.includes(tags.highway)) continue;
				names.add(tags.name);
			}
		} catch (err) {
			process.stderr.write(`ERROR: ${err.message}\n`);
			summary.push(`${suburb}: ERROR (${err.message})`);
			continue;
		}
		const sorted = [...names].sort((a, b) => a.localeCompare(b));
		for (const name of sorted) {
			rows.push({ suburb, postcode, street_name: name, street_type: streetType(name), lga });
		}
		process.stderr.write(`${sorted.length} streets\n`);
		summary.push(`${suburb}: ${sorted.length}`);
		await sleep(1500); // be polite to the public Overpass mirrors
	}

	const header = ['suburb', 'postcode', 'street_name', 'street_type', 'lga'];
	const lines = [header.join(',')];
	for (const row of rows) lines.push(header.map((h) => csvEscape(row[h])).join(','));
	writeFileSync(OUTPUT, lines.join('\n') + '\n');

	process.stderr.write(`\nWrote ${rows.length} rows to ${OUTPUT}\n`);
	process.stderr.write('Per-suburb counts:\n  ' + summary.join('\n  ') + '\n');

	const empty = summary.filter((s) => s.endsWith(': 0'));
	if (empty.length) {
		process.stderr.write(
			`\nWARNING: ${empty.length} suburb(s) returned no streets — check the name spelling ` +
				`or OSM boundary coverage:\n  ${empty.join('\n  ')}\n`,
		);
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
