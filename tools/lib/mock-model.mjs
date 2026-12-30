// A minimal endpoint with the response shapes of the AI providers for tests. Run it directly to use it from the browser.
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const REPLY = 'Hello from the mock model';
export const seen = [];
export function startMock(port = 5190) {
  return new Promise(resolve => {
    const server = createServer(async (request, response) => {
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': request.headers['access-control-request-headers'] ?? '*', 'Access-Control-Allow-Methods': '*' };
      if (request.method === 'OPTIONS') return response.writeHead(204, cors).end();
      const path = new URL(request.url, 'http://localhost').pathname;
      let body = ''; for await (const part of request) body += part;
      const json = body ? JSON.parse(body) : {};
      seen.push({ url: request.url, key: request.headers['x-api-key'] ?? request.headers['x-goog-api-key'] ?? request.headers['api-key'] ?? request.headers.authorization?.replace('Bearer ', ''), json });
      const usage = { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10, input_tokens: 5, output_tokens: 5 };
      const send = data => response.writeHead(200, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify(data));
      if (path.endsWith('/models')) return send({ object: 'list', data: [{ id: 'gpt-4o', object: 'model', created: 1, owned_by: 'mock' }] });
      if (path.endsWith('/responses')) return send({ id: 'resp_1', object: 'response', created_at: 1, status: 'completed', model: json.model, output: [{ type: 'message', id: 'msg_1', status: 'completed', role: 'assistant', content: [{ type: 'output_text', text: REPLY, annotations: [] }] }], usage, parallel_tool_calls: true, tools: [], tool_choice: 'auto' });
      if (path.endsWith('/chat/completions')) return send({ id: 'chat_1', object: 'chat.completion', created: 1, model: json.model, choices: [{ index: 0, message: { role: 'assistant', content: REPLY }, finish_reason: 'stop' }], usage });
      if (path.endsWith('/messages')) return send({ id: 'msg_1', type: 'message', role: 'assistant', model: json.model, content: [{ type: 'text', text: REPLY }], stop_reason: 'end_turn', stop_sequence: null, usage });
      if (path.endsWith(':generateContent')) return send({ candidates: [{ content: { role: 'model', parts: [{ text: REPLY }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 5, totalTokenCount: 10 } });
      if (path.endsWith('/converse')) return send({ output: { message: { role: 'assistant', content: [{ text: REPLY }] } }, stopReason: 'end_turn', usage: { inputTokens: 5, outputTokens: 5, totalTokens: 10 }, metrics: { latencyMs: 1 } });
      response.writeHead(404, cors).end();
    }).listen(port, '127.0.0.1', () => resolve(server));
  });
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) { await startMock(); console.log('Mock model on http://localhost:5190/v1'); }
