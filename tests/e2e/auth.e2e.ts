// US-04: sign up and sign in, checked from outside: the built app, the database's own API and the
// local mail page. Needs "npm run db:start". The database key is never printed: failures compare
// booleans, and requests to the database use fetch, whose errors do not list headers.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Browser, type BrowserContext, expect, type Page, type Response, test } from '@playwright/test';

const APP = 'http://localhost:3100';
const MAIL = 'http://127.0.0.1:54324/api/v1';
const NO_MATCH = "That email and password don't match a confirmed account.";
const PASSWORD = 'first-password-1';
const STRANGERS_PASSWORD = 'strangers-password-3';
const NEW_PASSWORD = 'second-password-2';

function settings(): { url: string; key: string } {
  const file = readFileSync(join(process.cwd(), 'supabase', '.temp', 'folio.env'), 'utf8');
  const url = file.match(/^SUPABASE_URL=(.+)$/m)?.[1]?.trim();
  const key = file.match(/^SUPABASE_ANON_KEY=(.+)$/m)?.[1]?.trim();
  if (!url || !key) throw new Error('supabase/.temp/folio.env is incomplete: run npm run db:start.');
  return { url, key };
}

const newEmail = (who: string) => `qa-${who}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;

/** A request to the database's own API, as a signed-in user (token) or as a visitor. */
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

/** The link in the newest email with this subject to this address. Other messages are left alone. */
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

/** An account made through the database's API; confirmed unless asked otherwise. */
async function createAccount(who: string, { confirmed = true } = {}): Promise<Account> {
  const email = newEmail(who);
  const signedUp = await database('/auth/v1/signup', { method: 'POST', body: { email, password: PASSWORD } });
  expect(signedUp.status, 'sign up through the database API').toBe(200);
  if (!confirmed) return { email, password: PASSWORD, id: '', token: '' };
  const tokenHash = new URL(await emailedLink(email, 'Confirm your email'), APP).searchParams.get('token_hash');
  const verified = await database('/auth/v1/verify', {
    method: 'POST',
    body: { type: 'email', token_hash: tokenHash },
  });
  expect(verified.status, 'confirm through the database API').toBe(200);
  const session = JSON.parse(verified.text);
  return { email, password: PASSWORD, id: session.user.id, token: session.access_token };
}

const passwordWorks = async (email: string, password: string) =>
  (await database('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } })).status === 200;

async function open(page: Page, path: string) {
  await page.goto(path);
  // Typing before React has taken over would be lost.
  await page.waitForLoadState('networkidle');
}

async function fillSignIn(page: Page, email: string, password: string) {
  await open(page, '/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function signedInContext(browser: Browser, account: Account): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: APP });
  const page = await context.newPage();
  await fillSignIn(page, account.email, account.password);
  await expect(page.getByRole('heading', { level: 1, name: 'Your library' })).toBeVisible();
  return { context, page };
}

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

/** Presses a form's button and returns the server's answer to it. */
async function submit(page: Page, button: string): Promise<Response> {
  const answered = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().startsWith(APP));
  await page.getByRole('button', { name: button, exact: true }).click();
  return answered;
}

/** The cookies that hold, or help to make, a session. */
const databaseCookies = async (context: BrowserContext) =>
  (await context.cookies()).filter((c) => c.name.startsWith('sb-') || c.name === 'folio-recovery');

/** The sign-in page after an emailed link confirmed the address: the words of docs/design/US-04.md. */
async function expectConfirmed(page: Page) {
  await expect(page).toHaveURL(`${APP}/sign-in?link=confirmed`);
  await expect(page.getByRole('main').getByText('Your email is confirmed', { exact: true })).toBeVisible();
  await expect(
    page
      .getByRole('main')
      .getByText(
        'Sign in to continue. If your password doesn\'t work, choose a new one with "Forgot your password?".',
        { exact: true },
      ),
  ).toBeVisible();
}

/** Which cookies an answer sets and which it takes away, without their values. */
const cookieEffects = async (response: Response) =>
  (await response.headersArray())
    .filter((h) => h.name.toLowerCase() === 'set-cookie')
    .flatMap((h) => h.value.split('\n'))
    .map((cookie) => {
      const [pair = ''] = cookie.split(';');
      const at = pair.indexOf('=');
      const removed = pair.slice(at + 1) === '' || /max-age=0/i.test(cookie);
      // A flow's random id in a cookie's name differs every time.
      const name = pair.slice(0, at).replace(/flow-[0-9a-f]{32}/, 'flow-<id>');
      return `${removed ? 'removes' : 'sets'} ${name}`;
    })
    .sort();

test.describe('US-04.1: sign up', () => {
  test('US-04.1: a new visitor signs up, opens the emailed link and reaches the library', async ({ page, context }) => {
    const email = newEmail('signup');
    await open(page, '/');
    await expect(page).toHaveURL(`${APP}/sign-in`);
    await page.getByRole('link', { name: 'Create an account' }).click();
    await expect(heading(page, 'Create your account')).toBeVisible();
    await page.waitForLoadState('networkidle');

    // A short password is refused on the field, and the typed email stays.
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('short');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('main').getByText('Use at least 8 characters.')).toBeVisible();
    await expect(page.getByLabel('Email')).toHaveValue(email);
    await expect(page.getByLabel('Password')).toBeFocused();
    await expect(page.getByLabel('Password')).toHaveAttribute('aria-invalid', 'true');

    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(heading(page, 'Check your email')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Back to sign in' }).or(page.getByRole('link', { name: 'Back to sign in' }))).toBeFocused();

    // Not signed in, and unable to sign in, until the link is opened.
    expect(await passwordWorks(email, PASSWORD)).toBe(false);
    await page.goto('/');
    await expect(page).toHaveURL(`${APP}/sign-in`);

    const link = await emailedLink(email, 'Confirm your email');
    expect(link.startsWith(`${APP}/auth/confirm?`), 'the link uses APP_URL').toBe(true);
    expect(await databaseCookies(context), 'signing up sets no cookie').toEqual([]);
    await page.goto(link);
    await expectConfirmed(page);
    expect(await databaseCookies(context), 'the link signs no one in').toEqual([]);
    await page.goto('/');
    await expect(page).toHaveURL(`${APP}/sign-in`);

    await fillSignIn(page, email, PASSWORD);
    await expect(page).toHaveURL(`${APP}/`);
    await expect(heading(page, 'Your library')).toBeVisible();
    await expect(page.getByRole('main').getByText(email)).toBeVisible();
    await expect(page).toHaveTitle('Library · Folio');
    await expect(page.getByText('Demo mode', { exact: true })).toBeVisible();

    // The session is kept from scripts in the page.
    const session = (await context.cookies()).filter((c) => c.name.startsWith('sb-'));
    expect(session.length).toBeGreaterThan(0);
    expect(session.every((c) => c.httpOnly)).toBe(true);
    expect(await page.evaluate(() => document.cookie)).toBe('');

    // A signed-in user is sent to the library from the visitor pages.
    for (const path of ['/sign-in', '/sign-up', '/forgot-password', '/reset-password']) {
      await page.goto(path);
      await expect(page, path).toHaveURL(`${APP}/`);
    }

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(`${APP}/sign-in`);
    await page.goto('/');
    await expect(page).toHaveURL(`${APP}/sign-in`);

    // The link works once.
    await page.goto(link);
    await expect(page).toHaveURL(`${APP}/sign-in?link=expired`);
    await expect(page.getByText('That link no longer works')).toBeVisible();
  });

  test('US-04.1: the sign-in page says when an emailed link found no database', async ({ page }) => {
    await page.goto('/sign-in?link=unavailable');
    await expect(
      page.getByRole('main').getByText("The database isn't running. Start it with npm run db:start.", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('main').getByText('Then open the emailed link again.', { exact: true })).toBeVisible();
  });

  // Why the link signs no one in: anyone can sign up with an address that is not theirs.
  test('US-04.1, US-04.3: a stranger who signed up with the address of another person gets no way in', async ({
    browser,
  }) => {
    const email = newEmail('owner-of-address');
    const strangers = await browser.newContext({ baseURL: APP });
    const stranger = await strangers.newPage();
    await open(stranger, '/sign-up');
    await stranger.getByLabel('Email').fill(email);
    await stranger.getByLabel('Password').fill(STRANGERS_PASSWORD);
    await stranger.getByRole('button', { name: 'Create account' }).click();
    await expect(heading(stranger, 'Check your email')).toBeVisible();
    expect(await passwordWorks(email, STRANGERS_PASSWORD), 'before the address is confirmed').toBe(false);

    // The person who reads the address confirms it, and is signed in as no one.
    const owners = await browser.newContext({ baseURL: APP });
    const owner = await owners.newPage();
    await owner.goto(`${await emailedLink(email, 'Confirm your email')}&next=https://example.com`);
    await expectConfirmed(owner);
    expect(await databaseCookies(owners), 'the link signs no one in').toEqual([]);
    await owner.goto('/');
    await expect(owner).toHaveURL(`${APP}/sign-in`);

    // The stranger's password works now, so they open sessions before the owner acts.
    await fillSignIn(stranger, email, STRANGERS_PASSWORD);
    await expect(heading(stranger, 'Your library')).toBeVisible();
    const signedIn = await database('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email, password: STRANGERS_PASSWORD },
    });
    expect(signedIn.status).toBe(200);
    const kept: { access_token: string; refresh_token: string } = JSON.parse(signedIn.text);

    await open(owner, '/sign-in?link=confirmed');
    await owner.getByRole('link', { name: 'Forgot your password?' }).click();
    await expect(heading(owner, 'Reset your password')).toBeVisible();
    await owner.waitForLoadState('networkidle');
    await owner.getByLabel('Email').fill(email);
    await owner.getByRole('button', { name: 'Send reset link' }).click();
    await expect(heading(owner, 'Check your email')).toBeVisible();
    await open(owner, await emailedLink(email, 'Set a new password'));
    await owner.getByLabel('New password').fill(NEW_PASSWORD);
    await owner.getByRole('button', { name: 'Save new password' }).click();
    await expect(heading(owner, 'Your library')).toBeVisible();

    // The password is refused, in the app and by the database.
    expect(await passwordWorks(email, STRANGERS_PASSWORD), 'old password at the database').toBe(false);
    // So is every session: the app, a new token, the account itself.
    expect((await stranger.request.get(`${APP}/api/books/00000000-0000-4000-8000-000000000000`)).status()).toBe(401);
    await stranger.goto('/');
    await expect(stranger).toHaveURL(`${APP}/sign-in`);
    await fillSignIn(stranger, email, STRANGERS_PASSWORD);
    await expect(stranger.getByText(NO_MATCH).first()).toBeVisible();
    const refreshed = await database('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: { refresh_token: kept.refresh_token },
    });
    expect(refreshed.status, 'refresh token').toBe(400);
    expect((await database('/auth/v1/user', { token: kept.access_token })).status, 'access token').toBe(403);
    const retaken = await database('/auth/v1/user', {
      token: kept.access_token,
      method: 'PUT',
      body: { password: 'taken-back-password-4' },
    });
    expect(retaken.status, 'changing the password with the old session').toBe(403);
    expect(await passwordWorks(email, NEW_PASSWORD), 'the password of the owner').toBe(true);
    await Promise.all([strangers.close(), owners.close()]);
  });

  // The database's own API trusts an access token until it expires, unless the data rules look
  // further. This asks what a token kept from before the reset still reaches there.
  test('US-04.3: a session ended by a password reset reads no books through the API of the database', async () => {
    const account = await createAccount('ended');
    await database('/auth/v1/recover', { method: 'POST', body: { email: account.email } });
    const link = new URL(await emailedLink(account.email, 'Set a new password'), APP);
    const recovered = await database('/auth/v1/verify', {
      method: 'POST',
      body: { type: 'recovery', token_hash: link.searchParams.get('token_hash') },
    });
    expect(recovered.status).toBe(200);
    const owner: string = JSON.parse(recovered.text).access_token;
    const changed = await database('/auth/v1/user', { token: owner, method: 'PUT', body: { password: NEW_PASSWORD } });
    expect(changed.status).toBe(200);
    expect((await database('/auth/v1/user', { token: account.token })).status, 'the session has ended').toBe(403);

    // A book written after the reset, which the ended session should know nothing about.
    const added = await database('/rest/v1/books', { token: owner, method: 'POST', body: { title: 'after the reset' } });
    expect(added.status).toBe(201);
    const read = await database('/rest/v1/books?select=title', { token: account.token });
    expect(read.text.includes('after the reset'), 'read with the token of the ended session').toBe(false);
  });

  test('US-04.1: the confirm address takes no forged token and no address to go on to', async ({ page }) => {
    for (const query of [
      '',
      '?token_hash=not-a-token&type=email',
      '?token_hash=not-a-token&type=recovery',
      '?token_hash=not-a-token&type=magiclink&next=https://example.com',
    ]) {
      await page.goto(`/auth/confirm${query}`);
      await expect(page, query).toHaveURL(`${APP}/sign-in?link=expired`);
    }
  });

  test('US-04.1 (keyboard only): signs in and out with the keyboard alone', async ({ page }) => {
    const account = await createAccount('keyboard');
    await open(page, '/sign-in');

    /** How the focused element and the boxes around it are outlined. */
    const look = (element: Element) => {
      const styles: string[] = [];
      for (let node: Element | null = element, i = 0; node && i < 4; node = node.parentElement, i++) {
        const s = getComputedStyle(node);
        styles.push(`${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.boxShadow} ${s.borderColor}`);
      }
      return styles.join('|');
    };
    const email = page.getByLabel('Email');
    const password = page.getByLabel('Password');
    const forgot = page.getByRole('link', { name: 'Forgot your password?' });
    const button = page.getByRole('button', { name: 'Sign in', exact: true });
    const create = page.getByRole('link', { name: 'Create an account' });
    const stops = [
      page.getByRole('link', { name: /skip/i }),
      page.getByRole('link', { name: 'Folio' }),
      email,
      password,
      forgot,
      button,
      create,
    ];
    const atRest = [];
    for (const stop of stops) atRest.push(await stop.evaluate(look));
    for (const [i, stop] of stops.entries()) {
      await page.keyboard.press('Tab');
      await expect(stop).toBeFocused();
      await expect.poll(() => stop.evaluate(look), { message: `visible focus on stop ${i + 1}` }).not.toBe(atRest[i]);
    }

    // Back to the email field, type, and fail once: focus lands on the emptied password.
    for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+Tab');
    await expect(email).toBeFocused();
    await page.keyboard.type(account.email);
    await page.keyboard.press('Tab');
    await page.keyboard.type('a-wrong-password');
    await page.keyboard.press('Enter');
    await expect(page.getByText(NO_MATCH).first()).toBeVisible();
    await expect(password).toBeFocused();
    await expect(email).toHaveValue(account.email);

    await page.keyboard.type(account.password);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(heading(page, 'Your library')).toBeVisible();

    const signOut = page.getByRole('button', { name: 'Sign out' });
    for (let i = 0; i < 6 && !(await signOut.evaluate((b) => b === document.activeElement)); i++) {
      await page.keyboard.press('Tab');
    }
    await expect(signOut).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${APP}/sign-in`);
  });
});

test.describe('US-04.2: wrong details', () => {
  test('US-04.2: unknown email, wrong password and unconfirmed account answer alike and keep the email', async ({
    page,
  }) => {
    const confirmed = await createAccount('known');
    const unconfirmed = await createAccount('unconfirmed', { confirmed: false });
    const cases = [
      { name: 'unknown email', email: newEmail('nobody'), password: PASSWORD },
      { name: 'wrong password', email: confirmed.email, password: 'a-wrong-password' },
      { name: 'unconfirmed, right password', email: unconfirmed.email, password: PASSWORD },
      { name: 'unconfirmed, wrong password', email: unconfirmed.email, password: 'a-wrong-password' },
    ];

    const seen: { name: string; answer: object }[] = [];
    for (const { name, email, password } of cases) {
      await open(page, '/sign-in');
      await page.getByLabel('Email').fill(email);
      await page.getByLabel('Password').fill(password);
      const response = await submit(page, 'Sign in');
      await expect(page.getByText(NO_MATCH).first(), name).toBeVisible();
      await expect(page.getByLabel('Email'), name).toHaveValue(email);
      await expect(page.getByLabel('Password'), name).toHaveValue('');
      await expect(page.getByLabel('Password'), name).toBeFocused();
      await expect(page, name).toHaveURL(`${APP}/sign-in`);
      seen.push({
        name,
        answer: {
          status: response.status(),
          cookies: await cookieEffects(response),
          words: (await page.getByRole('main').innerText()).replaceAll(email, '<email>'),
          emailInvalid: await page.getByLabel('Email').getAttribute('aria-invalid'),
          passwordInvalid: await page.getByLabel('Password').getAttribute('aria-invalid'),
        },
      });

      // A second failure on the same screen still keeps the email.
      await page.getByLabel('Password').fill(password);
      await submit(page, 'Sign in');
      await expect(page.getByLabel('Password'), name).toHaveValue('');
      await expect(page.getByLabel('Email'), name).toHaveValue(email);
    }
    for (const { name, answer } of seen.slice(1)) expect(answer, name).toEqual(seen[0]?.answer);

    // Something that is not an address is refused on the field, and also stays.
    await open(page, '/sign-in');
    await page.getByLabel('Email').fill('not-an-address');
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('main').getByText('Enter an email address, like name@example.com.')).toBeVisible();
    await expect(page.getByLabel('Email')).toHaveValue('not-an-address');
  });

  test('US-04.2: sign up does not reveal whether an account exists, and leaves that account alone', async ({ page }) => {
    const confirmed = await createAccount('taken');
    const unconfirmed = await createAccount('pending', { confirmed: false });
    const seen: object[] = [];
    for (const email of [newEmail('fresh'), confirmed.email, unconfirmed.email]) {
      await open(page, '/sign-up');
      await page.getByLabel('Email').fill(email);
      await page.getByLabel('Password').fill(NEW_PASSWORD);
      const response = await submit(page, 'Create account');
      await expect(heading(page, 'Check your email')).toBeVisible();
      seen.push({
        status: response.status(),
        cookies: await cookieEffects(response),
        words: (await page.getByRole('main').innerText()).replaceAll(email, '<email>'),
      });
    }
    expect(seen[0], 'sign up sets no cookie').toMatchObject({ cookies: [] });
    expect(seen[1], 'confirmed account').toEqual(seen[0]);
    expect(seen[2], 'unconfirmed account').toEqual(seen[0]);
    expect(await passwordWorks(confirmed.email, PASSWORD), 'old password still works').toBe(true);
    expect(await passwordWorks(confirmed.email, NEW_PASSWORD), 'new password was not taken').toBe(false);
  });

  // Asked twice within the database's waiting time, only a real account is refused by the database.
  // The answer to the browser must not show that.
  for (const form of [
    { path: '/forgot-password', button: 'Send reset link', what: 'password reset' },
    { path: '/sign-up', button: 'Create account', what: 'sign up' },
  ]) {
    test(`US-04.2: ${form.what} asked twice in a row still does not reveal whether an account exists`, async ({
      browser,
    }) => {
      const account = await createAccount('twice');
      const answers = async (email: string) => {
        const context = await browser.newContext({ baseURL: APP });
        const pages = [await context.newPage(), await context.newPage()];
        for (const page of pages) {
          await open(page, form.path);
          await page.getByLabel('Email').fill(email);
          if (form.path === '/sign-up') await page.getByLabel('Password').fill(PASSWORD);
        }
        const seen = [];
        for (const page of pages) {
          const response = await submit(page, form.button);
          await expect(heading(page, 'Check your email')).toBeVisible();
          seen.push({
            status: response.status(),
            cookies: await cookieEffects(response),
            words: (await page.getByRole('main').innerText()).replaceAll(email, '<email>'),
          });
        }
        await context.close();
        return seen;
      };
      // For sign up, an address that has no account yet gets one from the first request.
      const unknown = await answers(newEmail('never'));
      const known = await answers(account.email);
      expect(known, 'answers for an existing account and for another address').toEqual(unknown);
      expect(
        known.map((a) => a.cookies),
        'no cookie',
      ).toEqual([[], []]);
    });
  }
});

test.describe("US-04.3: another user's book", () => {
  const TITLE = `QA secret ledger ${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const MISSING = '00000000-0000-4000-8000-000000000000';
  let owner: Account;
  let other: Account;
  let bookId: string;

  test.beforeAll(async () => {
    owner = await createAccount('owner');
    other = await createAccount('other');
    const added = await database('/rest/v1/books', {
      token: owner.token,
      method: 'POST',
      body: { title: TITLE },
      prefer: 'return=representation',
    });
    expect(added.status).toBe(201);
    bookId = JSON.parse(added.text)[0].id;
  });

  const ownersBook = async () =>
    JSON.parse((await database(`/rest/v1/books?id=eq.${bookId}&select=title,user_id,updated_at`, { token: owner.token })).text);

  test('US-04.3: the owner reaches the book by URL and by API', async ({ browser }) => {
    const { context, page } = await signedInContext(browser, owner);
    await page.goto(`/books/${bookId}`);
    await expect(heading(page, TITLE)).toBeVisible();
    await expect(page).toHaveTitle(`${TITLE} · Folio`);
    const api = await context.request.get(`/api/books/${bookId}`);
    expect(api.status()).toBe(200);
    expect(await api.json()).toEqual({ id: bookId, title: TITLE });
    expect(api.headers()['cache-control']).toBe('private, no-store');
    // The same probe used on the other user below does see a title when there is one to see.
    const data = await context.request.get(`/books/${bookId}`, { headers: { RSC: '1' } });
    expect((await data.text()).includes(TITLE)).toBe(true);
    await context.close();
  });

  test('US-04.3: another signed-in user gets what a missing book gets, by URL and by API', async ({ browser }) => {
    const { context, page } = await signedInContext(browser, other);
    const bodies: Promise<string>[] = [];
    page.on('response', (r) => bodies.push(r.text().catch(() => '')));

    const visit = async (id: string) => {
      const response = await page.goto(`/books/${id}`);
      await page.waitForLoadState('networkidle');
      await expect(heading(page, "We couldn't find that page")).toBeVisible();
      return {
        status: response?.status(),
        title: await page.title(),
        words: await page.getByRole('main').innerText(),
      };
    };
    const missing = await visit(MISSING);
    expect(missing.status).toBe(404);
    for (const id of [bookId, bookId.toUpperCase(), 'not-an-id']) expect(await visit(id), id).toEqual(missing);

    for (const id of [bookId, bookId.toUpperCase(), MISSING, 'not-an-id', `${bookId}%27%20or%201=1`]) {
      const api = await context.request.get(`/api/books/${id}`);
      expect(api.status(), id).toBe(404);
      expect(await api.json(), id).toEqual({ error: 'not_found' });
    }
    // The data requests the app itself makes while moving between pages.
    for (const headers of [{ RSC: '1' }, { RSC: '1', 'Next-Router-Prefetch': '1' }] as Record<string, string>[]) {
      const data = await context.request.get(`/books/${bookId}`, { headers });
      expect((await data.text()).includes(TITLE), 'title in page data').toBe(false);
    }
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const api = await context.request.fetch(`/api/books/${bookId}`, { method, data: { title: 'taken' } });
      expect(api.status(), method).toBe(405);
      expect((await api.text()).includes(TITLE), method).toBe(false);
    }
    const texts = await Promise.all(bodies);
    expect(texts.length).toBeGreaterThan(0);
    expect(texts.some((t) => t.includes(TITLE)), 'title in any response').toBe(false);
    expect((await ownersBook())[0]?.title).toBe(TITLE);
    await context.close();
  });

  test("US-04.3: another user cannot read, change, delete or take the book through the database's API", async () => {
    const token = other.token;
    const before = await ownersBook();
    const write = 'return=representation';

    for (const path of [
      `/rest/v1/books?id=eq.${bookId}`,
      '/rest/v1/books?select=*',
      `/rest/v1/books?user_id=eq.${owner.id}`,
      `/rest/v1/books?title=like.QA*`,
    ]) {
      const read = await database(path, { token });
      expect(read.status, path).toBe(200);
      expect(JSON.parse(read.text), path).toEqual([]);
    }
    const counted = await database(`/rest/v1/books?user_id=eq.${owner.id}&select=count`, { token });
    if (counted.status === 200) expect(JSON.parse(counted.text)).toEqual([{ count: 0 }]);

    for (const method of ['PATCH', 'DELETE']) {
      const tried = await database(`/rest/v1/books?id=eq.${bookId}`, {
        token,
        method,
        prefer: write,
        ...(method === 'PATCH' ? { body: { title: 'changed by another user' } } : {}),
      });
      expect(tried.status, method).toBe(200);
      expect(JSON.parse(tried.text), method).toEqual([]);
    }
    const upsert = await database('/rest/v1/books', {
      token,
      method: 'POST',
      body: { id: bookId, user_id: other.id, title: 'taken over' },
      prefer: 'resolution=merge-duplicates,return=representation',
    });
    expect(upsert.status, 'upsert over the book').toBe(403);
    const planted = await database('/rest/v1/books', {
      token,
      method: 'POST',
      body: { user_id: owner.id, title: 'planted' },
      prefer: write,
    });
    expect(planted.status, "insert into the owner's library").toBe(403);
    const own = await database('/rest/v1/books', { token, method: 'POST', body: { title: 'mine' }, prefer: write });
    const ownId = JSON.parse(own.text)[0].id;
    const moved = await database(`/rest/v1/books?id=eq.${ownId}`, {
      token,
      method: 'PATCH',
      body: { user_id: owner.id },
      prefer: write,
    });
    expect(moved.status, "give a book to the owner's library").toBe(403);

    const profiles = JSON.parse((await database('/rest/v1/profiles?select=id', { token })).text);
    expect(profiles).toEqual([{ id: other.id }]);
    const graph = await database('/graphql/v1', {
      token,
      method: 'POST',
      body: { query: '{ booksCollection { edges { node { id title } } } }' },
    });
    for (const answer of [upsert, planted, moved, graph]) expect(answer.text.includes(TITLE)).toBe(false);

    expect(await ownersBook()).toEqual(before);
    const all = JSON.parse((await database(`/rest/v1/books?select=title`, { token: owner.token })).text);
    expect(all, "nothing was added to the owner's books").toEqual([{ title: TITLE }]);
  });

  test('US-04.3: a visitor gets nothing, by URL, API or database API', async ({ page, request }) => {
    const bodies: Promise<string>[] = [];
    page.on('response', (r) => bodies.push(r.text().catch(() => '')));
    for (const id of [bookId, MISSING]) {
      const response = await page.goto(`/books/${id}`);
      await page.waitForLoadState('networkidle');
      expect(response?.status(), id).toBe(404);
      await expect(heading(page, "We couldn't find that page")).toBeVisible();
      await expect(page).toHaveTitle('Page not found · Folio');
    }

    const api = await request.get(`/api/books/${bookId}`);
    expect(api.status()).toBe(401);
    expect(await api.json()).toEqual({ error: 'signed_out' });
    const data = await request.get(`/books/${bookId}`, { headers: { RSC: '1' } });
    bodies.push(data.text());
    expect((await Promise.all(bodies)).some((t) => t.includes(TITLE)), 'title in any response').toBe(false);

    for (const [method, path, body] of [
      ['GET', `/rest/v1/books?id=eq.${bookId}`],
      ['GET', '/rest/v1/books?select=*'],
      ['GET', '/rest/v1/profiles?select=*'],
      ['PATCH', `/rest/v1/books?id=eq.${bookId}`, { title: 'changed by a visitor' }],
      ['DELETE', `/rest/v1/books?id=eq.${bookId}`],
      ['POST', '/rest/v1/books', { title: 'planted', user_id: owner.id }],
    ] as const) {
      const tried = await database(path, { method, ...(body ? { body } : {}), prefer: 'return=representation' });
      expect(tried.status, `${method} ${path}`).toBe(401);
      expect(tried.text.includes(TITLE), `${method} ${path}`).toBe(false);
    }
    const graph = await database('/graphql/v1', {
      method: 'POST',
      body: { query: '{ booksCollection { edges { node { id title } } } }' },
    });
    expect(graph.text.includes(TITLE)).toBe(false);
    expect((await ownersBook())[0]?.title).toBe(TITLE);
  });

  test("US-04.3: a session edited to claim the owner's id is refused", async ({ browser }) => {
    const [header = '', payload = '', signature = ''] = other.token.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    const forged = `${header}.${Buffer.from(JSON.stringify({ ...claims, sub: owner.id })).toString('base64url')}.${signature}`;
    const read = await database(`/rest/v1/books?id=eq.${bookId}`, { token: forged });
    expect(read.status).toBe(401);
    expect(read.text.includes(TITLE)).toBe(false);

    // The same forged token inside the app's own cookie.
    const { context } = await signedInContext(browser, other);
    const cookies = (await context.cookies()).filter((c) => /^sb-.*-auth-token(\.\d+)?$/.test(c.name));
    cookies.sort((a, b) => a.name.localeCompare(b.name));
    const stored = cookies.map((c) => c.value).join('');
    const session = JSON.parse(Buffer.from(stored.replace(/^base64-/, ''), 'base64url').toString());
    session.access_token = forged;
    session.user.id = owner.id;
    const name = (cookies[0]?.name ?? '').replace(/\.\d+$/, '');
    await context.clearCookies();
    await context.addCookies([
      { name, value: `base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`, url: APP },
    ]);
    const api = await context.request.get(`/api/books/${bookId}`);
    expect(api.status()).toBe(401);
    expect((await api.text()).includes(TITLE)).toBe(false);
    await context.close();
  });

  test('US-04.3: after signing out, the old cookies no longer open the book', async ({ browser }) => {
    const { context, page } = await signedInContext(browser, owner);
    const old = await context.cookies();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(`${APP}/sign-in`);
    expect((await context.request.get(`/api/books/${bookId}`)).status()).toBe(401);
    await context.addCookies(old);
    const replayed = await context.request.get(`/api/books/${bookId}`);
    expect(replayed.status()).toBe(401);
    await context.close();
  });
});

test.describe('US-04.4: forgotten password', () => {
  test('US-04.4: the emailed link sets a new password; the old one is refused and the new one works', async ({
    browser,
  }) => {
    const account = await createAccount('forgot');
    const elsewhere = await signedInContext(browser, account);

    const asked = await browser.newContext({ baseURL: APP });
    const page = await asked.newPage();
    await open(page, '/sign-in');
    await page.getByRole('link', { name: 'Forgot your password?' }).click();
    await expect(heading(page, 'Reset your password')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Email').fill(account.email);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(heading(page, 'Check your email')).toBeVisible();

    // Without the link there is no way to the new password form.
    await page.goto('/reset-password');
    await expect(page).toHaveURL(`${APP}/forgot-password`);

    // Opened in another browser than the one that asked, as from a phone.
    const link = await emailedLink(account.email, 'Set a new password');
    expect(link.startsWith(`${APP}/auth/confirm?`), 'the link uses APP_URL').toBe(true);
    const opened = await browser.newContext({ baseURL: APP });
    const reset = await opened.newPage();
    await open(reset, link);
    await expect(reset).toHaveURL(`${APP}/reset-password`);
    await expect(heading(reset, 'Choose a new password')).toBeVisible();
    await expect(reset.getByText('Demo mode', { exact: true })).toBeVisible();

    const field = reset.getByLabel('New password');
    const save = reset.getByRole('button', { name: 'Save new password' });
    await field.fill('short');
    await save.click();
    await expect(reset.getByRole('main').getByText('Use at least 8 characters.')).toBeVisible();
    await field.fill(account.password);
    await save.click();
    await expect(reset.getByRole('main').getByText('That is your current password. Choose a different one.')).toBeVisible();
    await field.fill(NEW_PASSWORD);
    await save.click();
    await expect(reset).toHaveURL(`${APP}/`);
    await expect(heading(reset, 'Your library')).toBeVisible();

    // The form is closed again, and a session opened with the old password has ended.
    await reset.goto('/reset-password');
    await expect(reset).toHaveURL(`${APP}/`);
    await elsewhere.page.goto('/');
    await expect(elsewhere.page).toHaveURL(`${APP}/sign-in`);

    await reset.getByRole('button', { name: 'Sign out' }).click();
    await expect(reset).toHaveURL(`${APP}/sign-in`);
    await fillSignIn(reset, account.email, account.password);
    await expect(reset.getByText(NO_MATCH).first()).toBeVisible();
    await fillSignIn(reset, account.email, NEW_PASSWORD);
    await expect(heading(reset, 'Your library')).toBeVisible();

    // The link works once.
    const again = await browser.newContext({ baseURL: APP });
    const late = await again.newPage();
    await late.goto(link);
    await expect(late).toHaveURL(`${APP}/sign-in?link=expired`);
    await Promise.all([elsewhere.context, asked, opened, again].map((c) => c.close()));
  });

  test('US-04.4: an ordinary sign-in cannot open the new password form, even with a made-up mark', async ({
    browser,
  }) => {
    const account = await createAccount('nomark');
    const { context, page } = await signedInContext(browser, account);
    await page.goto('/reset-password');
    await expect(page).toHaveURL(`${APP}/`);

    const stored = (await context.cookies())
      .filter((c) => /^sb-.*-auth-token(\.\d+)?$/.test(c.name))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((c) => c.value)
      .join('');
    const session = JSON.parse(Buffer.from(stored.replace(/^base64-/, ''), 'base64url').toString());
    const claims = JSON.parse(Buffer.from(session.access_token.split('.')[1], 'base64url').toString());
    await context.addCookies([{ name: 'folio-recovery', value: claims.session_id, url: APP }]);
    await page.goto('/reset-password');
    await expect(page).toHaveURL(`${APP}/`);
    await context.close();
  });
});

test.describe('US-04: what reaches the browser', () => {
  /** Names of things that must never be in anything the browser receives. */
  const leaks = (text: string) => {
    const { url, key } = settings();
    return [
      ...(text.includes(key) ? ['database key'] : []),
      ...(text.includes(new URL(url).host) ? ['database address'] : []),
      ...[/sb_secret_[A-Za-z0-9]/, /service_role/, /sk-ant-/, /not-a-real-key/, /SUPABASE_(ANON|SERVICE)/]
        .filter((pattern) => pattern.test(text))
        .map(String),
    ];
  };

  test('US-04.3: the built browser files hold no database key or secret', () => {
    const root = join(process.cwd(), '.next', 'static');
    const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(leaks(readFileSync(join(file.parentPath, file.name), 'utf8')), file.name).toEqual([]);
      expect(file.name.endsWith('.map'), `source map ${file.name}`).toBe(false);
    }
  });

  test('US-04.3: no page or answer holds a database key, and the browser never calls the database', async ({
    page,
  }) => {
    const account = await createAccount('leaks');
    const bodies: { url: string; text: Promise<string> }[] = [];
    const calls: string[] = [];
    page.on('request', (r) => calls.push(r.url()));
    page.on('response', (r) => bodies.push({ url: r.url(), text: r.text().catch(() => '') }));

    const visitorPages = ['/sign-up', '/forgot-password', '/sign-in?link=expired', '/sign-in?link=confirmed', '/nowhere'];
    for (const path of visitorPages) await open(page, path);
    await fillSignIn(page, account.email, account.password);
    await expect(heading(page, 'Your library')).toBeVisible();
    await open(page, '/');
    await open(page, `/books/${account.id}`);

    expect(calls.filter((url) => !url.startsWith(APP))).toEqual([]);
    expect(bodies.length).toBeGreaterThan(5);
    for (const { url, text } of bodies) {
      const body = await text;
      expect(leaks(body), url).toEqual([]);
      expect(body.includes(account.password), `password in ${url}`).toBe(false);
    }
  });
});
