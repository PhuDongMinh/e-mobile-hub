export declare class EventBus {
  on(eventName: string, callback: (payload?: unknown) => void): () => void;
  off(eventName: string, callback: (payload?: unknown) => void): void;
  emit(eventName: string, payload?: unknown): void;
}

export declare const eventBus: EventBus;
export default eventBus;
