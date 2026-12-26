// Uji skenario "reload kembali ke tempat yang sama". Jalankan lewat Playwright MCP:
//   browser_run_code_unsafe({ filename: 'tests/e2e/persistence.scenario.js' })
// Memakai akun percobaan baru (bukan akun asli); ID-nya dikembalikan supaya bisa dihapus.
async (page) => {
  const BASE = 'http://localhost:4180';
  const results = [];
  const check = (name, ok, detail = '') => results.push({ ok: !!ok, name, detail: String(detail).slice(0, 160) });
  const wait = (ms) => page.waitForTimeout(ms);

  const init = await (await page.request.post(`${BASE}/api/student/init`, { data: {} })).json();
  const id = init.studentId;
  const H = { 'x-student-id': id };
  await page.request.post(`${BASE}/api/theme`, { data: { theme: 'programmer' }, headers: H });

  let expectId = id;
  // Pengaman: berhenti kalau halaman ternyata memakai akun lain (jangan sampai menyentuh akun asli)
  const guard = async () => {
    const sid = await page.evaluate(() => localStorage.getItem('dev-english-student-id'));
    if (sid !== expectId) throw new Error(`Berhenti: halaman memakai akun ${sid}, bukan akun uji ${expectId}`);
  };
  const open = async (path) => {
    await page.goto(BASE + path);
    await page.waitForSelector('[role=tab]', { timeout: 15000 });
    await wait(1500);
    await guard();
  };
  const reload = async () => {
    await page.reload();
    await page.waitForSelector('[role=tab]', { timeout: 15000 });
    await wait(1500);
    await guard();
  };
  const activeTab = () => page.evaluate(() => document.querySelector('[role=tab][data-state=active]')?.textContent?.trim());
  const soalNo = () => page.evaluate(() => (document.body.innerText.match(/Soal (\d+) dari \d+/) || [])[1]);
  const url = () => page.evaluate(() => location.search);
  const clickTab = (label) =>
    page.evaluate((l) => {
      const t = [...document.querySelectorAll('[role=tab]')].find((x) => x.textContent.trim().startsWith(l));
      t?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    }, label);
  const typeInto = (selector, text) =>
    page.evaluate(
      ([s, t]) => {
        const el = document.querySelector(s);
        if (!el) return false;
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, t);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      },
      [selector, text],
    );

  await page.goto(BASE + '/');
  // tunggu halaman akun lama selesai init, kalau tidak ia menulis ulang kode siswanya setelah kita ganti
  await page.waitForLoadState('networkidle');
  await wait(2500);
  const original = await page.evaluate((sid) => {
    const prev = localStorage.getItem('dev-english-student-id');
    // tiru ganti akun di aplikasi (lib/student.ts writeStored): buang cache milik akun lama
    ['dev-english-sd-progress-v1', 'dev-english-sd-nav-v1', 'dev-english-curriculum-v3'].forEach((k) => localStorage.removeItem(k));
    localStorage.setItem('dev-english-student-id', sid);
    return prev;
  }, id);

  // 1. Deep link ke setiap tab
  const TABS = { theory: 'Materi', quiz: 'Latihan', review: 'Ulang', free: 'Bebas', method: 'Metode', report: 'Rapor' };
  for (const [key, label] of Object.entries(TABS)) {
    await open(`/?p=0&tab=${key}`);
    const t = await activeTab();
    check(`Link langsung ?tab=${key} membuka ${label}`, t?.startsWith(label), t);
  }

  // 2. Nomor soal dari link + bertahan saat reload & pindah tab
  await open('/?p=0&tab=quiz&q=7');
  check('Link ?q=7 membuka Soal 7', (await soalNo()) === '7', await soalNo());
  await reload();
  check('Reload tetap di Soal 7', (await soalNo()) === '7', await soalNo());
  await clickTab('Materi');
  await wait(500);
  await clickTab('Latihan');
  await wait(500);
  check('Materi -> Latihan kembali ke Soal 7', (await soalNo()) === '7', await soalNo());

  // 3. Pindah soal dengan tombol -> URL ikut
  await page.locator('button[aria-label="Lanjut"]').first().click();
  await wait(600);
  check('Tombol Lanjut mengubah URL ke q=8', (await url()).includes('q=8'), await url());
  await reload();
  check('Reload setelah Lanjut tetap di Soal 8', (await soalNo()) === '8', await soalNo());

  // 4. Draf jawaban Latihan sebelum diperiksa (cari soal ketik)
  let typingQ = 0;
  for (let n = 1; n <= 25 && !typingQ; n++) {
    await open(`/?p=0&tab=quiz&q=${n}`);
    if (await page.evaluate(() => !!document.querySelector('#answer-field'))) typingQ = n;
  }
  if (typingQ) {
    await typeInto('#answer-field', 'draf jawaban latihan');
    await wait(800);
    await reload();
    const v = await page.evaluate(() => document.querySelector('#answer-field')?.value);
    check(`Draf jawaban Latihan Soal ${typingQ} (belum diperiksa) bertahan saat reload`, v === 'draf jawaban latihan', v);
    await clickTab('Materi');
    await wait(400);
    await clickTab('Latihan');
    await wait(600);
    const v2 = await page.evaluate(() => document.querySelector('#answer-field')?.value);
    check('Draf jawaban Latihan bertahan saat pindah tab', v2 === 'draf jawaban latihan', v2);
  } else {
    check('Draf jawaban Latihan: tidak ada soal ketik di pertemuan ini', false);
  }

  // 5. Link tidak valid / terkunci
  await open('/?p=0&tab=ngawur&q=999');
  check('tab tidak dikenal -> jatuh ke Materi', (await activeTab())?.startsWith('Materi'), await activeTab());
  await open('/?p=0&tab=quiz&q=999');
  check('q terlalu besar -> soal terakhir, tidak error', !!(await soalNo()), await soalNo());
  await open('/?p=15&tab=quiz');
  check('Pertemuan terkunci di link -> diarahkan ke pertemuan yang terbuka', (await url()).includes('p=0'), await url());

  // 6. Bebas: soal, draf, topik sendiri
  await open('/?p=0&tab=free');
  const taskSel = 'select';
  const chosen = await page.evaluate(() => {
    const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.textContent.includes('Topik sendiri')));
    if (!s) return null;
    s.value = s.options[2]?.value || s.options[1].value;
    s.dispatchEvent(new Event('change', { bubbles: true }));
    return s.value;
  });
  await wait(300);
  await typeInto('textarea[aria-label="Kalimatmu"]', 'draf bebas satu');
  await wait(500);
  await reload();
  const free = await page.evaluate(() => ({
    task: [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.textContent.includes('Topik sendiri')))?.value,
    draft: document.querySelector('textarea[aria-label="Kalimatmu"]')?.value,
  }));
  check('Bebas: soal pilihan bertahan', free.task === chosen, `${free.task} vs ${chosen}`);
  check('Bebas: draf kalimat bertahan', free.draft === 'draf bebas satu', free.draft);
  void taskSel;

  // 7. Tanya AI: terbuka + draf
  await page.locator('button:has-text("Tanya AI")').first().click();
  await wait(500);
  await typeInto('textarea[aria-label="Pertanyaan untuk AI"]', 'draf tanya ai');
  await wait(500);
  check('Tanya AI terbuka -> URL berisi chat=', (await url()).includes('chat='), await url());
  await reload();
  const chat = await page.evaluate(() => document.querySelector('textarea[aria-label="Pertanyaan untuk AI"]')?.value);
  check('Tanya AI tetap terbuka setelah reload', chat !== undefined, chat);
  check('Draf Tanya AI bertahan', chat === 'draf tanya ai', chat);
  await page.keyboard.press('Escape');
  await wait(400);
  check('Tanya AI ditutup -> chat= hilang dari URL', !(await url()).includes('chat='), await url());

  // 8. Tombol Back browser
  await open('/?p=0&tab=theory');
  await clickTab('Rapor');
  await wait(400);
  await page.goBack().catch(() => {});
  await wait(1500);
  const backTab = await activeTab().catch(() => null);
  check('Tombol Back browser kembali ke tab sebelumnya (Materi)', backTab?.startsWith('Materi'), `${backTab} @ ${page.url()}`);

  // 8b. Ulang: sesi yang sedang berjalan
  await open('/?p=0&tab=review');
  const startBtn = page.locator('button:has-text("Mulai")').last();
  if (await startBtn.count()) {
    await startBtn.click();
    await wait(800);
    const before = await page.evaluate(() => document.body.innerText.match(/(\d+) soal lagi|Soal \d+ dari \d+|sisa \d+/i)?.[0] || document.querySelector('main')?.innerText.slice(0, 80));
    await reload();
    const after = await page.evaluate(() => document.body.innerText.match(/(\d+) soal lagi|Soal \d+ dari \d+|sisa \d+/i)?.[0] || document.querySelector('main')?.innerText.slice(0, 80));
    check('Ulang: sesi berjalan tetap lanjut setelah reload', before === after, `${before} | ${after}`);
  } else {
    check('Ulang: (lewati, tidak ada soal untuk diulang)', true);
  }

  // 9. Ganti akun: draf tidak bocor
  await page.waitForLoadState('networkidle');
  await wait(1500);
  const other = await (await page.request.post(`${BASE}/api/student/init`, { data: {} })).json();
  await page.request.post(`${BASE}/api/theme`, { data: { theme: 'programmer' }, headers: { 'x-student-id': other.studentId } });
  await page.evaluate((sid) => {
    ['dev-english-sd-progress-v1', 'dev-english-sd-nav-v1', 'dev-english-curriculum-v3'].forEach((k) => localStorage.removeItem(k));
    localStorage.setItem('dev-english-student-id', sid);
  }, other.studentId);
  expectId = other.studentId;
  await open('/?p=0&tab=free');
  const leak = await page.evaluate(() => document.querySelector('textarea[aria-label="Kalimatmu"]')?.value);
  check('Akun lain tidak melihat draf Bebas akun pertama', !leak, leak);

  // kembalikan akun asli di browser ini
  await page.evaluate((prev) => {
    ['dev-english-sd-progress-v1', 'dev-english-sd-nav-v1', 'dev-english-curriculum-v3'].forEach((k) => localStorage.removeItem(k));
    if (prev) localStorage.setItem('dev-english-student-id', prev);
  }, original);
  await page.goto(BASE + '/');

  return { ids: [id, other.studentId], passed: results.filter((r) => r.ok).length, total: results.length, results };
}
