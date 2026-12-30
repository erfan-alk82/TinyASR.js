import { Dictation } from './Dictation';

/** A server component. The hook's module is marked 'use client', and importing it is safe here. */
export default function Page() {
  return (
    <main>
      <h1>Dictation</h1>
      <Dictation />
    </main>
  );
}
