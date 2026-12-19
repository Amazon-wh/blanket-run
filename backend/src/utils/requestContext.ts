import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestLogContext {
  awsRequestId?: string;
  requestId?: string;
  route?: string;
  method?: string;
}

const storage = new AsyncLocalStorage<RequestLogContext>();

export function runWithRequestContext<T>(
  context: RequestLogContext,
  fn: () => T,
): T {
  const parent = storage.getStore();
  return storage.run({ ...parent, ...context }, fn);
}

export function getRequestContext(): RequestLogContext | undefined {
  return storage.getStore();
}

export function updateRequestContext(partial: Partial<RequestLogContext>): void {
  const store = storage.getStore();
  if (!store) {
    return;
  }
  Object.assign(store, partial);
}
