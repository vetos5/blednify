/**
 * Whether a finished download's file on the phone can still be played, judged from its size. A crash or a full disk can
 * leave the audio file at 0 bytes (or cut short) while its row says it is downloaded; such a row must not count.
 */
export type DownloadFileCheck = {
  /** The file's size now; null when there is no file. */
  onDisk: number | null;
  /** The size recorded when the download finished. */
  recorded: number;
  /** True for a converted copy (Download quality below Original). */
  converted: boolean;
};

export type DownloadFileProblem = 'missing' | 'empty' | 'short';

/**
 * What is wrong with the file, or null when it is fine. A converted copy has no size to compare against that we can
 * trust beyond what was written (it is sent chunked), but an original is the very file that was saved: shorter than
 * recorded means cut off. Longer than recorded is left alone.
 */
export function downloadFileProblem({ onDisk, recorded, converted }: DownloadFileCheck): DownloadFileProblem | null {
  if (onDisk === null) return 'missing';
  if (onDisk <= 0) return 'empty';
  if (!converted && recorded > 0 && onDisk < recorded) return 'short';
  return null;
}
