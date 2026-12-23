import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { extractCaseNumbers, fileToText } from '../web/core.js';
import { DataClient, kyivDate, normCase, mergeItems, buildIcs, utf8ToB64, b64ToUtf8, tokenize } from '../web/core.js';
import { TsvParser } from '../scripts/tsv.mjs';
const dir = process.argv[2];
// 1. розбір малими шматками дає той самий результат
const text = readFileSync(new URL('./sample.csv', import.meta.url), 'utf8');
const all = []; const p1 = new TsvParser((f) => all.push(f)); p1.push(text); p1.end();
for (const size of [1, 2, 3, 7, 50]) {
  const got = []; const p = new TsvParser((f) => got.push(f));
  for (let i = 0; i < text.length; i += size) p.push(text.slice(i, i + size)); p.end();
  assert.deepEqual(got, all, 'chunk ' + size);
}
assert.equal(all.length, 11); assert.equal(all[2][5].includes('\r\n'), true); assert.equal(all[1][5].includes('"УКР КРЕДИТ ФІНАНС"'), true);
// 2. клієнт даних
const dc = new DataClient(async (path) => { const f = dir + '/' + path.split('?')[0]; if (!existsSync(f)) return null; const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); });
const meta = await dc.meta(); console.log('meta', meta.rows, meta.from, meta.stop, Object.keys(meta.shards));
assert.equal(meta.rows, 7); // 1 старий рядок відкинуто, 1 дубль прибрано
let r = await dc.findCase('127/33448/26'); assert.equal(r.rows.length, 1); assert.equal(r.rows[0].room, '№5');
r = await dc.findCase(' 127 / 23233 / 26 '); assert.equal(r.rows.length, 1); assert.equal(r.rows[0].court, 'Вінницький апеляційний суд');
r = await dc.findCase('127/2'); assert.equal(r.rows.length, 1);
r = await dc.findCase('2-1234/09'); assert.equal(r.rows.length, 1);
r = await dc.findCase('999/1/26'); assert.equal(r.rows.length, 0);
r = await dc.findCase('абв'); assert.equal(r.error, 'format');
r = await dc.findName('Юрченко Тарас Петрович'); assert.deepEqual(r.rows.map(x => x.case), ['127/33448/26', '127/23233/26']);
r = await dc.findName('юрченко'); assert.equal(r.rows.length, 4);
r = await dc.findName('Юрченко', { court: 'господарськ' }); assert.equal(r.rows.length, 1);
r = await dc.findName("Д'яченко Мар'яна"); assert.equal(r.rows.length, 1);
r = await dc.findName('рогова вікторія'); assert.equal(r.rows.length, 1);
r = await dc.findName('надзвичайних ситуацій'); assert.equal(r.rows.length, 1); assert.ok(!r.rows[0].involved.includes('\n'));
r = await dc.findName('аб'); assert.equal(r.error, 'short');
r = await dc.findName('неіснуючий'); assert.equal(r.rows.length, 0);
// 3. час
assert.equal(kyivDate('2026-11-20T09:30').toISOString(), '2026-11-20T07:30:00.000Z');
assert.equal(kyivDate('2026-07-01T09:30').toISOString(), '2026-07-01T06:30:00.000Z');
assert.equal(normCase('127/33448/26 '), '127/33448/26');
// 4. злиття
const m = mergeItems([{ id: 'a', u: 1, c: 1 }, { id: 'b', u: Date.now(), c: 2, del: true }], [{ id: 'a', u: 3, c: 1, title: 'x' }, { id: 'b', u: 2, c: 2 }]);
assert.equal(m[0].title, 'x'); assert.equal(m[1].del, true);
assert.equal(b64ToUtf8(utf8ToB64('Справа № 1 ї')), 'Справа № 1 ї');
const ics = buildIcs((await dc.findCase('127/33448/26')).rows); assert.ok(ics.includes('TRIGGER:-P1D') && ics.includes('TRIGGER:-PT1H') && ics.includes('DTSTART:20261120T073000Z'));
for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, 'fold');
assert.deepEqual(extractCaseNumbers('Справа № 127/33448/26, а також 902 / 44 / 26 і 127/33448/26; 755/1/26-к; дата 11/11/2026 та 1/2/3/4'), ['127/33448/26', '902/44/26', '755/1/26-к']);
{
  const b = readFileSync(new URL('./sample.xlsx', import.meta.url));
  const t = await fileToText(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  assert.deepEqual(extractCaseNumbers(t).sort(), ['127/33448/26', '129/56/25', '902/44/26']);
}
assert.deepEqual(extractCaseNumbers(await fileToText(new TextEncoder().encode('a;127/1/26\nb;128/2/26').buffer)), ['127/1/26', '128/2/26']);
// 6. судові рішення
{
  const { caseBase, mergeRead, reviewUrl } = await import('../web/core.js');
  assert.equal(caseBase('127/33448/26-ц (2/127/5/26)'), '127/33448/26'); assert.equal(caseBase('2-1234/09'), '2-1234/09');
  const dm = await dc.decMeta(); assert.equal(dm.rows, 6); assert.equal(dm.forms[5], 'Ухвала');
  const d = await dc.decisions('127/33448/26'); assert.deepEqual(d.map((x) => x.id), [140000002, 140000001, 139000003]);
  assert.equal(d[0].form, 'Постанова'); assert.equal(d[0].adj, '2026-11-09'); assert.equal(d[0].recv, '2026-11-10'); assert.equal(d[0].court, 'Вінницький міський суд Вінницької області'); assert.equal(d[2].pub, false);
  assert.equal((await dc.decisions('902/44/26')).length, 1); assert.equal((await dc.decisions('999/1/26')).length, 0);
  assert.equal(reviewUrl(5), 'https://reyestr.court.gov.ua/Review/5');
  const today = new Date().toISOString().slice(0, 10);
  const mr = mergeRead({ ra: '2026-11-01', read: { 1: today, 2: '2026-10-01' } }, { ra: '2026-10-15', read: { 3: today } });
  assert.equal(mr.ra, '2026-11-01'); assert.deepEqual(Object.keys(mr.read), ['1', '3']);
}
// 7. документи: позначки і стани
{
  const { mergeMarks, docStatus, docDue } = await import('../web/core.js');
  const now = Date.now();
  const mm = mergeMarks({ b: { s: 'done', u: now }, a: { u: now - 5, note: 'x', s: '' } }, { a: { s: 'skip', u: now }, c: { s: 'done', u: 1 }, d: null });
  assert.deepEqual(Object.keys(mm), ['a', 'b']);
  assert.deepEqual(mm.a, { s: 'skip', due: '', note: '', u: now });
  assert.equal(JSON.stringify(mergeMarks(mm, null)), JSON.stringify(mm));
  assert.equal(docStatus({ kind: 'act' }, null), 'open'); assert.equal(docStatus({ kind: 'info' }, null), 'info');
  assert.equal(docStatus({ kind: 'info' }, { s: 'open' }), 'open'); assert.equal(docStatus({ kind: 'act' }, { s: 'done' }), 'done'); assert.equal(docStatus({}, { s: 'skip' }), 'skip');
  assert.deepEqual(docDue({ due: '2026-11-20', dk: 'p' }, null), { date: '2026-11-20', kind: 'p' });
  assert.deepEqual(docDue({ due: '2026-11-20' }, { due: '' }), { date: '2026-11-20', kind: 'c' });
  assert.deepEqual(docDue({ due: '2026-11-20', dk: 'p' }, { due: '2026-11-18' }), { date: '2026-11-18', kind: 'u' });
  assert.equal(docDue({}, null), null);
}
// Архіви рішень на початку нового року
{
  const { findArchives } = await import('../scripts/edrsr-archives.mjs');
  const { decSourceTime } = await import('../web/core.js');
  const portal = (have, { fail = 0, prev = {} } = {}) => async (url) => {
    const json = (o) => ({ ok: true, json: async () => o });
    if (url === 'prev') return json({ sourceModified: prev });
    if (url.includes('dsa.court.gov.ua')) return { ok: false, status: 503 };
    const year = url.includes('16ab7f06') ? 2026 : url.includes('2a95ae17') ? 2025 : +/(20\d\d)/.exec(decodeURIComponent(url).split('q=')[1])[1];
    if (year === fail) return { ok: false, status: 502 };
    const pkg = { title: `Єдиний державний реєстр судових рішень за ${year} рік`, resources: have.includes(year) ? [{ format: 'ZIP', url: `https://x/${year}.zip`, last_modified: `${year}-12-30T10:00:00`, size: 1 }] : [] };
    return json({ result: url.includes('package_show') ? pkg : { results: [pkg] } });
  };
  const years = [2024, 2025, 2026, 2027];
  const old = [2024, 2025, 2026];
  const warn = console.warn; console.warn = () => {};
  const a = await findArchives(years, 2027, { get: portal(old), prevUrl: 'prev' });
  assert.deepEqual(a.missing, [2027]); assert.deepEqual(Object.keys(a.infos), ['2024', '2025', '2026']);
  assert.deepEqual((await findArchives(years, 2027, { get: portal(years) })).missing, []);
  await assert.rejects(findArchives(years, 2027, { get: portal([2025, 2026, 2027]) }), /2024/);
  await assert.rejects(findArchives(years, 2027, { get: portal(old, { fail: 2027 }) }), /502/);
  await assert.rejects(findArchives(years, 2027, { get: portal(old, { prev: { 2027: 'x' } }), prevUrl: 'prev' }), /раніше/);
  await assert.rejects(findArchives([2025, 2026], 2026, { get: portal([2025]) }), /2026/);
  console.warn = warn;
  assert.equal(decSourceTime({ 2025: 'dsa', 2026: '2026-12-20T10:00:00.123456' }), Date.parse('2026-12-20T10:00:00.123Z'));
  assert.equal(decSourceTime({ local: 'local' }), 0); assert.equal(decSourceTime(null), 0);
}
// Новорічна тема вмикається і вимикається за київською датою
{
  const { holidayInfo, kyivToday } = await import('../web/core.js');
  assert.equal(holidayInfo('2026-12-22'), null); assert.equal(holidayInfo('2027-01-07'), null);
  assert.equal(holidayInfo('2026-12-23').sub, 'До Нового року 9 днів');
  assert.equal(holidayInfo('2026-12-28').sub, 'До Нового року 4 дні');
  assert.equal(holidayInfo('2026-12-30').sub, 'До Нового року 2 дні');
  assert.ok(holidayInfo('2027-01-06'));
  assert.ok(holidayInfo(kyivToday(Date.parse('2027-01-06T21:59:00Z'))));
  assert.equal(holidayInfo(kyivToday(Date.parse('2027-01-06T22:00:00Z'))), null);
}
console.log('OK');
