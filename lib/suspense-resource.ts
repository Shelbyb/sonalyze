/**
 * Minimal Suspense resource: wraps a promise so a component can call `read()`
 * during render. While pending, `read()` throws the promise, which lets the
 * nearest <Suspense> boundary show its fallback; once settled it returns the
 * value, or rethrows the error for the nearest error boundary.
 */
export interface Resource<T> {
  read(): T;
}

export function createResource<T>(promise: Promise<T>): Resource<T> {
  let status: 'pending' | 'success' | 'error' = 'pending';
  let value: T;
  let failure: unknown;

  const suspender = promise.then(
    (v) => {
      status = 'success';
      value = v;
    },
    (e) => {
      status = 'error';
      failure = e;
    },
  );

  return {
    read() {
      if (status === 'pending') throw suspender;
      if (status === 'error') throw failure;
      return value;
    },
  };
}
