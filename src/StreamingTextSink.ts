/** Receives incremental text output while a model response is being generated. */
export interface StreamingTextSink {
  appendText(text: string): Promise<void>;
  reset(): Promise<void>;
}

/** A StreamingTextSink that can also send and persist the final Telegram message. */
export interface FinalizableStreamingTextSink extends StreamingTextSink {
  sendFinalText(text: string): Promise<number>;
}
