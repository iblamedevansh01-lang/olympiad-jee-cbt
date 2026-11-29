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

const RESPONSE_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      subj: { type: 'STRING', enum: ['Physics', 'Chemistry', 'Mathematics'] },
      type: { type: 'STRING', enum: ['SCQ', 'MCQ', 'INT'] },
      source: { type: 'STRING' },
      diff: { type: 'STRING', enum: ['Advanced', 'Olympiad'] },
      topic: { type: 'STRING' },
      q: { type: 'STRING' },
      opts: { type: 'ARRAY', items: { type: 'STRING' } },
      ans_scq: { type: 'INTEGER' },
      ans_mcq: { type: 'ARRAY', items: { type: 'INTEGER' } },
      ans_int: { type: 'INTEGER' },
      sol: { type: 'STRING' }
    },
    required: ['subj', 'type', 'source', 'diff', 'topic', 'q', 'opts', 'sol']
  }
};

const prompt = `You are an elite JEE Advanced & Olympiad problem setter. Generate 3 original, rigorous, multi-concept JEE Advanced (AIR < 500 caliber) problems inspired by ${pick.source} focusing on ${pick.focus}.
Rules:
1. Strictly stay inside official JEE Advanced syllabus boundaries (no graduate Lagrangians, curls/divs, or abstract group theory).
2. Set "subj" to "${pick.subj}" and "source" to "${pick.source}".
3. Use clean Unicode math symbols (∫, √, π, θ, ω, Δ, →, ≤, ≥, ², ³) and HTML <sub>/<sup> tags. Keep solutions concise (under 120 words) and avoid unescaped double quotes inside text.
4. For type "SCQ": provide 4 strings in "opts" and set "ans_scq" to 0, 1, 2, or 3.
5. For type "MCQ": provide 4 strings in "opts" and set "ans_mcq" to a sorted array of correct indices like [0, 2].
6. For type "INT": set "opts" to [] and set "ans_int" to a non-negative integer.`;

async function fetchParsedQuestions() {
  for (let attempt = 0; attempt < 4; attempt++) {
    const model = MODELS[attempt % MODELS.length];
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              responseSchema: RESPONSE_SCHEMA,
              temperature: 0.7,
              maxOutputTokens: 4096
            }
          })
        }
      );

      if (!res.ok) {
        const errText = await res.text();
        if ((res.status === 503 || res.status === 429) && attempt < 3) {
          const waitMs = 5000 * (attempt + 1);
          console.warn(`${model} returned HTTP ${res.status}. Retrying in ${waitMs / 1000}s...`);
          await sleep(waitMs);
          continue;
        }
        throw new Error(`Gemini API HTTP ${res.status} (${model}): ${errText}`);
      }

      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
      const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
      return JSON.parse(cleaned);
    } catch (err) {
      if (attempt < 3) {
        console.warn(`Attempt ${attempt + 1} (${model}) failed: ${err.message}. Retrying...`);
        await sleep(3000 * (attempt + 1));
        continue;
      }
      throw err;
    }
  }
}

async function run() {
  const parsed = await fetchParsedQuestions();

  const normalized = parsed.map((item) => {
    let ans = null;
    if (item.type === 'SCQ' && typeof item.ans_scq === 'number') ans = item.ans_scq;
    if (item.type === 'MCQ' && Array.isArray(item.ans_mcq)) ans = [...new Set(item.ans_mcq)].sort((a, b) => a - b);
    if (item.type === 'INT' && typeof item.ans_int === 'number') ans = item.ans_int;
    return {
      subj: item.subj,
      type: item.type,
      source: item.source,
      diff: item.diff,
      topic: item.topic,
      q: item.q,
      opts: item.type === 'INT' ? [] : item.opts,
      ans,
      sol: item.sol
    };
  });

  const valid = normalized.filter((item) => {
    if (!item.q || !item.sol || !['Physics', 'Chemistry', 'Mathematics'].includes(item.subj)) return false;
    if (item.type === 'SCQ' && (!Array.isArray(item.opts) || item.opts.length !== 4 || typeof item.ans !== 'number' || item.ans < 0 || item.ans > 3)) return false;
    if (item.type === 'MCQ' && (!Array.isArray(item.opts) || item.opts.length !== 4 || !Array.isArray(item.ans) || item.ans.length === 0)) return false;
    if (item.type === 'INT' && (typeof item.ans !== 'number' || item.ans < 0 || !Number.isInteger(item.ans))) return false;
    const isDuplicate = existing.some((e) => e.q.slice(0, 75).toLowerCase() === item.q.slice(0, 75).toLowerCase());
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

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
