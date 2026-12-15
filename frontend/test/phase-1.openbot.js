// Function body for openbot_browser.run_script, on a local instance using ruang_kelak_test.
// Run once at desktop width and once at 375 px. Only synthetic fixtures are submitted.
const origin = 'http://localhost:3000';
const marker = String(Date.now());
const email = 'browser-' + marker + '@example.test';
const password = 'Ruang uji ' + marker;
const photo = async (filename) => {
  await waitFor(() => document.querySelector('main img')?.naturalWidth > 0);
  const state = await evaluate(() => ({
    src: decodeURIComponent(document.querySelector('main img').getAttribute('src')),
    width: innerWidth,
    overflow: document.documentElement.scrollWidth > innerWidth,
  }));
  if (state.overflow || !state.src.includes('/images/' + filename)) throw Error('Layout/photo failed: ' + filename);
  return state.width;
};

await navigate(origin);
await waitFor('Untuk segala hal yang belum waktunya disampaikan.');
const width = await photo('landing-memory.jpg');
await click(role('link', 'Tulis cerita pribadi'));
await waitFor('Konfirmasi kata sandi');
await navigate(origin);
await click(role('link', 'Mulai cerita bersama'));
await waitFor('Konfirmasi kata sandi');
await photo('register-assembly.jpg');
await type('input[name=name]', 'Pembaca Uji');
await type('input[name=email]', email);
await type('input[name=password]', password);
await type('input[name=confirmPassword]', 'berbeda');
await click(role('button', 'Buat akun'));
await waitFor('Konfirmasi kata sandi belum cocok.');
await type('input[name=confirmPassword]', password);
await click(role('button', 'Buat akun'));
await waitFor('Akun berhasil dibuat. Silakan masuk.');
await photo('login-reflection.jpg');
await type('input[name=email]', email);
await type('input[name=password]', 'contoh yang salah');
await click(role('button', 'Masuk'));
await waitFor('Email atau kata sandi salah.');
await type('input[name=password]', password);
await click(role('button', 'Masuk'));
await waitFor('Belum ada kapsul');
await waitFor(email);
await navigate(origin + '/workspace');
await waitFor(email);
await click(role('button', 'Keluar'));
await waitFor('Selamat datang kembali.');
await navigate(origin + '/workspace');
await waitFor('Selamat datang kembali.');
return { passed: ['QA-205', 'QA-401', 'QA-402', 'QA-403', 'QA-404', 'QA-405', 'QA-406'], width };
