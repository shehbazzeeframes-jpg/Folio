'use client';

import { ProgressBar } from '@astryxdesign/core/ProgressBar';

const chapters = (approved: number, planned: number) =>
  `${approved} of ${planned} ${planned === 1 ? 'chapter' : 'chapters'} approved`;

/** Approved chapters out of the planned number. The words shown are also the bar's spoken value. */
export function BookProgress({ approved, planned }: { approved: number; planned: number }) {
  return (
    <ProgressBar
      label="Chapters approved"
      isLabelHidden
      hasValueLabel
      value={approved}
      max={planned}
      formatValueLabel={chapters}
    />
  );
}
