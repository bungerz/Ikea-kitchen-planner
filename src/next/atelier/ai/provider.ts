/* What the workshop needs from an AI service. Tests use a fake. */

/** An image is a data URL. */
export type Part = { text: string } | { image: string };
/** `raw` is the turn of the model named beside it, sent back to that model exactly as it came. */
export type Turn = { role: 'user'; parts: Part[] } | { role: 'model'; raw: unknown; model?: string };

export interface AiRequest {
  model: string;
  system: string;
  turns: Turn[];
  /** JSON Schema of the answer. Without one the answer is still JSON, in the form the prompt gives. */
  schema?: Record<string, unknown>;
  /** Let the model read links, and search if `search` is also set. */ web?: { search: boolean };
  effort: 'low' | 'medium' | 'high';
}

export interface Usage { input: number; output: number; cached: number }
export interface AiReply {
  text: string;
  stop: 'done' | 'truncated' | 'refusal';
  turn: Turn;
  usage: Usage;
  model: string;
  /** A link was really read, a search really gave results. */ read: boolean; searched: boolean;
}

export interface AiProvider {
  send(request: AiRequest, options: { signal?: AbortSignal; onProgress?: (characters: number) => void }): Promise<AiReply>;
}
