// Пошук річних архівів «Єдиного державного реєстру судових рішень».
const UA = { 'User-Agent': 'zasidannia-open-data-reader/1.0 (personal court calendar)' };
const KNOWN = { 2026: '16ab7f06-7414-405f-8354-0a492475272d', 2025: '2a95ae17-ed46-42ae-ad66-dd9b7a727bb7' };
// Паспорти тих самих архівів на сайті ДСА (court.gov.ua). Архіву за 2026 рік там немає.
const DSA = { 2023: 826, 2024: 829, 2025: 879 };

async function getJson(get, url) {
  const r = await get(url, { headers: UA });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
async function findZipDsa(year, get) {
  if (!DSA[year]) return null;
  const pass = await getJson(get, `https://dsa.court.gov.ua/open_data_json.php?json=${DSA[year]}`);
  const url = pass['Файли'].map((o) => Object.values(o)[0]).find((u) => /\.zip$/i.test(u));
  if (!url) return null;
  const h = await get(url, { method: 'HEAD', headers: UA });
  if (!h.ok) return null;
  const lm = h.headers.get('last-modified');
  return { url, modified: lm ? new Date(lm).toISOString() : 'dsa', size: +h.headers.get('content-length') || 0 };
}
async function findZipGov(year, get) {
  const pick = (pkg) => {
    const r = (pkg.resources || []).filter((x) => /zip/i.test(x.format) && x.url.includes(String(year)))
      .sort((a, b) => (a.last_modified < b.last_modified ? 1 : -1))[0];
    return r ? { url: r.url, modified: r.last_modified, size: r.size } : null;
  };
  if (KNOWN[year]) {
    const j = await getJson(get, `https://data.gov.ua/api/3/action/package_show?id=${KNOWN[year]}`);
    const r = pick(j.result);
    if (r) return r;
  }
  const q = encodeURIComponent(`title:"реєстр судових рішень за ${year} рік"`);
  const j = await getJson(get, `https://data.gov.ua/api/3/action/package_search?rows=10&q=${q}`);
  for (const p of j.result.results) {
    if (p.title.includes(String(year))) {
      const r = pick(p);
      if (r) return r;
    }
  }
  return null;
}
// Повертає опис архіву або null, якщо портал відповів, що архіву немає. Збій порталу дає виняток.
export async function findZip(year, get = fetch) {
  try {
    const r = await findZipDsa(year, get);
    if (r) return r;
  } catch (e) {
    console.warn(`Сайт ДСА (${year}):`, e.message);
  }
  return findZipGov(year, get);
}

// Шукає архіви за всі роки. На початку року архіву за новий рік ще немає: тоді рік потрапляє у missing.
// Без архіву за інший рік зникли б його рішення, тому це помилка, і лишаються попередні дані.
// prevUrl: адреса опублікованого dec.json. Якщо там новий рік уже був, його зникнення теж помилка.
export async function findArchives(years, currentYear, { get = fetch, prevUrl = '' } = {}) {
  const infos = {};
  const missing = [];
  for (const y of years) {
    infos[y] = await findZip(y, get);
    if (infos[y]) continue;
    delete infos[y];
    if (y !== currentYear || KNOWN[y] || years.length < 2) throw new Error(`архів за ${y} рік не знайдено`);
    if (prevUrl) {
      const prev = await getJson(get, prevUrl);
      if (prev.sourceModified && prev.sourceModified[y]) throw new Error(`архів за ${y} рік був раніше, а тепер його не знайдено`);
    }
    missing.push(y);
  }
  return { infos, missing };
}
