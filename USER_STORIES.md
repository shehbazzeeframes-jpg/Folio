# User Stories and Acceptance Criteria

This file defines what "done" means. `MASTER_PROMPT.md` defines how to build it. If the two disagree, stop and ask me.

**Users**
- **New author:** has an idea, no writing skill. Main user.
- **Hands-on writer:** wants to write some or all of the book personally.
- **Expert:** writes non-fiction from own knowledge.
- **Owner:** runs the product and watches quality and cost.

**Priority:** Must = first release. Should = first release if the Must stories are complete. Later = after launch.

**Rules for criteria**
- Every criterion has an ID, such as `US-07.2`. Every test names the criterion it proves.
- A criterion passes only with evidence: a passing test, a screenshot or a saved output.
- Do not change, weaken or delete a criterion to make it pass. Ask me first.
- Numbers marked (target) are starting goals. Measure them, report the result and suggest a change if they are unrealistic.

---

## Epic A: AI writing engine (Phase 0)

### US-01: Connected chapters | Must
As a new author, I want each chapter to remember what came before, so that my book reads as one story.

- **US-01.1** Given an approved blueprint, when 5 chapters are generated in order, then each follows its chapter plan and no approved fact in the Book Bible is contradicted.
- **US-01.2** Given a character fact set in chapter 1, when that fact is relevant in chapter 5, then chapter 5 uses it correctly.
- **US-01.3** Given a finished chapter, when it is approved, then the Bible gains its summary, new facts and open plot threads.
- **US-01.4** Given a new fact that conflicts with the Bible, when the Editor checks the chapter, then the conflict is reported with both versions and neither is silently chosen.

### US-02: Any genre with any style | Must
As a new author, I want to combine any genre with any writing style, so that the book fits my idea and taste.

- **US-02.1** Given the 4 genres and 5 styles of the first release, when any of the 20 combinations is selected, then a sample is generated without error.
- **US-02.2** Given one scene written in all 5 styles, when a reviewer who cannot see the labels matches samples to styles, then at least 4 of 5 are correct (target).
- **US-02.3** Given a book's genre and style, when a draft request is built, then only the files that step needs are loaded, and the log lists them.
- **US-02.4** Given a new genre file added to `/genres`, when the server restarts, then it is available without changing application code.

### US-03: Known cost | Must
As the owner, I want to see what each book costs, so that I can set a fair price.

- **US-03.1** Given any AI call, when it ends or fails, then role, model, input, output and cached tokens, and estimated cost are recorded.
- **US-03.2** Given a finished 5-chapter test, when the report runs, then it shows total cost, cost per 10,000 words and cost by role.
- **US-03.3** Given a chapter with serious Editor findings, when automatic fixing runs, then it runs at most once.

---

## Epic B: Account and library (Phase 1)

### US-04: Sign up and sign in | Must
As a new author, I want a simple account, so that my books are saved and private.

- **US-04.1** Given a new visitor, when they sign up with a valid email and password, then they reach the Library after any required email confirmation.
- **US-04.2** Given wrong details, when they sign in, then the message does not reveal whether the email exists, and the typed email stays in the field.
- **US-04.3** Given a signed-in user, when they request another user's book by URL or API, then access is refused and no book data is returned.
- **US-04.4** Given a forgotten password, when they request a reset, then they can set a new one from the emailed link.

### US-05: See and manage my books | Must
As an author, I want to see all my books and progress, so that I can continue quickly.

- **US-05.1** Given existing books, when the Library opens, then each shows title, genre, approved chapters out of total, last edited time and the 3D book.
- **US-05.2** Given a book with more approved chapters than another of the same planned length, when both are shown, then its 3D book is visibly thicker.
- **US-05.3** Given 50 books, when the user searches by title, then matching books appear and a no-match result explains itself.
- **US-05.4** Given a book, when the user chooses Delete, then a centred dialog names the book, says it cannot be undone and requires confirmation.
- **US-05.5** Given a book in progress, when it is opened, then it returns to the last step or chapter used.

---

## Epic C: From idea to blueprint (Phase 2)

### US-06: Share my idea | Must
As a new author, I want to answer a few easy questions, so that I can start without knowing how to write.

- **US-06.1** Given a one-sentence idea, when it is submitted, then the AI asks 5 to 6 questions, one at a time.
- **US-06.2** Given any question, when it appears, then it offers suggested answers, a free-text answer and "You decide".
- **US-06.3** Given an earlier answer, when the user changes it, then later answers that still apply are kept.
- **US-06.4** Given a browser with voice input, when the user speaks, then editable text appears before sending. Without support, the voice button is hidden.
- **US-06.5** Given the final answer, when the interview ends, then a plain-language summary is shown for editing or approval.

### US-07: Choose a style by reading it | Must
As a new author, I want to compare real samples from my own book, so that I can choose without knowing style names.

- **US-07.1** Given an approved brief, when the style step opens, then 3 samples of the same moment from this book are shown in 3 clearly different styles.
- **US-07.2** Given the samples, when none fits, then the user can request 3 new ones or search all styles.
- **US-07.3** Given two liked samples, when the user mixes them, then a new sample is shown before it is saved.
- **US-07.4** Given a selected style, when chapters are generated, then the saved style profile is used.

### US-08: Write in my voice | Should
As a hands-on writer, I want the AI to learn from my writing, so that the book sounds like me.

- **US-08.1** Given at least 300 words of pasted writing, when "My voice" is created, then its traits are described in plain language and can be edited.
- **US-08.2** Given fewer than 300 words, when the user continues, then the app says how many more words are needed.
- **US-08.3** Given instructions hidden in the pasted text, when it is analysed, then they are treated as writing and not followed.
- **US-08.4** Given a request to copy a named living author, when it is submitted, then the app offers general style traits instead.

### US-09: Shape the plan | Must
As an author, I want to edit the book plan before writing, so that the book goes where I want.

- **US-09.1** Given an approved brief and style, when the blueprint is ready, then it shows title options, the book promise, characters or key topics, and a chapter plan.
- **US-09.2** Given the chapter list, when the user adds, removes, renames or reorders a chapter by mouse or keyboard, then numbering updates and the change is saved.
- **US-09.3** Given one part, when the user regenerates it, then no other part changes.
- **US-09.4** Given a manually edited part, when regeneration would replace it, then the user must confirm first.
- **US-09.5** Given a non-fiction book, when the blueprint appears, then it uses topics and reader outcomes, not characters and plot.

---

## Epic D: Writing studio (Phase 3)

### US-10: AI writes a chapter | Must
As a new author, I want the AI to draft each chapter, so that I can make progress without writing from scratch.

- **US-10.1** Given an approved blueprint, when the user selects "Write chapter", then the first text appears within 10 seconds (target) and continues to stream.
- **US-10.2** Given a running draft, when the user selects Stop, then writing stops and existing text is kept.
- **US-10.3** Given a running draft, when the tab is closed and reopened, then the draft has continued or finished without lost or repeated text.
- **US-10.4** Given a double click on "Write chapter", when both requests arrive, then only one job runs.
- **US-10.5** Given a finished draft, when it is shown, then the user can approve it, request changes or edit it.

### US-11: Switch who writes | Must
As a hands-on writer, I want to choose who writes each chapter, so that I stay in control.

- **US-11.1** Given a chapter, when the mode changes between AI writes, Write together and I write, then existing text is unchanged.
- **US-11.2** Given "I write", when the user is typing, then the AI adds nothing unless asked.
- **US-11.3** Given "Write together", when the user asks to continue, then the AI adds one passage after the cursor as a suggestion.

### US-12: Improve selected text | Must
As an author, I want to improve only the text I select, so that the rest of my chapter stays safe.

- **US-12.1** Given selected text, when the user chooses Rewrite, Expand, Shorten, Change tone or a custom request, then a suggestion shows what will change.
- **US-12.2** Given a suggestion, when it is rejected, then the original text and formatting are exactly restored.
- **US-12.3** Given a suggestion, when it is accepted, then only the selected text changes and one Undo reverses it.
- **US-12.4** Given text edited while its suggestion is loading, when the suggestion arrives, then newer text is not overwritten and the user can try again.

### US-13: Approve and continue | Must
As an author, I want to approve each chapter, so that the next one builds on text I like.

- **US-13.1** Given a chapter draft, when it is approved, then the Bible updates, the 3D book grows and the next chapter becomes available.
- **US-13.2** Given an approved chapter, when it is edited by hand, then the Bible updates from the new text, and later chapters that may be affected are listed.
- **US-13.3** Given a failed Bible update, when approval ends, then the text stays approved, the update is retried and the next AI draft waits for it.

### US-14: Never lose my work | Must
As an author, I want automatic saving and old versions, so that I can experiment safely.

- **US-14.1** Given an edit, when typing stops for 2 seconds, then it saves and the status changes to Saved.
- **US-14.2** Given a lost connection, when the user keeps typing, then text is kept on the device and syncs when the connection returns.
- **US-14.3** Given an AI change or approval, when it happens, then a named version is created.
- **US-14.4** Given an older version, when it is restored, then the current text is first saved as its own version.
- **US-14.5** Given the same chapter open in two tabs with different edits, when both save, then the user is asked which to keep and neither version is deleted.

### US-15: View and correct the Book Bible | Must
As an author, I want to see what the AI remembers, so that I can fix mistakes.

- **US-15.1** Given approved chapters, when the Bible opens, then characters or topics, places, timeline, facts and chapter summaries are organised and searchable.
- **US-15.2** Given an entry, when the user edits it, then the next draft uses the new version.
- **US-15.3** Given conflicting facts, when the Bible opens, then both are shown with their chapters and the user can choose one.

---

## Epic E: Finish and export (Phase 4)

### US-16: Check the whole book | Must
As an author, I want problems found before export, so that I can publish with confidence.

- **US-16.1** Given all chapters approved, when the check runs, then issues are grouped as continuity, repetition, style and facts to verify.
- **US-16.2** Given an issue, when it is selected, then the exact passage opens with a suggested fix or a clear explanation.
- **US-16.3** Given a factual book with uncertain claims, when export opens, then every open "Verify this" item is listed.

### US-17: Create a cover | Must
As a new author, I want a good cover without design skills, so that my book looks finished.

- **US-17.1** Given a title and author name, when the cover step opens, then at least 3 different typographic covers are shown.
- **US-17.2** Given a title of 80 characters, when any cover is shown, then no text is cut off or overlaps.
- **US-17.3** Given a chosen cover, when it is saved, then the Library, preview and exports use it.

### US-18: Export my book | Must
As an author, I want standard book files, so that I can share, print or publish.

- **US-18.1** Given a completed book, when it is exported, then EPUB, PDF and DOCX each contain the cover, title page, contents and all chapters in the right order.
- **US-18.2** Given the EPUB, when EPUBCheck runs, then it reports no errors.
- **US-18.3** Given accents, quotation marks or non-Latin text in a supported language, when exported, then no characters are missing. Unsupported text produces a clear warning first.
- **US-18.4** Given AI-generated passages, when export opens, then a short reminder explains that some stores require AI disclosure.
- **US-18.5** Given an unfinished book, when the user exports, then a draft export is available and the missing chapters are named.

---

## Epic F: Confidence and access (Phase 5)

### US-19: Understand problems | Must
As a new author, I want clear help when something fails, so that I know my work is safe.

- **US-19.1** Given an AI failure, when it is shown, then the message says what happened, that existing text is safe and what to do next.
- **US-19.2** Given a failure partway through a draft, when the user retries, then completed scenes are kept.
- **US-19.3** Given every state in section 8 of the master prompt, when it is triggered, then the designed state appears and never a blank screen or raw error.

### US-20: Use any device or input | Must
As an author, I want to use the app on my phone or by keyboard, so that I can write anywhere.

- **US-20.1** Given widths of 1440, 768 and 375 px, when the core flow is completed, then nothing overlaps, is cut off or scrolls sideways.
- **US-20.2** Given only a keyboard, when the core flow is completed, then every action works and focus is always visible.
- **US-20.3** Given an automated accessibility scan of each main screen, when it runs, then there are no serious or critical issues.
- **US-20.4** Given reduced motion is on, when the 3D book or finish animation appears, then it shows its final state without movement.
- **US-20.5** Given a screen reader, when text streams, then progress is announced without reading every new word.

### US-21: Control my data | Must
As an author, I want control of my books and account, so that I can trust the product.

- **US-21.1** Given Settings, when the user requests their data, then they receive all of their books in an open format.
- **US-21.2** Given a confirmed account deletion, when it completes, then their books, versions, Bible entries and files are removed.
- **US-21.3** Given browser code and network responses, when inspected, then no AI or database admin key is present.

---

## Epic G: Launch and operations (Phase 6, except US-25)

### US-22: Understand the product | Must
As a visitor, I want to see what the product does, so that I can decide whether to try it.

- **US-22.1** Given the landing page at 1440 and 375 px, when it opens, then the promise and "Start your book" are visible without scrolling.
- **US-22.2** Given all page content, when reviewed, then it contains no invented reviews, customers or statistics.

### US-23: Know what I can create | Must
As an author, I want to see my credits, so that I am never surprised by a cost.

- **US-23.1** Given an AI action that uses credits, when it is offered, then its cost is visible before it starts.
- **US-23.2** Given a failed AI action, when it ends without usable text, then no credits are charged.
- **US-23.3** Given no remaining credits, when the user opens a book, then reading, manual writing and export still work.
- **US-23.4** Given the same payment confirmation received twice, when it is processed, then credits are added once.

### US-24: More genres | Later
As an author, I want more genres, so that I can write any kind of book.

- **US-24.1** Given a new genre file, when it passes US-01 and US-02 checks, then it can be released.

---

### US-25: Safe releases | Must (Phase 1)
As the owner, I want every change checked automatically, so that updates do not break the product.

- **US-25.1** Given a fresh copy of the project, when the README steps are followed, then the app runs locally without undocumented steps.
- **US-25.2** Given a proposed change, when it is pushed, then build, type check and tests run automatically, and a failure blocks merging.
- **US-25.3** Given a secret in a proposed change, when the checks run, then it is detected and merging is blocked.

### US-26: Healthy live product | Must (Phase 6)
As the owner, I want to know when something fails, so that I can fix it before many users are affected.

- **US-26.1** Given an error on the live site, when it occurs, then it is recorded with its page and time but without manuscript text.
- **US-26.2** Given failed AI jobs or daily AI cost above the set limit, when it happens, then the owner receives an alert.
- **US-26.3** Given a bad release, when rollback is started, then the previous version is live within 10 minutes (target) and no book data is lost.
- **US-26.4** Given a database backup, when a restore is tested, then a sample book returns complete.

---

## Coverage

| Phase | Stories |
|---|---|
| 0 | US-01, US-02, US-03 |
| 1 | US-04, US-05, US-25 |
| 2 | US-06, US-07, US-08, US-09 |
| 3 | US-10, US-11, US-12, US-13, US-14, US-15 |
| 4 | US-16, US-17, US-18 |
| 5 | US-19, US-20, US-21 |
| 6 | US-22, US-23, US-24, US-26 |
