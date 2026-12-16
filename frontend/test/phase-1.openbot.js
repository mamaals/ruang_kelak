// Function body for openbot_browser.run_script on a local instance.
// Run at 1440 px and 375 px. Only synthetic fixtures are submitted.
const origin = 'http://localhost:3000';
const marker = String(Date.now());
const email = 'phase25-browser-' + marker + '@example.test';
const fixturePassword = 'Public browser fixture ' + marker;
const button = name => role('button', name);
const link = name => role('link', name);
const frames = [];

async function frame(id) {
  const size = await evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth }));
  if (![1440, 375].includes(size.width) || size.scroll > size.client) throw Error(id + ' has an unexpected viewport: ' + JSON.stringify(size));
  frames.push({ id, ...size });
}

async function photo(filename) {
  await waitFor(() => {
    const img = document.querySelector('.polaroid-photo img');
    return img?.complete && img.naturalWidth > 0;
  });
  const source = await evaluate(() => document.querySelector('.polaroid-photo img')?.getAttribute('src'));
  if (!source?.includes(filename)) throw Error('Wrong collage asset for ' + filename);
}

async function create(title) {
  await click(button('+ Create capsule'));
  await waitFor('Create a capsule');
  await type('dialog input[name=title]', title);
  await click('dialog button[type=submit]');
  await waitFor(() => location.pathname.startsWith('/capsules/') && !!document.querySelector('.story-canvas'));
}

await navigate(origin);
await waitFor('Write today, reopen the moment someday.');
await photo('landing-memory.jpg');
await frame('86-40');
const landingLinks = await evaluate(() => [...document.querySelectorAll('.landing-actions a')].map(link => link.getAttribute('href')));
if (landingLinks.length !== 2 || landingLinks.some(path => path !== '/register')) throw Error('Landing routes do not match');

await click(link('Create your own story'));
await waitFor('Begin your story.');
await photo('register-assembly.jpg');
await frame('85-18');
await type('input[name=name]', 'Ruang Kelak Tester');
await type('input[name=email]', email);
await type('input[name=password]', fixturePassword);
await type('input[name=confirmPassword]', 'distinct fixture');
await click(button('Show password'));
if (await evaluate(() => document.querySelector('input[name=password]')?.type) !== 'text') throw Error('Password visibility did not change');
await click(button('Hide password'));
await click(button('Create account'));
await waitFor('Password confirmation does not match.');
await type('input[name=confirmPassword]', fixturePassword);
await click(button('Create account'));

await waitFor('Account created. Please sign in.');
await photo('login-reflection.jpg');
await frame('85-16');
await type('input[name=email]', email);
await type('input[name=password]', 'invalid public fixture');
await click(button('Sign in'));
await waitFor('Invalid email or password.');
await type('input[name=password]', fixturePassword);
await click(button('Sign in'));

await waitFor('No capsules yet');
await frame('157-17');
const ownerBadge = await evaluate(() => document.querySelector('.user-badge')?.getAttribute('title'));
if (ownerBadge !== email) throw Error('Workspace account does not match fixture');
await click(button('+ Create capsule'));
await waitFor('Create a capsule');
await frame('157-143');
const required = await evaluate(() => ({
  total: document.querySelectorAll('dialog[open] input').length,
  required: document.querySelectorAll('dialog[open] input[required]').length,
  focused: document.activeElement?.getAttribute('name'),
}));
if (required.total !== 1 || required.required !== 1 || required.focused !== 'title') throw Error('Create modal input contract failed');
await type('dialog input[name=title]', '   ');
await click('dialog button[type=submit]');
await waitFor('Enter a capsule name of 1–120 valid characters.');
await press('Escape');
await waitFor(() => !document.querySelector('dialog[open]'));
await create('Z first story');
await waitFor('Every story starts somewhere.');
await frame('171-460');
const unavailable = await evaluate(() => [...document.querySelectorAll('.add-blocks button, .editor-top-actions button, .editor-details button[title]')]
  .every(button => button.disabled));
if (!unavailable) throw Error('An unbuilt action was enabled');

await click('a.editor-breadcrumb-link');
await waitFor(() => document.querySelector('.capsule-total')?.textContent === '1 capsule');
await create('A second story');
await click('a.editor-breadcrumb-link');
await waitFor(() => document.querySelector('.capsule-total')?.textContent === '2 capsules');
await selectOption('select[aria-label="Sort capsules"]', ['title:asc']);
await waitFor(() => document.querySelector('.capsule-row-name a')?.textContent === 'A second story');
let counts = await evaluate(() => [...document.querySelectorAll('.sidebar-count')].map(span => span.textContent));
if (counts.join(',') !== '2,2,0,0') throw Error('Incorrect sidebar counts: ' + counts);
await type('input[type=search]', 'FIRST');
await click(button('Search'));
await waitFor(() => document.querySelector('.capsule-total')?.textContent === '1 capsule');
counts = await evaluate(() => [...document.querySelectorAll('.sidebar-count')].map(span => span.textContent));
if (counts.join(',') !== '2,2,0,0') throw Error('Sidebar counts changed with search');
await selectOption('select[aria-label="Filter by status"]', ['SEALED']);
await waitFor('No capsules match your filters');
await click(button('Reset filters'));
await waitFor(() => document.querySelector('.capsule-total')?.textContent === '2 capsules');
await click(button('Shared with me'));
await waitFor('No shared capsules yet');
await click(button('My capsules'));
await waitFor(() => document.querySelector('.capsule-total')?.textContent === '2 capsules');
await click(link('Z first story'));

await waitFor('Every story starts somewhere.');
await click(button('Rename'));
await type('input[name=title]', '<script>alert(1)</script>');
await click(button('Save name'));
await waitFor(() => document.querySelector('h1')?.textContent === '<script>alert(1)</script>');
const detail = await evaluate(() => location.href);
await navigate(detail);
await waitFor(() => document.querySelector('h1')?.textContent === '<script>alert(1)</script>');
const textOnly = await evaluate(() => ['h1', '.editor-crumb'].every(selector => {
  const node = document.querySelector(selector);
  return node?.textContent === '<script>alert(1)</script>' && node.childElementCount === 0;
}));
if (!textOnly) throw Error('Editor title was not rendered as plain text');

await click('a.editor-breadcrumb-link');
await waitFor(() => document.querySelector('.capsule-total')?.textContent === '2 capsules');
const literalRow = await evaluate(() => [...document.querySelectorAll('.capsule-row-name a')]
  .some(link => link.textContent === '<script>alert(1)</script>' && link.childElementCount === 0));
if (!literalRow) throw Error('Workspace title was not rendered as plain text');
await click('.capsule-row-menu summary[aria-label="Actions for <script>alert(1)</script>"]');
await click(button('Delete draft'));
await waitFor(() => !!document.querySelector('dialog[open][role=alertdialog]'));
const confirmation = await evaluate(() => {
  const title = document.querySelector('dialog[open] h2');
  return title?.textContent === 'Delete draft “<script>alert(1)</script>”?' && title.childElementCount === 0;
});
if (!confirmation) throw Error('Delete confirmation did not name the draft as plain text');
await click('dialog button.outline');
await waitFor(() => !document.querySelector('dialog[open]'));
await click(button('Delete draft'));
await click('dialog button.danger-button');
await waitFor(() => document.querySelector('.capsule-total')?.textContent === '1 capsule');
await click(link('A second story'));
await click(button('Delete draft'));
await click('dialog button.danger-button');
await waitFor('No capsules yet');
await click(button('Sign out'));
await waitFor('Welcome back.');
await navigate(detail);
await waitFor('Welcome back.');
return { frames, email, photos: 3, sidebarCounts: true, escapedTitle: true, signedOutRedirect: true };
