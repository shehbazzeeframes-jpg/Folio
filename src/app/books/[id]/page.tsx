import { Center } from '@astryxdesign/core/Center';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { Link } from '@astryxdesign/core/Link';
import { Section } from '@astryxdesign/core/Section';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { Book3D } from '../../../components/book/Book3D';
import { BookProgress } from '../../../components/book/BookProgress';
import words from '../../../components/breakWords.module.css';
import { pageTitle } from '../../../components/pageTitle';
import { type BookDetail, getBook } from '../../../server/books';

type Props = { params: Promise<{ id: string }> };

/** The signed-in user's book. A missing book and anyone else's are the same "not found". */
const readBook = cache(async (params: Props['params']) => (await getBook((await params).id)) ?? notFound());

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const book = await readBook(params);
  return { title: pageTitle(book.title) };
}

/** Where the author was, in words. Null when nothing was saved. */
function placeLine({ lastStep, lastChapter }: BookDetail): string | null {
  switch (lastStep) {
    case 'interview':
      return 'You were answering questions about your idea.';
    case 'style':
      return 'You were choosing a writing style.';
    case 'blueprint':
      return 'You were working on your story plan.';
  }
  if (lastChapter) {
    const { number, title } = lastChapter;
    return title ? `You were on chapter ${number}: ${title}` : `You were on chapter ${number}`;
  }
  return lastStep === 'writing' ? 'You were writing your book.' : null;
}

export default async function BookPage({ params }: Props) {
  const book = await readBook(params);
  const place = placeLine(book);
  return (
    <Section variant="transparent" padding={6}>
      <VStack gap={6} hAlign="stretch">
        <VStack hAlign="start">
          <Link href="/" isStandalone hasUnderline>
            Back to your library
          </Link>
        </VStack>
        <Grid columns={{ minWidth: 280, max: 2, repeat: 'fit' }} gap={8} align="center">
          <Center axis="horizontal">
            <Book3D approved={book.approvedChapters} planned={book.plannedChapters} size="large" />
          </Center>
          <VStack gap={3}>
            <Heading level={1} className={words.anywhere}>
              {book.title}
            </Heading>
            <Text type="body" color="secondary" as="p">
              {book.genre}
            </Text>
            <BookProgress approved={book.approvedChapters} planned={book.plannedChapters} />
            {place ? (
              <Text type="large" as="p" className={words.anywhere}>
                {place}
              </Text>
            ) : null}
            <Text type="body" color="secondary" as="p">
              Writing tools come in a later step.
            </Text>
          </VStack>
        </Grid>
      </VStack>
    </Section>
  );
}
