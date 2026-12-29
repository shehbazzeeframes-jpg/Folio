'use client';

import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { useAnnounce } from '@astryxdesign/core/hooks';
import { Layout, LayoutContent, LayoutHeader } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { deleteBook } from '../../server/book-actions';
import type { BookSummary } from '../../server/books';
import words from '../breakWords.module.css';
import { BookCard } from './BookCard';

/** Where focus goes once the dialog has closed. */
type FocusAfter =
  | { to: 'menu'; id: string } // the book is still there
  | { to: 'neighbour'; id: string; index: number }; // the book was deleted from this position

/** The signed-in user's books: search them by title, open one or delete one. */
export function Library({ email, books }: { email: string; books: BookSummary[] }) {
  const [query, setQuery] = useState('');
  // The book stays set after the dialog closes, so its title does not change while it goes.
  const [asked, setAsked] = useState<BookSummary | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focusAfter, setFocusAfter] = useState<FocusAfter | null>(null);
  const [state, remove, isPending] = useActionState(deleteBook, { status: 'idle' });

  const headingRef = useRef<HTMLHeadingElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cards = useRef(new Map<string, HTMLDivElement>());
  const deleting = useRef<{ id: string; title: string; index: number } | null>(null);
  const announceMatches = useAnnounce({ hasReplace: true });
  const announceDeleted = useAnnounce();

  const typed = query.trim();
  const needle = typed.toLocaleLowerCase();
  const matches = books.filter((book) => book.title.toLocaleLowerCase().includes(needle));

  // Zero is not announced here: the empty state speaks for itself.
  useEffect(() => {
    if (needle && matches.length > 0) {
      announceMatches(matches.length === 1 ? '1 book found' : `${matches.length} books found`);
    }
  }, [needle, matches.length, announceMatches]);

  // Each answer from the server is a new object, so a second failure is handled like the first.
  useEffect(() => {
    const target = deleting.current;
    if (!target || state.status === 'idle') return;
    setIsAsking(false);
    if (state.status === 'deleted') {
      setFocusAfter({ to: 'neighbour', id: target.id, index: target.index });
    } else {
      setError(state.message ?? "That book couldn't be deleted.");
      setFocusAfter({ to: 'menu', id: target.id });
    }
  }, [state]);

  useEffect(() => {
    if (!focusAfter || isAsking) return;
    // Wait for the refreshed list, which no longer has a deleted book.
    if (focusAfter.to === 'neighbour' && books.some((book) => book.id === focusAfter.id)) return;
    const move = () => {
      if (focusAfter.to === 'menu') {
        cards.current.get(focusAfter.id)?.querySelector<HTMLElement>('button[aria-haspopup]')?.focus();
      } else {
        const next = matches[Math.min(focusAfter.index, matches.length - 1)];
        if (next) cards.current.get(next.id)?.querySelector('a')?.focus();
        else if (books.length > 0) searchRef.current?.focus();
        else headingRef.current?.focus();
        announceDeleted(`“${deleting.current?.title}” was deleted.`);
      }
      setFocusAfter(null);
    };
    // On a touch screen the dialog is still fading out. Until it has closed, the page behind it
    // cannot take focus, and closing moves focus itself.
    const dialog = dialogRef.current;
    if (!dialog?.open) {
      move();
      return;
    }
    dialog.addEventListener('close', move, { once: true });
    return () => dialog.removeEventListener('close', move);
  }, [focusAfter, isAsking, books, matches, announceDeleted]);

  const askDelete = (book: BookSummary) => {
    setError(null);
    setAsked(book);
    setIsAsking(true);
  };

  const confirmDelete = () => {
    if (!asked || isPending) return;
    deleting.current = { id: asked.id, title: asked.title, index: matches.findIndex((b) => b.id === asked.id) };
    const form = new FormData();
    form.set('id', asked.id);
    startTransition(() => remove(form));
  };

  const closeDialog = () => {
    if (isPending || !asked) return;
    setIsAsking(false);
    setFocusAfter({ to: 'menu', id: asked.id });
  };

  return (
    <>
      <Layout
        height="auto"
        contentWidth={1152}
        header={
          <LayoutHeader hasDivider padding={6}>
            <VStack gap={1}>
              <Heading level={1} ref={headingRef} tabIndex={-1}>
                Your library
              </Heading>
              <Text type="body" color="secondary" as="p" className={words.anywhere}>
                You&apos;re signed in as {email}. Open a book to see where you left off.
              </Text>
            </VStack>
          </LayoutHeader>
        }
        content={
          <LayoutContent padding={6}>
            <VStack gap={6}>
              {error ? <Banner status="error" title={error} /> : null}
              {books.length === 0 ? (
                <EmptyState
                  headingLevel={2}
                  title="You have no books yet"
                  description="Starting a new book comes in a later step."
                />
              ) : (
                <>
                  <VStack maxWidth={400}>
                    <TextInput
                      ref={searchRef}
                      label="Search by title"
                      value={query}
                      onChange={setQuery}
                      startIcon="search"
                      hasClear
                      enterKeyHint="search"
                    />
                  </VStack>
                  {matches.length > 0 ? (
                    <Grid columns={{ minWidth: 260, max: 4, repeat: 'fill' }} gap={4}>
                      {matches.map((book) => (
                        <BookCard
                          key={book.id}
                          book={book}
                          onDelete={() => askDelete(book)}
                          ref={(node) => {
                            if (!node) return;
                            cards.current.set(book.id, node);
                            return () => {
                              cards.current.delete(book.id);
                            };
                          }}
                        />
                      ))}
                    </Grid>
                  ) : (
                    <EmptyState
                      headingLevel={2}
                      className={words.anywhere}
                      title={`No books match “${typed}”`}
                      description="Check the spelling, or try part of the title."
                      actions={
                        <Button
                          label="Clear search"
                          variant="primary"
                          onClick={() => {
                            setQuery('');
                            searchRef.current?.focus();
                          }}
                        />
                      }
                    />
                  )}
                </>
              )}
            </VStack>
          </LayoutContent>
        }
      />
      <AlertDialog
        ref={dialogRef}
        isOpen={isAsking}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
        className={words.anywhere}
        title={`Delete “${asked?.title ?? ''}”?`}
        description="This can't be undone. The book and all its chapters will be deleted."
        actionLabel="Delete book"
        cancelLabel="Keep book"
        isActionLoading={isPending}
        onAction={confirmDelete}
      />
    </>
  );
}
