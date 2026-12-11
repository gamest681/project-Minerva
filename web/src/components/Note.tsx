export function Note({ kind, text, testId }: { kind?: 'ok' | 'bad'; text: string; testId?: string }) {
  if (!text) return null;
  return (
    <p className={kind === 'bad' ? 'msg bad' : 'msg ok'} role={kind === 'bad' ? 'alert' : 'status'} data-testid={testId}>
      {text}
    </p>
  );
}
