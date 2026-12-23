/* What the workshop needs from an AI service. Content blocks follow the Messages
 * API, so that a turn can be sent back exactly as it came. Tests use a fake. */

export type Block = { type: string; [key: string]: any };
export interface AiMessage { role: 'user' | 'assistant'; content: Block[] }

export interface AiRequest {
  model: string;
  system: string;
  messages: AiMessage[];
  tools?: Record<string, unknown>[];
  /** JSON Schema the final text must follow. */ schema?: Record<string, unknown>;
  effort: 'low' | 'medium' | 'high';
  maxTokens: number;
}

export interface Usage { input: number; output: number; cacheWrite: number; cacheRead: number; searches: number }
export interface AiReply { content: Block[]; stop: string; usage: Usage; model: string }

export interface AiProvider {
  send(request: AiRequest, options: { signal?: AbortSignal; onProgress?: (characters: number) => void }): Promise<AiReply>;
}
