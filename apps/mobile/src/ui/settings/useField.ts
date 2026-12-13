import { useCallback, useRef, useState } from 'react';

/**
 * A text field's value as state (for rendering) and as a ref that is updated in the same tick as the change. A button
 * pressed right after typing runs a handler made before the re-render; reading the ref there still sees the last text,
 * where reading the state would save the text from before.
 */
export function useField(initial: string) {
  const [value, setState] = useState(initial);
  const ref = useRef(initial);
  const setValue = useCallback((v: string) => {
    ref.current = v;
    setState(v);
  }, []);
  return [value, setValue, ref] as const;
}
