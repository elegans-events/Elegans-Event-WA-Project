export interface IdempotencyRecord {
  requestHash: string;
  status: "in_progress" | "completed";
  responseStatus: number | null;
  responseBody: unknown;
}

export interface IdempotencyStore {
  acquire(params: {
    key: string;
    actorScope: string;
    route: string;
    requestHash: string;
  }): Promise<
    | { outcome: "acquired" }
    | { outcome: "replay"; responseStatus: number; responseBody: unknown }
    | { outcome: "conflict" }
    | { outcome: "in_progress" }
  >;
  complete(params: {
    key: string;
    actorScope: string;
    route: string;
    responseStatus: number;
    responseBody: unknown;
  }): Promise<void>;
  abort(params: {
    key: string;
    actorScope: string;
    route: string;
  }): Promise<void>;
}
