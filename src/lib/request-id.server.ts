import { AsyncLocalStorage } from "node:async_hooks";

const requestIds = new AsyncLocalStorage<string>();

export const currentRequestId = () => requestIds.getStore();

export function withRequestId<A>(id: string, run: () => A) {
  return requestIds.run(id, run);
}
