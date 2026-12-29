import styles from './Book3D.module.css';

/**
 * A closed book whose thickness grows with the share of chapters approved. It is a picture only:
 * the title and the numbers are in text beside it.
 */
export function Book3D({
  approved,
  planned,
  size = 'card',
}: {
  approved: number;
  planned: number;
  size?: 'card' | 'large';
}) {
  return (
    <div
      className={styles.book}
      data-size={size}
      aria-hidden="true"
      style={{ '--progress': Math.min(approved / planned, 1) } as React.CSSProperties}
    >
      <div className={styles.volume}>
        <div className={styles.top} />
        <div className={styles.side} data-testid="book-thickness" />
        <div className={styles.front} />
      </div>
    </div>
  );
}
