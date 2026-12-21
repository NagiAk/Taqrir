import { AsyncLocalStorage } from 'node:async_hooks';

export type RequestStore = {
  impersonatorId?: string;
};

export const requestContext = new AsyncLocalStorage<RequestStore>();
