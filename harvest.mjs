import fs from 'fs';

const API_KEY = process.env.GEMINI_API_KEY;
if (!API_KEY) {
  console.error('Missing GEMINI_API_KEY secret');
  process.exit(1);
}

const FEED_FILE = './questions_feed.json';
const existing = fs.existsSync(FEED_FILE)
  ? JSON.parse(fs.readFileSync(FEED_FILE, 'utf8'))
  : [];

const SOURCES = [
  { subj: 'Physics', source: 'MIT 8.012 / 8.022 Honors', focus: 'Variable mass systems, rolling with slipping, method of images, or RC/LR transients' },
  { subj: 'Physics', source: 'IPhO / INPhO / Pathfinder', focus: 'Kepler orbital impulse, graded-index Fermat optics, cavity magnetostatics, or adiabatic thermodynamics' },
  { subj: 'Chemistry', source: 'MIT 5.111 / 5.60 / IChO', focus: 'Consecutive first-order kinetics, Nernst-Ksp concentration cells, Latimer diagrams, or Crystal Field Theory' },
  { subj: 'Chemistry', source: 'Harvard Chem 30 / INChO', focus: 'Stereospecific NGP bromonium ring opening, Pinacol-Pinacolone migration, Beckmann rearrangement, or Woodward-Hoffmann electrocyclizations' },
  { subj: 'Mathematics', source: 'MIT Integration Bee / 18.01', focus: 'Feynman parametric differentiation under integral sign, Wallis/King symmetry integrals, or Leibnitz rule' },
  { subj: 'Mathematics', source: 'Harvard HMMT / Putnam / INMO', focus: 'Cauchy functional equations, cyclotomic roots of unity products, Cayley-Hamilton matrix powers, or Euler totient congruences' }
];

const MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const pick = SOURCES[Math.floor(Math.random() * SOURCES.length)];

const prompt = `You are an elite JEE Advanced & Olympiad problem setter. Generate 3 original, rigorous, multi-concept JEE Advanced (AIR < 500 caliber) problems inspired by ${pick.source} focusing on ${pick.focus}.
Rules:
1. Strictly stay inside official JEE Advanced syllabus boundaries (no graduate-level Lagrangians, vector calculus curls/divs, or abstract group theory).
2. Return ONLY a valid JSON array of 3 objects matching this exact schema:
[
  {
    "id": "LIVE-${Date.now()}-1",
    "subj": "${pick.subj}",
    "type": "SCQ" | "MCQ" | "INT",
    "source": "${pick.source}",
    "diff": "Advanced" | "Olympiad",
    "topic": "Specific Chapter Name",
    "q": "Clean problem statement using Unicode math symbols (∫, √, π, θ, ω, Δ, →, ≤, ≥, ², ³) and HTML <sub>/<sup> tags. No raw LaTeX dollar signs.",
    "opts": ["Option A", "Option B", "Option C", "Option D"],
    "ans": 0,
    "sol": "Concise, rigorous step-by-step derivation ending with the final answer."
  }
]
Note: For type "INT", set "opts" to [] and "ans" to a non-negative integer. For type "SCQ", set "ans" to 0, 1, 2, or 3. For type "MCQ", set "ans" to a sorted array of correct option indices like [0, 2].`;

async function callGeminiWithRetry() {
  for (let attempt = 0; attempt < 4; attempt++) {
    const model = MODELS[attempt % MODELS.length];
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.7 }
        })
      }
    );

    if (res.ok) return res.json();

    const errText = await res.text();
    if ((res.status === 503 || res.status === 429) && attempt < 3) {
      const waitMs = 5000 * (attempt + 1);
      console.warn(`${model} returned HTTP ${res.status}. Retrying in ${waitMs / 1000}s...`);
      await sleep(waitMs);
      continue;
    }

    throw new Error(`Gemini API HTTP ${res.status} (${model}): ${errText}`);
  }
}

async function run() {
  const data = await callGeminiWithRetry();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
  const parsed = JSON.parse(rawText);

  const valid = parsed.filter(item => {
    if (!item || !item.q || !item.sol || !['Physics', 'Chemistry', 'Mathematics'].includes(item.subj)) return false;
    if (!['SCQ', 'MCQ', 'INT'].includes(item.type)) return false;
    if (item.type === 'SCQ' && (!Array.isArray(item.opts) || item.opts.length !== 4 || typeof item.ans !== 'number')) return false;
    if (item.type === 'MCQ' && (!Array.isArray(item.opts) || item.opts.length !== 4 || !Array.isArray(item.ans) || item.ans.length === 0)) return false;
    if (item.type === 'INT' && (typeof item.ans !== 'number' || item.ans < 0 || !Number.isInteger(item.ans))) return false;
    const isDuplicate = existing.some(e => e.q.slice(0, 75).toLowerCase() === item.q.slice(0, 75).toLowerCase());
    return !isDuplicate;
  }).map((item, idx) => ({
    ...item,
    id: `LIVE-${Date.now()}-${idx + 1}`,
    harvestedAt: new Date().toISOString()
  }));

  if (valid.length > 0) {
    const updated = [...existing, ...valid];
    fs.writeFileSync(FEED_FILE, JSON.stringify(updated, null, 2));
    console.log(`Added ${valid.length} new questions. Total live feed: ${updated.length}`);
  } else {
    console.log('No unique valid questions added this cycle.');
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
