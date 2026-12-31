export function saveFile(name: string, content: Blob | string, type = 'text/plain'): void {
  const url = URL.createObjectURL(
    content instanceof Blob ? content : new Blob([content], { type }),
  );
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** "Interview.final.mp3" becomes "Interview.final". */
export const withoutExtension = (name: string): string => name.replace(/\.[^.]{1,5}$/, '') || name;
