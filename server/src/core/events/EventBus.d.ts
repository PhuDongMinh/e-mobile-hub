export declare class EventBus {
  on(eventName: string, callback: (payload: any) => void): () => void;
  off(eventName: string, callback: (payload: any) => void): void;
  emit(eventName: string, payload?: any): void;
}

export declare const eventBus: EventBus;
export default eventBus;
