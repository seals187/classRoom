// Bausteine im Auftrags-Editor bearbeiten: Rechtsklick-Menü an Badge/Kasten/Video/Linie (Ändern, Löschen),
// Backspace hinter bzw. Entf vor einem Badge löscht es als Ganzes, Klick hinter ein Badge am Zeilenende,
// eigene Sozialform, Rückgängig, Speichern ohne Platzhalter. Screenshots bs-*.png.
const { open, session, check, done, BASE } = require('./lib.cjs');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const HTML =
  '<ol><li>Buch lesen <span class="badge time">10 min</span></li><li>Fragen beantworten <span class="badge social">einzeln</span></li></ol>' +
  '<div class="box warn"><p>Achtung, Text bleibt</p></div><p>Weiter <span class="badge profi">Profi</span></p>' +
  '<hr><div class="video" data-yt="dQw4w9WgXcQ">youtu.be/dQw4w9WgXcQ</div><p>Ende</p>';

(async () => {
  const browser = await open();
  const p = await session(browser, 'test', 'testtest123');
  const cls = (await p.api('/api/classes', 'POST', { name: 'Klasse 7A', color: '#3b6fe0' })).data;
  await p.api('/api/settings', 'PUT', { classId: cls.id });
  const a = (await p.api('/api/assignments', 'POST', { title: 'Bausteine', html: HTML, images: [], classIds: [cls.id], date: null })).data;

  await p.goto(BASE + `/auftraege/${a.id}`); await wait(500);
  await p.click('button[title=Bearbeiten]'); await wait(400);
  const ed = '.content.editable';
  const html = () => p.$eval(ed, (e) => e.innerHTML.replaceAll('\u200b', '').replaceAll('&nbsp;', '\xa0'));
  const rect = (sel) => p.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const pieceButtons = () => p.$$eval('.piece-bar button', (bs) => bs.map((b) => b.textContent.trim()));
  const clickPiece = (text) => p.evaluate((t) => [...document.querySelectorAll('.piece-bar button')].find((b) => b.textContent.trim().startsWith(t)).click(), text);
  const rightClick = async (sel) => { const r = await rect(sel); await p.mouse.click(r.x + r.w / 2, r.y + r.h / 2, { button: 'right' }); await wait(200); };
  const dialog = async (value) => {
    await p.waitForSelector('.dialog input');
    await p.$eval('.dialog input', (i) => { i.value = ''; });
    await p.type('.dialog input', value);
    await p.keyboard.press('Enter'); await wait(250);
  };

  // --- Klick hinter das Badge am Zeilenende + Backspace ---
  let r = await rect('.editable li:first-child .badge');
  await p.mouse.click(r.x + r.w + 30, r.y + r.h / 2); await wait(150);
  await p.keyboard.press('Backspace'); await wait(150);
  let h = await html();
  check('Backspace hinter Zeit-Badge (Zeilenende) löscht es ganz', !h.includes('badge time') && />Buch lesen[ \xa0]<\/li>/.test(h), h.slice(0, 200));
  await p.keyboard.type('X');
  h = await html();
  check('Cursor steht danach an der Stelle des Badges', />Buch lesen[ \xa0]X<\/li>/.test(h), h.slice(0, 200));
  await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.press('z'); await p.keyboard.up('Control'); await wait(150);
  h = await html();
  check('Strg+Z holt das Badge zurück', h.includes('10 min</span>') && !h.includes('lesen X'), h.slice(0, 200));

  // --- Linksklick auf ein Badge setzt den Cursor dahinter ---
  await p.click('.editable li:first-child .badge'); await wait(150);
  check('Linksklick öffnet kein Menü', !(await p.$('.piece-bar')));
  await p.keyboard.type('!');
  h = await html();
  check('Linksklick auf Badge: Cursor dahinter', /10 min<\/span>!/.test(h), h.slice(0, 200));
  await p.keyboard.press('Backspace'); await wait(100);

  // --- Entf vor einem Badge ---
  await p.evaluate(() => {
    const t = document.querySelector('.editable p .badge.profi').previousSibling;
    const rg = document.createRange(); rg.setStart(t, t.textContent.length); rg.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(rg);
  });
  await p.keyboard.press('Delete'); await wait(150);
  h = await html();
  check('Entf vor Profi-Badge löscht es', !h.includes('badge profi') && /<p>Weiter[ \xa0](<br>)?<\/p>/.test(h.replaceAll('&nbsp;', '\xa0')), h);
  await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control'); await wait(150);

  // --- Rechtsklick: Zeitangabe ändern ---
  await rightClick('.editable .badge.time');
  check('Rechtsklick Zeit: Minuten ändern, Löschen', JSON.stringify(await pieceButtons()) === JSON.stringify(['⏱ Minuten ändern…', '🗑 Löschen']), JSON.stringify(await pieceButtons()));
  await p.screenshot({ path: '/out/bs-zeit.png' });
  await clickPiece('⏱');
  const prefilled = await p.$eval('.dialog input', (i) => i.value);
  check('Minuten-Dialog mit altem Wert', prefilled === '10', prefilled);
  await dialog('25');
  h = await html();
  check('Zeit geändert auf 25 min', h.includes('>25 min</span>'), h.slice(0, 200));

  // --- Rechtsklick: Sozialform wechseln, eigene, rückgängig ---
  await rightClick('.editable .badge.social');
  check('Rechtsklick Sozialform: einzeln (aktiv), zu zweit, Gruppe, Eigene…, Löschen',
    JSON.stringify(await pieceButtons()) === JSON.stringify(['einzeln', 'zu zweit', 'Gruppe', 'Eigene…', '🗑 Löschen']) && (await p.$eval('.piece-bar button.on', (b) => b.textContent)) === 'einzeln',
    JSON.stringify(await pieceButtons()));
  await p.screenshot({ path: '/out/bs-sozial.png' });
  await clickPiece('Gruppe'); await wait(150);
  h = await html();
  check('Sozialform → Gruppe', h.includes('>Gruppe</span>'));
  await rightClick('.editable .badge.social');
  await clickPiece('Eigene');
  await dialog('Teamarbeit');
  h = await html();
  check('Eigene Sozialform „Teamarbeit“', h.includes('badge social" contenteditable="false">Teamarbeit</span>'), h.slice(0, 300));
  await rightClick('.editable .badge.social');
  const custom = await pieceButtons();
  check('Menü zeigt eigene Sozialform aktiv', custom.includes('Teamarbeit ✎') && (await p.$eval('.piece-bar button.on', (b) => b.textContent)).includes('Teamarbeit'), JSON.stringify(custom));
  await p.keyboard.press('Escape'); await wait(100);
  check('Esc schließt das Menü', !(await p.$('.piece-bar')));
  await p.click('.toolbar button[aria-label=Rückgängig]'); await wait(150);
  h = await html();
  check('↶ macht Sozialform-Änderung rückgängig', h.includes('>Gruppe</span>'), h.slice(0, 300));

  // --- Eigene Sozialform beim Einfügen ---
  await p.evaluate(() => [...document.querySelectorAll('.toolbar .drop > button')].find((b) => b.textContent.includes('Baustein')).click()); await wait(150);
  await p.evaluate(() => [...document.querySelectorAll('.menu .item')].find((b) => b.textContent.includes('Sozialform')).click()); await wait(150);
  const subs = await p.$$eval('.menu .sub-items button', (bs) => bs.map((b) => b.textContent));
  check('Einfügen-Menü: einzeln, zu zweit, Gruppe, Eigene…', JSON.stringify(subs) === JSON.stringify(['einzeln', 'zu zweit', 'Gruppe', 'Eigene…']), JSON.stringify(subs));
  await p.keyboard.press('Escape');
  await p.mouse.click(5, 5); await wait(100);

  // --- Kasten: Art wechseln, löschen mit Text ---
  h = await html();
  check('Kasten noch da', h.includes('class="box warn"'), h);
  await rightClick('.editable .box');
  check('Rechtsklick Kasten: Material, Tipp, Wichtig (aktiv), Löschen',
    JSON.stringify(await pieceButtons()) === JSON.stringify(['📦 Material', '💡 Tipp', '⚠️ Wichtig', '🗑 Löschen']) && (await p.$eval('.piece-bar button.on', (b) => b.textContent)).includes('Wichtig'),
    JSON.stringify(await pieceButtons()));
  await p.screenshot({ path: '/out/bs-kasten.png' });
  await clickPiece('💡'); await wait(150);
  h = await html();
  check('Kasten → Tipp, Text bleibt', h.includes('<div class="box tip"><p>Achtung, Text bleibt</p></div>'), h);
  // Backspace am Anfang eines Kastens mit Text löscht ihn nicht
  await p.evaluate(() => {
    const t = document.querySelector('.editable .box p').firstChild;
    const rg = document.createRange(); rg.setStart(t, 0); rg.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(rg);
  });
  await p.keyboard.press('Backspace'); await wait(100);
  check('Backspace am Kasten-Anfang löscht Kasten mit Text nicht', (await html()).includes('<div class="box tip"><p>Achtung, Text bleibt</p></div>'));
  await rightClick('.editable .box');
  await clickPiece('🗑'); await wait(150);
  h = await html();
  check('Kasten mit Text per Menü gelöscht', !h.includes('class="box') && !h.includes('Achtung'), h);

  // --- Video ändern, Linie löschen ---
  await rightClick('.editable .video');
  check('Rechtsklick Video: Adresse ändern, Löschen', JSON.stringify(await pieceButtons()) === JSON.stringify(['▶ Adresse ändern…', '🗑 Löschen']));
  await clickPiece('▶');
  await dialog('https://youtu.be/aqz-KE-bpKQ');
  check('Video-Adresse geändert', (await html()).includes('data-yt="aqz-KE-bpKQ"'));
  await rightClick('.editable hr');
  check('Rechtsklick Linie: nur Löschen', JSON.stringify(await pieceButtons()) === JSON.stringify(['🗑 Löschen']));
  await clickPiece('🗑'); await wait(150);
  check('Linie gelöscht', !(await html()).includes('<hr>'));

  // Normaler Text: Menü des Browsers (kein eigenes)
  await rightClick('.editable li:first-child');
  check('Rechtsklick auf normalen Text: kein Baustein-Menü', !(await p.$('.piece-bar')));

  // --- Speichern ---
  await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Speichern').click());
  await wait(800);
  const saved = (await p.api(`/api/assignments/${a.id}`, 'PUT', {})).data;
  const sh = saved.html ?? '';
  check('Gespeichert: 25 min, Gruppe, Profi, neues Video, ohne Kasten/Linie', ['>25 min</span>', '>Gruppe</span>', 'badge profi', 'aqz-KE-bpKQ'].every((s) => sh.includes(s)) && !sh.includes('class="box') && !sh.includes('<hr'), sh);
  check('Keine Platzhalter gespeichert', !sh.includes('\u200b'));
  await p.screenshot({ path: '/out/bs-gespeichert.png' });

  await browser.close();
  done();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
