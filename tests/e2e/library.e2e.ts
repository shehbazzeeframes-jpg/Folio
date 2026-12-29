// US-05: the library and the 3D book, checked from outside: the built app and the database's own API.
// Needs "npm run db:start". Every test makes its own accounts, so the seeded ones are not touched.
// The database key is never printed.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Browser, type BrowserContext, expect, type Locator, type Page, type Request, test } from '@playwright/test';

const APP = 'http://localhost:3100';
const MAIL = 'http://127.0.0.1:54324/api/v1';
const PASSWORD = 'first-password-1';
const MISSING = '00000000-0000-4000-8000-000000000000';
const NOT_DELETED = "That book couldn't be deleted.";
const HOUR = 3_600_000;

// ---- accounts, as in auth.e2e.ts ----------------------------------------------------------------

function settings(): { url: string; key: string } {
  const file = readFileSync(join(process.cwd(), 'supabase', '.temp', 'folio.env'), 'utf8');
  const url = file.match(/^SUPABASE_URL=(.+)$/m)?.[1]?.trim();
  const key = file.match(/^SUPABASE_ANON_KEY=(.+)$/m)?.[1]?.trim();
  if (!url || !key) throw new Error('supabase/.temp/folio.env is incomplete: run npm run db:start.');
  return { url, key };
}

const newEmail = (who: string) => `qa-${who}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;

async function database(
  path: string,
  { token, method = 'GET', body, prefer }: { token?: string; method?: string; body?: object; prefer?: string } = {},
) {
  const { url, key } = settings();
  const response = await fetch(`${url}${path}`, {
    method,
    headers: {
      apikey: key,
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(prefer ? { Prefer: prefer } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, text: await response.text() };
}

async function emailedLink(email: string, subject: string): Promise<string> {
  let id = '';
  await expect
    .poll(
      async () => {
        const found = await (await fetch(`${MAIL}/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json();
        id = found.messages?.find((m: { Subject: string }) => m.Subject === subject)?.ID ?? '';
        return id !== '';
      },
      { message: `an email "${subject}" to ${email}`, timeout: 15_000 },
    )
    .toBe(true);
  const message = await (await fetch(`${MAIL}/message/${id}`)).json();
  const href = /href="([^"]+)"/.exec(message.HTML)?.[1];
  if (!href) throw new Error('The email has no link.');
  return href.replaceAll('&amp;', '&');
}

type Account = { email: string; password: string; id: string; token: string };

async function createAccount(who: string): Promise<Account> {
  const email = newEmail(who);
  const signedUp = await database('/auth/v1/signup', { method: 'POST', body: { email, password: PASSWORD } });
  expect(signedUp.status, 'sign up through the database API').toBe(200);
  const tokenHash = new URL(await emailedLink(email, 'Confirm your email'), APP).searchParams.get('token_hash');
  const verified = await database('/auth/v1/verify', { method: 'POST', body: { type: 'email', token_hash: tokenHash } });
  expect(verified.status, 'confirm through the database API').toBe(200);
  const session = JSON.parse(verified.text);
  return { email, password: PASSWORD, id: session.user.id, token: session.access_token };
}

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
}

async function signedIn(
  browser: Browser,
  account: Account,
  options: Parameters<Browser['newContext']>[0] = {},
): Promise<{ context: BrowserContext; page: Page; problems: string[] }> {
  const context = await browser.newContext({ baseURL: APP, ...options });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    // The app has no icon yet, so the browser's own request for one fails.
    if (message.location().url.endsWith('/favicon.ico')) return;
    if (message.type() === 'error') problems.push(`${message.text()} ${message.location().url}`);
  });
  await open(page, '/sign-in');
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your library' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  return { context, page, problems };
}

// ---- books, through the database's API as the user ----------------------------------------------

type NewBook = {
  title: string;
  genre?: string;
  planned?: number;
  approved?: number;
  hoursAgo?: number;
  lastStep?: string | null;
  lastChapter?: number | null;
};
type Made = Required<NewBook> & { id: string; updatedAt: string };

/** Inserts books, then their chapters, then dates them: saving a chapter counts as an edit. */
async function addBooks(account: Account, books: NewBook[]): Promise<Made[]> {
  const full = books.map((b, i) => ({
    genre: 'romance',
    planned: 10,
    approved: 0,
    hoursAgo: i + 1,
    lastStep: null,
    lastChapter: null,
    ...b,
  }));
  const added = await database('/rest/v1/books', {
    token: account.token,
    method: 'POST',
    prefer: 'return=representation',
    body: full.map((b) => ({
      title: b.title,
      genre: b.genre,
      planned_chapters: b.planned,
      last_step: b.lastStep,
      last_chapter: b.lastChapter,
    })),
  });
  expect(added.status, `insert books: ${added.text}`).toBe(201);
  const rows: { id: string; title: string }[] = JSON.parse(added.text);
  const made = full.map((b) => ({
    ...b,
    id: rows.find((r) => r.title === b.title)?.id ?? '',
    updatedAt: new Date(Date.now() - b.hoursAgo * HOUR).toISOString(),
  }));
  const chapters = made.flatMap((b) =>
    Array.from({ length: Math.max(b.approved, b.lastChapter ?? 0) }, (_, i) => ({
      book_id: b.id,
      number: i + 1,
      title: `Chapter title ${i + 1}`,
      approved: i < b.approved,
    })),
  );
  if (chapters.length) {
    const saved = await database('/rest/v1/chapters', { token: account.token, method: 'POST', body: chapters });
    expect(saved.status, `insert chapters: ${saved.text}`).toBe(201);
  }
  for (const b of made) {
    const dated = await database(`/rest/v1/books?id=eq.${b.id}`, {
      token: account.token,
      method: 'PATCH',
      body: { updated_at: b.updatedAt },
    });
    expect(dated.status).toBe(204);
  }
  return made;
}

const rowsOf = async (account: Account, path: string): Promise<Record<string, unknown>[]> =>
  JSON.parse((await database(path, { token: account.token })).text);
const bookRows = (account: Account, id: string) => rowsOf(account, `/rest/v1/books?id=eq.${id}&select=*`);
const chapterRows = (account: Account, id: string) =>
  rowsOf(account, `/rest/v1/chapters?book_id=eq.${id}&select=*&order=number`);

// ---- the screen ---------------------------------------------------------------------------------

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const cardLink = (page: Page, title: string) => page.getByRole('link', { name: `Open ${title}`, exact: true });
const card = (page: Page, title: string) => cardLink(page, title).locator('..');
const menu = (page: Page, title: string) => page.getByRole('button', { name: `More options for ${title}`, exact: true });
const allLinks = (page: Page) => page.getByRole('main').getByRole('link', { name: /^Open / });
const search = (page: Page) => page.getByRole('textbox', { name: 'Search by title' });
const dialog = (page: Page) => page.getByRole('alertdialog');
const thickness = (scope: Locator | Page) =>
  scope.getByTestId('book-thickness').evaluate((e) => (e as HTMLElement).offsetWidth);
const noSideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const announced = (page: Page, words: string) =>
  page.locator('[aria-live], [role="status"], [role="alert"]').filter({ hasText: words }).first();

async function askDelete(page: Page, title: string) {
  await menu(page, title).click();
  await page.getByRole('menuitem', { name: 'Delete book' }).click();
  await expect(dialog(page)).toBeVisible();
}
const confirmDelete = (page: Page) => dialog(page).getByRole('button', { name: 'Delete book' }).click();

// ---- US-05.1 ------------------------------------------------------------------------------------

test.describe('US-05.1: the library shows each book', () => {
  let account: Account;
  let books: Made[];

  test.beforeAll(async () => {
    account = await createAccount('lib-show');
    books = await addBooks(account, [
      { title: 'The Salt Road', genre: 'thriller', planned: 12, approved: 5, hoursAgo: 2 },
      { title: 'Quiet Mornings', genre: 'self-help', planned: 8, approved: 0, hoursAgo: 72 },
      { title: 'A Single Page', genre: 'romance', planned: 1, approved: 1, hoursAgo: 24 * 40 },
    ]);
  });

  const expected = [
    { title: 'The Salt Road', genre: 'Thriller', progress: '5 of 12 chapters approved', edited: /2 hours ago|2h ago/ },
    { title: 'Quiet Mornings', genre: 'Self-help', progress: '0 of 8 chapters approved', edited: /3 days ago|3d ago/ },
    { title: 'A Single Page', genre: 'Romance', progress: '1 of 1 chapter approved', edited: /\w/ },
  ];

  test('US-05.1: title, genre, approved of planned, edited time and 3D book, newest edit first', async ({
    browser,
  }, testInfo) => {
    const { context, page, problems } = await signedIn(browser, account);
    expect(await allLinks(page).evaluateAll((l) => l.map((a) => a.getAttribute('aria-label')))).toEqual(
      expected.map((e) => `Open ${e.title}`),
    );
    for (const e of expected) {
      const box = card(page, e.title);
      // Drawn as a level 3 heading and announced as level 2. Playwright's level filter reads the tag only.
      await expect(box.getByRole('heading', { name: e.title })).toHaveAttribute('aria-level', '2');
      await expect(box.getByText(e.genre, { exact: true })).toBeVisible();
      await expect(box.getByText(e.progress).first()).toBeVisible();
      await expect(box.getByRole('progressbar')).toHaveAttribute('aria-valuetext', e.progress);
      await expect(box.getByText(/^Edited /)).toContainText(e.edited);
      const time = await box.locator('time').getAttribute('datetime');
      const stored = books.find((b) => b.title === e.title)?.updatedAt ?? '';
      expect(Math.abs(new Date(time ?? 0).getTime() - new Date(stored).getTime()), 'edited time').toBeLessThan(1500);
      await expect(box.getByTestId('book-thickness')).toBeVisible();
    }
    for (const scheme of ['light', 'dark'] as const) {
      for (const width of [1440, 768, 375, 320]) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width, height: 900 });
        expect(await noSideways(page), `sideways scroll at ${width}`).toBe(0);
        await page.screenshot({ path: testInfo.outputPath(`library-${width}-${scheme}.png`), fullPage: true });
      }
    }
    expect(problems).toEqual([]);
    await context.close();
  });

  test('US-05.1: no server and browser mismatch in another time zone and language', async ({ browser }) => {
    const { context, page, problems } = await signedIn(browser, account, {
      timezoneId: 'Pacific/Kiritimati',
      locale: 'de-DE',
    });
    await open(page, '/');
    await expect(card(page, 'A Single Page').getByText(/^Edited /)).toBeVisible();
    expect(problems).toEqual([]);
    await context.close();
  });

  test('US-05.1: a change to a chapter moves the edited time of its book', async () => {
    const [made] = await addBooks(account, [{ title: 'Old draft', approved: 1, hoursAgo: 500 }]);
    const [chapter] = await chapterRows(account, made!.id);
    await database(`/rest/v1/chapters?id=eq.${chapter!.id}`, {
      token: account.token,
      method: 'PATCH',
      body: { approved: false },
    });
    const [book] = await bookRows(account, made!.id);
    expect(Date.now() - new Date(String(book!.updated_at)).getTime()).toBeLessThan(60_000);
    await database(`/rest/v1/books?id=eq.${made!.id}`, { token: account.token, method: 'DELETE' });
  });
});

// ---- US-05.2 ------------------------------------------------------------------------------------

test.describe('US-05.2: more approved chapters, thicker book', () => {
  test('US-05.2: 2 and 9 of 11, in the library and on the book page, at every width', async ({ browser }, testInfo) => {
    const account = await createAccount('lib-thick');
    const [thin, thick] = await addBooks(account, [
      { title: 'Thin one', planned: 11, approved: 2 },
      { title: 'Thick one', planned: 11, approved: 9 },
    ]);
    const { context, page } = await signedIn(browser, account);
    for (const scheme of ['light', 'dark'] as const) {
      for (const width of [1440, 768, 375]) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width, height: 900 });
        const less = await thickness(card(page, 'Thin one'));
        const more = await thickness(card(page, 'Thick one'));
        expect(more - less, `${width} ${scheme}`).toBeGreaterThanOrEqual(20);
        await page.screenshot({ path: testInfo.outputPath(`thickness-${width}-${scheme}.png`), fullPage: true });
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const large: number[] = [];
    for (const book of [thin!, thick!]) {
      await open(page, `/books/${book.id}`);
      large.push(await thickness(page));
    }
    expect(large[1]! - large[0]!).toBeGreaterThanOrEqual(20);
    await context.close();
  });

  test('US-05.2: at 30 planned chapters every single approved chapter adds thickness, 0 to 30', async ({
    browser,
  }, testInfo) => {
    const account = await createAccount('lib-thirty');
    const title = (n: number) => `Thirty ${String(n).padStart(2, '0')}`;
    await addBooks(
      account,
      Array.from({ length: 31 }, (_, n) => ({ title: title(n), planned: 30, approved: n, hoursAgo: n + 1 })),
    );
    const { context, page } = await signedIn(browser, account);
    const widths: number[] = [];
    for (let n = 0; n <= 30; n++) widths.push(await thickness(card(page, title(n))));
    testInfo.annotations.push({ type: 'thickness at 30 planned, px', description: widths.join(' ') });
    console.log(`US-05.2 thickness for 0..30 of 30: ${widths.join(' ')}`);
    for (let n = 1; n <= 30; n++) expect(widths[n]! - widths[n - 1]!, `${n - 1} to ${n}`).toBeGreaterThanOrEqual(1);
    await search(page).fill('Thirty 1');
    await page.screenshot({ path: testInfo.outputPath('one-chapter-steps.png'), fullPage: true });
    await context.close();
  });
});

// ---- US-05.3 ------------------------------------------------------------------------------------

test.describe('US-05.3: search among 50 books', () => {
  let account: Account;
  const titles = [
    'The Lighthouse Keeper',
    'LIGHTHOUSE at Dawn',
    'A lighthouse in winter',
    'ÉTÉ sans fin',
    'Profit (100%) Guide.*',
    ...Array.from({ length: 45 }, (_, i) => `Filler volume ${String(i + 1).padStart(2, '0')}`),
  ];

  test.beforeAll(async () => {
    account = await createAccount('lib-fifty');
    await addBooks(
      account,
      titles.map((title) => ({ title })),
    );
  });

  const shown = async (page: Page) =>
    (await allLinks(page).evaluateAll((l) => l.map((a) => (a.getAttribute('aria-label') ?? '').replace(/^Open /, '')))).sort();

  test('US-05.3: all 50 show; search matches any part and ignores capitals', async ({ browser }) => {
    const { context, page, problems } = await signedIn(browser, account);
    await expect(allLinks(page)).toHaveCount(50);
    const lighthouses = titles.slice(0, 3).sort();
    for (const query of ['lighthouse', 'LIGHTHOUSE', 'LiGhThOuSe', '  lighthouse  ', 'ghthou']) {
      await search(page).fill(query);
      expect(await shown(page), query).toEqual(lighthouses);
    }
    await expect(announced(page, '3 books found')).toBeAttached();
    for (const [query, want] of [
      ['été', 'ÉTÉ sans fin'],
      ['(100%)', 'Profit (100%) Guide.*'],
      ['.*', 'Profit (100%) Guide.*'],
      ['volume 45', 'Filler volume 45'],
    ] as const) {
      await search(page).fill(query);
      expect(await shown(page), query).toEqual([want]);
    }
    await expect(announced(page, '1 book found')).toBeAttached();
    await search(page).fill('   ');
    await expect(allLinks(page)).toHaveCount(50);
    expect(problems).toEqual([]);
    await context.close();
  });

  test('US-05.3: no match says what was typed and can be cleared, both ways', async ({ browser }, testInfo) => {
    const { context, page } = await signedIn(browser, account);
    await search(page).fill('Zebra Crossing');
    await expect(page.getByRole('heading', { level: 2, name: 'No books match “Zebra Crossing”' })).toBeVisible();
    await expect(page.getByText('Check the spelling, or try part of the title.', { exact: true })).toBeVisible();
    await expect(allLinks(page)).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('no-match.png') });
    await page.getByRole('button', { name: 'Clear search', exact: true }).last().click();
    await expect(search(page)).toHaveValue('');
    await expect(search(page)).toBeFocused();
    await expect(allLinks(page)).toHaveCount(50);

    // The field's own clear button, by keyboard.
    await page.keyboard.type('zzzz');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(search(page)).toHaveValue('');
    await expect(allLinks(page)).toHaveCount(50);

    // A long unbroken query must not push a small screen sideways.
    await page.setViewportSize({ width: 320, height: 800 });
    await search(page).fill('q'.repeat(150));
    await expect(page.getByRole('heading', { level: 2, name: /^No books match/ })).toBeVisible();
    expect(await noSideways(page)).toBe(0);
    await context.close();
  });
});

// ---- US-05.4 ------------------------------------------------------------------------------------

test.describe('US-05.4: delete a book', () => {
  const three: NewBook[] = [
    { title: 'First book', approved: 3, hoursAgo: 1 },
    { title: 'Second book', approved: 2, hoursAgo: 2 },
    { title: 'Third book', approved: 1, hoursAgo: 3 },
  ];

  test('US-05.4: a centred dialog names the book and says it cannot be undone; the menu opens nothing else', async ({
    browser,
  }, testInfo) => {
    const account = await createAccount('lib-dialog');
    await addBooks(account, three);
    const { context, page, problems } = await signedIn(browser, account);
    for (const width of [1440, 768, 375]) {
      await page.setViewportSize({ width, height: 800 });
      await menu(page, 'Second book').click();
      await expect(page.getByRole('menuitem', { name: 'Delete book' })).toBeVisible();
      await expect(page, 'the menu button does not open the book').toHaveURL(`${APP}/`);
      await page.getByRole('menuitem', { name: 'Delete book' }).click();
      await expect(dialog(page)).toBeVisible();
      await expect(page, 'the menu item does not open the book').toHaveURL(`${APP}/`);
      await expect(dialog(page).getByText('Delete “Second book”?')).toBeVisible();
      await expect(
        dialog(page).getByText("This can't be undone. The book and all its chapters will be deleted."),
      ).toBeVisible();
      await expect(dialog(page)).toHaveAccessibleName(/Second book/);
      await expect(dialog(page).getByRole('button', { name: 'Keep book' })).toBeFocused();
      // Centred, once any opening motion has finished.
      await expect
        .poll(
          async () => {
            const box = await dialog(page).boundingBox();
            if (!box) return 999;
            return Math.max(Math.abs(box.x + box.width / 2 - width / 2), Math.abs(box.y + box.height / 2 - 400));
          },
          { message: `dialog centred at ${width}` },
        )
        .toBeLessThanOrEqual(2);
      const box = (await dialog(page).boundingBox())!;
      expect(box.height, 'a dialog, not a full-height sheet').toBeLessThan(700);
      // Without this the picture can be taken while the dialog is still fading in.
      await page.screenshot({ path: testInfo.outputPath(`dialog-${width}.png`), animations: 'disabled' });
      const colours = await dialog(page)
        .getByRole('button', { name: 'Delete book' })
        .evaluate((b) => `${getComputedStyle(b).color} on ${getComputedStyle(b).backgroundColor}`);
      console.log(`US-05.4 delete button colours at ${width}: ${colours}`);
      await dialog(page).getByRole('button', { name: 'Keep book' }).click();
      await expect(dialog(page)).toBeHidden();
    }
    await expect(page).toHaveURL(`${APP}/`);
    expect(problems).toEqual([]);
    await context.close();
  });

  test('US-05.4: Keep book and Escape keep the book and return focus to its menu', async ({ browser }) => {
    const account = await createAccount('lib-keep');
    const [, second] = await addBooks(account, three);
    const { context, page } = await signedIn(browser, account);
    let posts = 0;
    page.on('request', (r) => {
      if (r.method() === 'POST') posts++;
    });

    for (const close of ['Keep book', 'Escape'] as const) {
      await askDelete(page, 'Second book');
      if (close === 'Escape') await page.keyboard.press('Escape');
      else await dialog(page).getByRole('button', { name: close }).click();
      await expect(dialog(page)).toBeHidden();
      await expect(menu(page, 'Second book'), close).toBeFocused();
    }
    expect(posts, 'nothing was sent to the server').toBe(0);
    expect(await bookRows(account, second!.id)).toHaveLength(1);
    expect(await chapterRows(account, second!.id)).toHaveLength(2);
    await open(page, '/');
    await expect(allLinks(page)).toHaveCount(3);
    await context.close();
  });

  test('US-05.4: confirming removes the book and its chapters; focus moves sensibly to the end', async ({ browser }) => {
    const account = await createAccount('lib-remove');
    const [first, second, third] = await addBooks(account, three);
    const { context, page, problems } = await signedIn(browser, account);

    await askDelete(page, 'Second book');
    await confirmDelete(page);
    await expect(cardLink(page, 'Second book')).toHaveCount(0);
    await expect(dialog(page)).toBeHidden();
    await expect(cardLink(page, 'Third book'), 'the card now in that place').toBeFocused();
    await expect(announced(page, '“Second book” was deleted.')).toBeAttached();
    expect(await bookRows(account, second!.id)).toEqual([]);
    expect(await chapterRows(account, second!.id)).toEqual([]);
    expect(await chapterRows(account, first!.id), 'other chapters stay').toHaveLength(3);
    expect(await chapterRows(account, third!.id)).toHaveLength(1);

    await askDelete(page, 'Third book');
    await confirmDelete(page);
    await expect(cardLink(page, 'First book'), 'last card deleted: the one before').toBeFocused();

    await askDelete(page, 'First book');
    await confirmDelete(page);
    await expect(page.getByRole('heading', { level: 2, name: 'You have no books yet' })).toBeVisible();
    await expect(h1(page, 'Your library')).toBeFocused();
    await expect(search(page)).toHaveCount(0);
    expect(await rowsOf(account, '/rest/v1/books?select=id')).toEqual([]);
    expect(await rowsOf(account, '/rest/v1/chapters?select=id')).toEqual([]);
    await open(page, '/');
    await expect(allLinks(page)).toHaveCount(0);
    expect(problems).toEqual([]);
    await context.close();
  });

  test('US-05.4: deleting the only search match moves focus to the search field', async ({ browser }) => {
    const account = await createAccount('lib-searchdel');
    await addBooks(account, three);
    const { context, page } = await signedIn(browser, account);
    await search(page).fill('second');
    await askDelete(page, 'Second book');
    await confirmDelete(page);
    await expect(page.getByRole('heading', { level: 2, name: 'No books match “second”' })).toBeVisible();
    await expect(search(page)).toBeFocused();
    await context.close();
  });

  test('US-05.4: on a touch screen, keep and confirm work and focus still moves', async ({ browser }) => {
    const account = await createAccount('lib-touch');
    const [first] = await addBooks(account, three);
    const { context, page, problems } = await signedIn(browser, account, {
      hasTouch: true,
      isMobile: true,
      viewport: { width: 375, height: 700 },
    });
    await menu(page, 'First book').tap();
    await page.getByRole('menuitem', { name: 'Delete book' }).tap();
    await expect(page).toHaveURL(`${APP}/`);
    await dialog(page).getByRole('button', { name: 'Keep book' }).tap();
    await expect(dialog(page)).toBeHidden();
    await expect(menu(page, 'First book')).toBeFocused();
    await menu(page, 'First book').tap();
    await page.getByRole('menuitem', { name: 'Delete book' }).tap();
    await dialog(page).getByRole('button', { name: 'Delete book' }).tap();
    await expect(cardLink(page, 'First book')).toHaveCount(0);
    await expect(cardLink(page, 'Second book')).toBeFocused();
    expect(await bookRows(account, first!.id)).toEqual([]);
    expect(problems).toEqual([]);
    await context.close();
  });

  test('US-05.4 (keyboard only): opens the menu, keeps, then deletes, with a visible focus', async ({ browser }) => {
    const account = await createAccount('lib-keys');
    const [first, second] = await addBooks(account, three);
    const { context, page } = await signedIn(browser, account);
    await open(page, '/');

    const look = (element: Element) => {
      const styles: string[] = [];
      for (let node: Element | null = element, i = 0; node && i < 3; node = node.parentElement, i++) {
        for (const pseudo of [null, '::before', '::after']) {
          const s = getComputedStyle(node, pseudo);
          styles.push(`${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.boxShadow} ${s.borderColor}`);
        }
      }
      return styles.join('|');
    };
    const tabTo = async (target: Locator, key = 'Tab') => {
      for (let i = 0; i < 20 && !(await target.evaluate((e) => e === document.activeElement)); i++) {
        await page.keyboard.press(key);
      }
      await expect(target).toBeFocused();
    };
    const restingLink = await cardLink(page, 'First book').evaluate(look);
    const restingMenu = await menu(page, 'First book').evaluate(look);

    await tabTo(search(page));
    await page.keyboard.press('Tab');
    await expect(cardLink(page, 'First book')).toBeFocused();
    await expect.poll(() => cardLink(page, 'First book').evaluate(look), { message: 'focus on card' }).not.toBe(restingLink);
    await page.keyboard.press('Tab');
    await expect(menu(page, 'First book')).toBeFocused();
    await expect.poll(() => menu(page, 'First book').evaluate(look), { message: 'focus on menu' }).not.toBe(restingMenu);
    await page.keyboard.press('Tab');
    await expect(cardLink(page, 'Second book'), 'no extra stop inside a card').toBeFocused();
    await page.keyboard.press('Shift+Tab');

    for (const [openKey, leave] of [
      ['Enter', 'Escape'],
      ['Space', 'Keep'],
    ] as const) {
      await page.keyboard.press(openKey);
      await expect(page.getByRole('menuitem', { name: 'Delete book' })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(dialog(page).getByRole('button', { name: 'Keep book' })).toBeFocused();
      await page.keyboard.press(leave === 'Escape' ? 'Escape' : 'Enter');
      await expect(dialog(page)).toBeHidden();
      await expect(menu(page, 'First book'), leave).toBeFocused();
    }
    // Escape also closes the menu without asking anything.
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Delete book' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menuitem', { name: 'Delete book' })).toBeHidden();
    await expect(menu(page, 'First book')).toBeFocused();
    await expect(page).toHaveURL(`${APP}/`);
    expect(await bookRows(account, first!.id)).toHaveLength(1);

    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Delete book' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog(page).getByRole('button', { name: 'Keep book' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog(page).getByRole('button', { name: 'Delete book' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(cardLink(page, 'First book')).toHaveCount(0);
    await expect(cardLink(page, 'Second book')).toBeFocused();
    expect(await bookRows(account, first!.id)).toEqual([]);

    // The focused card opens with Enter.
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${APP}/books/${second!.id}`);
    await expect(h1(page, 'Second book')).toBeVisible();
    await context.close();
  });
});

// ---- US-05.5 ------------------------------------------------------------------------------------

test.describe('US-05.5 (saved place only; the criterion stays not passed until Phase 3)', () => {
  test('US-05.5: the book page shows the saved place, and nothing when none is saved', async ({ browser }, testInfo) => {
    const account = await createAccount('lib-place');
    const cases: [NewBook, string | null][] = [
      [{ title: 'Writing', lastStep: 'writing', lastChapter: 3 }, 'You were on chapter 3: Chapter title 3'],
      [{ title: 'No step', lastChapter: 2 }, 'You were on chapter 2: Chapter title 2'],
      [{ title: 'Interview', lastStep: 'interview' }, 'You were answering questions about your idea.'],
      [{ title: 'Style', lastStep: 'style' }, 'You were choosing a writing style.'],
      [{ title: 'Blueprint', lastStep: 'blueprint' }, 'You were working on your story plan.'],
      [{ title: 'Writing none', lastStep: 'writing' }, 'You were writing your book.'],
      [{ title: 'Nothing saved' }, null],
    ];
    const books = await addBooks(
      account,
      cases.map(([book]) => book),
    );
    const { context, page, problems } = await signedIn(browser, account);
    // A click on the card's surface opens the book.
    await card(page, 'Writing').click({ position: { x: 20, y: 20 } });
    await expect(h1(page, 'Writing')).toBeVisible();
    for (const [i, [book, words]] of cases.entries()) {
      await open(page, `/books/${books[i]!.id}`);
      await expect(h1(page, book.title)).toBeVisible();
      if (words) await expect(page.getByText(words, { exact: true })).toBeVisible();
      else await expect(page.getByText(/You were/)).toHaveCount(0);
    }
    await open(page, `/books/${books[0]!.id}`);
    for (const width of [1440, 375, 320]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await noSideways(page), `sideways at ${width}`).toBe(0);
      await page.screenshot({ path: testInfo.outputPath(`book-${width}.png`), fullPage: true });
    }
    await page.getByRole('link', { name: 'Back to your library' }).click();
    await expect(h1(page, 'Your library')).toBeVisible();
    expect(problems).toEqual([]);
    await context.close();
  });
});

// ---- another user -------------------------------------------------------------------------------

test.describe("US-05: another user's books and chapters", () => {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const SECRET = `QA hidden manuscript ${stamp}`;
  let owner: Account;
  let other: Account;
  let secret: Made;

  test.beforeAll(async () => {
    owner = await createAccount('lib-owner');
    other = await createAccount('lib-other');
    [secret] = (await addBooks(owner, [
      { title: SECRET, genre: 'thriller', planned: 9, approved: 2, lastStep: 'writing', lastChapter: 3 },
    ])) as [Made];
  });

  const snapshot = async () => [await bookRows(owner, secret.id), await chapterRows(owner, secret.id)];

  test('US-05.1: the library of another user, and the book by URL and API, show nothing of it', async ({ browser }) => {
    await addBooks(other, [{ title: `Mine alone ${stamp}` }]);
    const { context, page } = await signedIn(browser, other);
    const bodies: Promise<string>[] = [];
    page.on('response', (r) => bodies.push(r.text().catch(() => '')));
    await open(page, '/');
    await expect(allLinks(page)).toHaveCount(1);
    await search(page).fill('hidden manuscript');
    await expect(page.getByRole('heading', { level: 2, name: /^No books match/ })).toBeVisible();

    const visit = async (id: string) => {
      const response = await page.goto(`/books/${id}`);
      await page.waitForLoadState('networkidle');
      return { status: response?.status(), words: await page.getByRole('main').innerText() };
    };
    const missing = await visit(MISSING);
    expect(missing.status).toBe(404);
    expect(await visit(secret.id)).toEqual(missing);
    expect((await context.request.get(`/api/books/${secret.id}`)).status()).toBe(404);
    const data = await context.request.get(`/books/${secret.id}`, { headers: { RSC: '1' } });
    bodies.push(data.text());
    const all = await Promise.all(bodies);
    expect(all.some((t) => t.includes(SECRET) || t.includes('Chapter title 3'))).toBe(false);
    await context.close();
  });

  test("US-05.4: another user cannot read, add, change or delete chapters or books through the database's API", async () => {
    const token = other.token;
    const before = await snapshot();
    const [chapter] = before[1]!;
    const write = 'return=representation';
    for (const path of [
      `/rest/v1/chapters?book_id=eq.${secret.id}`,
      `/rest/v1/chapters?id=eq.${chapter!.id}`,
      '/rest/v1/chapters?select=*&title=like.Chapter*',
      `/rest/v1/books?select=*,chapters(*)&id=eq.${secret.id}`,
      '/rest/v1/chapters?select=*,books(*)',
    ]) {
      const read = await database(path, { token });
      expect(read.status, path).toBe(200);
      expect(read.text.includes(secret.id), path).toBe(false);
    }
    for (const path of [`/rest/v1/chapters?book_id=eq.${secret.id}`, `/rest/v1/books?id=eq.${secret.id}`]) {
      for (const method of ['PATCH', 'DELETE']) {
        const tried = await database(path, {
          token,
          method,
          prefer: write,
          ...(method === 'PATCH' ? { body: { title: 'changed by another user' } } : {}),
        });
        expect(tried.status, `${method} ${path}`).toBe(200);
        expect(JSON.parse(tried.text), `${method} ${path}`).toEqual([]);
      }
    }
    const added = await database('/rest/v1/chapters', {
      token,
      method: 'POST',
      body: { book_id: secret.id, number: 50, title: 'planted' },
    });
    expect(added.status, 'insert a chapter').toBe(403);
    const upsert = await database('/rest/v1/chapters?on_conflict=book_id,number', {
      token,
      method: 'POST',
      prefer: 'resolution=merge-duplicates',
      body: { book_id: secret.id, number: 1, title: 'taken over' },
    });
    expect(upsert.status, 'upsert a chapter').toBe(403);
    const [mine] = await addBooks(other, [{ title: `Donor ${stamp}`, approved: 1 }]);
    const moved = await database(`/rest/v1/chapters?book_id=eq.${mine!.id}`, {
      token,
      method: 'PATCH',
      body: { book_id: secret.id, number: 60 },
    });
    expect(moved.status, "move a chapter into the owner's book").toBe(403);
    const graph = await database('/graphql/v1', {
      token,
      method: 'POST',
      body: { query: '{ chaptersCollection { edges { node { id title book_id } } } }' },
    });
    expect(graph.text.includes(secret.id)).toBe(false);
    for (const [method, path] of [
      ['GET', '/rest/v1/chapters?select=*'],
      ['DELETE', `/rest/v1/chapters?book_id=eq.${secret.id}`],
    ] as const) {
      expect((await database(path, { method })).status, `visitor ${method}`).toBe(401);
    }
    expect(await snapshot()).toEqual(before);
  });

  test('US-05.4: a session that has signed out reads and deletes nothing through the database API', async () => {
    const leaver = await createAccount('lib-leaver');
    const [book] = await addBooks(leaver, [{ title: 'Left behind', approved: 2 }]);
    const password = await database('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email: leaver.email, password: PASSWORD },
    });
    const ended: string = JSON.parse(password.text).access_token;
    expect((await database('/auth/v1/logout?scope=local', { method: 'POST', token: ended })).status).toBe(204);
    expect(JSON.parse((await database('/rest/v1/chapters?select=id', { token: ended })).text)).toEqual([]);
    await database(`/rest/v1/chapters?book_id=eq.${book!.id}`, { token: ended, method: 'DELETE' });
    await database(`/rest/v1/books?id=eq.${book!.id}`, { token: ended, method: 'DELETE' });
    expect(await chapterRows(leaver, book!.id)).toHaveLength(2);
    expect(await bookRows(leaver, book!.id)).toHaveLength(1);
  });

  test("US-05.4: forging the id of the delete action cannot delete another user's book", async ({ browser }) => {
    const before = await snapshot();
    const [mine] = await addBooks(other, [{ title: `Bait ${stamp}`, approved: 1 }]);
    const { context, page } = await signedIn(browser, other);

    // The app's own request, with only the id in it swapped on the way out.
    let target = '';
    let swaps = 0;
    // Kept apart: once a request is continued with a new body, it reports the new one.
    let sent: Request | undefined;
    let sentBody = '';
    await page.route(`${APP}/**`, async (route) => {
      const request = route.request();
      const body = request.postData();
      if (request.method() !== 'POST' || !body?.includes(mine!.id)) return route.continue();
      sent = request;
      sentBody = body;
      swaps++;
      await route.continue({ postData: body.replaceAll(mine!.id, target) });
    });
    const answers: string[] = [];
    for (target of [secret.id, secret.id.toUpperCase(), MISSING, 'not-an-id', `${secret.id},${mine!.id}`]) {
      await open(page, '/');
      await askDelete(page, mine!.title);
      const answered = page.waitForResponse((r) => r.request().method() === 'POST');
      await confirmDelete(page);
      answers.push(await (await answered).text());
      await expect(page.getByText(NOT_DELETED).first(), target).toBeVisible();
      await expect(dialog(page)).toBeHidden();
      await expect(menu(page, mine!.title), target).toBeFocused();
    }
    expect(swaps, 'every request was rewritten').toBe(5);
    for (const answer of answers) expect(answer.includes(SECRET)).toBe(false);
    expect(await snapshot(), "the owner's book and chapters").toEqual(before);
    expect(await bookRows(other, mine!.id), 'the own book, never asked for').toHaveLength(1);

    // The same request replayed by a visitor, with no cookies.
    const headers = sent!.headers();
    const replay = (cookie: string | null, id: string) => {
      const { cookie: _dropped, ...rest } = headers;
      return fetch(`${APP}/`, {
        method: 'POST',
        redirect: 'manual',
        headers: { ...rest, origin: APP, ...(cookie ? { cookie } : {}) },
        body: sentBody.replaceAll(mine!.id, id),
      });
    };
    expect(sentBody.includes(mine!.id), 'the kept body names the own book').toBe(true);
    await replay(null, secret.id);
    expect(await snapshot(), 'after a visitor replay').toEqual(before);

    // Control: the replay is a working delete when the id is the sender's own.
    const cookie = (await context.cookies()).map((c) => `${c.name}=${c.value}`).join('; ');
    const forged = await replay(cookie, secret.id);
    expect((await forged.text()).includes(NOT_DELETED)).toBe(true);
    expect(await snapshot()).toEqual(before);
    const own = await replay(cookie, mine!.id);
    const answer = await own.text();
    expect(answer.includes('"deleted"'), `control: own book, ${own.status}: ${answer.slice(-600)}`).toBe(true);
    expect(await bookRows(other, mine!.id), 'control: own book is gone').toEqual([]);
    await context.close();
  });
});

// ---- deleting an account ------------------------------------------------------------------------

/** The local database's secret key, asked for now, as scripts/seed.ts does. Never printed or stored. */
function adminDatabase(): { url: string; key: string } {
  const cli = join(process.cwd(), 'node_modules', 'supabase', 'dist', 'supabase.js');
  const shown =
    spawnSync(process.execPath, [cli, 'status', '-o', 'env'], {
      encoding: 'utf8',
      env: { ...process.env, DO_NOT_TRACK: '1', SUPABASE_TELEMETRY_DISABLED: '1' },
    }).stdout ?? '';
  const value = (name: string) => shown.match(new RegExp(`^${name}="([^"]+)"`, 'm'))?.[1];
  const url = value('API_URL');
  const key = value('SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('The local database is not running.');
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Refused: not a local database.');
  return { url, key };
}

test('US-05.4: an account whose book has chapters can be deleted, and its rows go with it', async () => {
  const account = await createAccount('lib-gone');
  const bystander = await createAccount('lib-stays');
  const [book] = await addBooks(account, [{ title: 'Goes with its author', approved: 2, lastChapter: 3 }]);
  const [kept] = await addBooks(bystander, [{ title: 'Stays', approved: 1 }]);
  const { url, key } = adminDatabase();
  const admin = async (path: string, method = 'GET') => {
    const response = await fetch(`${url}${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${key}` } });
    return { status: response.status, text: await response.text() };
  };
  const rows = async () => {
    const found = [];
    for (const path of [
      `/rest/v1/profiles?id=eq.${account.id}&select=id`,
      `/rest/v1/books?user_id=eq.${account.id}&select=id`,
      `/rest/v1/chapters?book_id=eq.${book!.id}&select=id`,
    ]) {
      const read = await admin(path);
      expect(read.status, path).toBe(200);
      found.push((JSON.parse(read.text) as unknown[]).length);
    }
    return found;
  };
  expect(await rows(), 'profile, books and chapters before').toEqual([1, 1, 3]);

  const removed = await admin(`/auth/v1/admin/users/${account.id}`, 'DELETE');
  expect(removed.status, 'delete the account').toBe(200);
  expect((await admin(`/auth/v1/admin/users/${account.id}`)).status, 'the account is gone').toBe(404);
  expect(await rows(), 'profile, books and chapters after').toEqual([0, 0, 0]);
  expect(await chapterRows(bystander, kept!.id), "another author's chapters stay").toHaveLength(1);
});

// ---- keys ---------------------------------------------------------------------------------------

test.describe('US-05: what reaches the browser', () => {
  const leaks = (text: string) => {
    const { url, key } = settings();
    return [
      ...(text.includes(key) ? ['database key'] : []),
      ...(text.includes(new URL(url).host) ? ['database address'] : []),
      ...[/sb_secret_[A-Za-z0-9]/, /service_role/, /sk-ant-/, /not-a-real-key/].filter((p) => p.test(text)).map(String),
    ];
  };

  test('US-05.1: built files, library, book page and delete answer hold no database key', async ({ browser }) => {
    const root = join(process.cwd(), '.next', 'static');
    const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect(leaks(readFileSync(join(file.parentPath, file.name), 'utf8')), file.name).toEqual([]);

    const account = await createAccount('lib-leaks');
    const [book] = await addBooks(account, [{ title: 'Leak check', approved: 1 }]);
    const { context, page } = await signedIn(browser, account);
    const bodies: Promise<string>[] = [];
    const calls: string[] = [];
    page.on('request', (r) => calls.push(r.url()));
    page.on('response', (r) => bodies.push(r.text().catch(() => '')));
    await open(page, `/books/${book!.id}`);
    await open(page, '/');
    await askDelete(page, 'Leak check');
    await confirmDelete(page);
    await expect(page.getByRole('heading', { level: 2, name: 'You have no books yet' })).toBeVisible();
    expect(calls.filter((url) => !url.startsWith(APP))).toEqual([]);
    const texts = await Promise.all(bodies);
    expect(texts.length).toBeGreaterThan(3);
    for (const text of texts) expect(leaks(text)).toEqual([]);
    await context.close();
  });
});
