import { Heading } from '@astryxdesign/core/Heading';
import { Link } from '@astryxdesign/core/Link';
import { Section } from '@astryxdesign/core/Section';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import words from '../../../components/breakWords.module.css';
import { pageTitle } from '../../../components/pageTitle';
import { getBook } from '../../../server/books';

type Props = { params: Promise<{ id: string }> };

/** The signed-in user's book. A missing book and anyone else's are the same "not found". */
const readBook = cache(async (params: Props['params']) => (await getBook((await params).id)) ?? notFound());

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const book = await readBook(params);
  return { title: pageTitle(book.title) };
}

export default async function BookPage({ params }: Props) {
  const book = await readBook(params);
  return (
    <Section variant="transparent" padding={6}>
      <VStack gap={3} hAlign="start">
        <Heading level={1} className={words.anywhere}>
          {book.title}
        </Heading>
        <Text type="body" color="secondary" as="p">
          Chapters and writing tools come in a later step.
        </Text>
        <Link href="/" isStandalone hasUnderline>
          Back to your library
        </Link>
      </VStack>
    </Section>
  );
}
