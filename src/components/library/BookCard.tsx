import { Center } from '@astryxdesign/core/Center';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Text } from '@astryxdesign/core/Text';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { VStack } from '@astryxdesign/core/VStack';
import type { BookSummary } from '../../server/books';
import { Book3D } from '../book/Book3D';
import { BookProgress } from '../book/BookProgress';
import words from '../breakWords.module.css';

/** One book. The card is the link; the menu sits beside the link, not inside it. */
export function BookCard({
  book,
  onDelete,
  ref,
}: {
  book: BookSummary;
  onDelete: () => void;
  ref: React.Ref<HTMLDivElement>;
}) {
  return (
    <ClickableCard ref={ref} label={`Open ${book.title}`} href={`/books/${book.id}`} padding={4} height="100%">
      <VStack gap={3}>
        <Center axis="horizontal">
          <Book3D approved={book.approvedChapters} planned={book.plannedChapters} />
        </Center>
        <HStack gap={2} hAlign="between" vAlign="start">
          <Heading level={3} accessibilityLevel={2} className={words.anywhere}>
            {book.title}
          </Heading>
          <MoreMenu
            label={`More options for ${book.title}`}
            size="sm"
            items={[{ label: 'Delete book', variant: 'destructive', onClick: onDelete }]}
          />
        </HStack>
        <Text type="supporting" color="secondary" as="p">
          {book.genre}
        </Text>
        <BookProgress approved={book.approvedChapters} planned={book.plannedChapters} />
        <Text type="supporting" color="secondary" as="p">
          Edited <Timestamp value={book.updatedAt} format="auto" type="inherit" hasTooltip={false} />
        </Text>
      </VStack>
    </ClickableCard>
  );
}
