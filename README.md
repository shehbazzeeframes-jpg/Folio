# Folio

An AI book writing studio. It runs on your own computer and, in demo mode (the default), costs nothing.

Commands are written for Windows; on other systems, use `npm` and `npx` in place of `npm.cmd` and `npx.cmd`.

## What you need

- Node.js 22 or newer
- For the database: Docker Desktop. On Windows, first run `wsl --install --no-distribution` as administrator and restart.

## Install

```powershell
npm.cmd install
```

## Start the database

Open Docker Desktop. Once, in **Settings > Resources > Network**, set port binding to localhost only and apply. Without this, Docker opens the database to your whole network, and the start command refuses to run it. Then:

```powershell
npm.cmd run db:start
```

The first start downloads several gigabytes. `npm.cmd run db:stop` stops it: do that when you have finished. It answers only this computer, as long as the Docker setting stays. It also notes the database's address and public key for the app, so there is nothing to copy.

## Run the app

```powershell
npm.cmd run dev
```

Then open http://localhost:3000. No settings file or API key is needed. Signing in needs the database, so start it first.

## Create an account

No email leaves your computer. After you sign up or ask for a new password, open the message in the local mail page, http://127.0.0.1:54324, and follow its link. Confirming your email does not sign you in: sign in afterwards.

## Sample books

You cannot start a book in the app yet. This creates two test accounts holding the three sample books, and prints how to sign in. It works only on the database on this computer.

```powershell
npm.cmd run seed
```

## Check it

```powershell
npm.cmd run typecheck
```

```powershell
npm.cmd test
```

The browser tests build the app and run it, and need the database running. On Windows they use Microsoft Edge, which is already installed. On other systems, run `npx playwright install chromium` once first.

```powershell
npm.cmd run test:e2e
```

## Demo mode and real AI

Demo mode uses saved sample books and never calls the paid API. To try a sample book from the command line:

```powershell
npm.cmd run demo -- --book thriller
```

Real AI is billed. To use it, copy `.env.example` to `.env.local`, set `AI_MODE=claude` and add your own `ANTHROPIC_API_KEY`. Never commit that file.
