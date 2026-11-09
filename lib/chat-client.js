'use strict';

function modelError(message, code, retryable = false) {
  return Object.assign(new Error(message), { code, retryable });
}

function contentText(value) {
  if (typeof value === 'string') return value;
  return Array.isArray(value) ? value.map(item => typeof item?.text === 'string' ? item.text : '').join('') : '';
}

// Consume the provider stream as it arrives. The idle timer measures a stalled
// connection; a separate ceiling still bounds a continuously productive stream.
async function requestChat({ url, apiKey, body, signal, onDelta, retries = 1,
  firstByteMs = 60000, idleMs = 45000, totalMs = 300000, retryDelayMs = 600,
  fetchImpl = fetch } = {}) {
  const payload = { ...body };
  if (/^qwen3(?:[.\-]|$)/i.test(payload.model)) payload.enable_thinking = false;
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    let idleTimer, totalTimer, reader, published = false;
    const timeout = () => controller.abort(modelError('模型响应超时，请重试；已保存的进度会保留。', 'MODEL_TIMEOUT', true));
    const armIdle = ms => { clearTimeout(idleTimer); idleTimer = setTimeout(timeout, ms); };
    armIdle(firstByteMs);
    totalTimer = setTimeout(timeout, totalMs);
    try {
      const response = await fetchImpl(url, {
        method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload), signal: combined,
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        const detail = data.error?.message || (typeof data.error === 'string' ? data.error : '') || data.message || data.code || response.statusText;
        throw modelError(`模型请求失败 (${response.status}): ${detail}`, 'MODEL_HTTP_ERROR',
          [429, 500, 502, 503, 504].includes(response.status));
      }
      const decoder = new TextDecoder();
      let buffer = '', format = /text\/event-stream/i.test(response.headers.get('content-type') || '') ? 'sse' : '',
        eventLines = [], text = '', complete = false;
      const emit = value => {
        if (!value) return;
        text += value;
        if (onDelta) { published = true; onDelta(value); }
      };
      const consume = data => {
        if (data.error || (data.code && !data.choices && !data.output)) {
          throw modelError(`模型返回错误：${data.error?.message || data.message || data.code || data.error}`,
            'MODEL_STREAM_ERROR', false);
        }
        if (typeof data.output?.text === 'string') emit(data.output.text);
        for (const choice of data.choices || data.output?.choices || []) {
          if (choice.finish_reason === 'length') throw modelError('模型输出达到长度限制，请缩小批次后重试。', 'MODEL_OUTPUT_LIMIT');
          if (choice.finish_reason === 'content_filter') throw modelError('模型未能完成回答（内容过滤）。', 'MODEL_FILTERED');
          emit(contentText((choice.delta || choice.message)?.content));
          if (choice.finish_reason) complete = true;
        }
      };
      const event = () => {
        if (!eventLines.length) return;
        const value = eventLines.join('\n'); eventLines = [];
        if (value.trim() === '[DONE]') { complete = true; return; }
        consume(JSON.parse(value));
      };
      const lines = final => {
        let index;
        while ((index = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, index).replace(/\r$/, ''); buffer = buffer.slice(index + 1);
          if (!line) event();
          else if (line.startsWith('data:')) eventLines.push(line.slice(5).replace(/^ /, ''));
        }
        if (final) {
          if (buffer.startsWith('data:')) eventLines.push(buffer.slice(5).trim());
          event();
        }
      };
      reader = response.body.getReader();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        armIdle(idleMs);
        buffer += decoder.decode(value, { stream: true });
        if (!format && buffer.trim()) format = /^\s*[\[{]/.test(buffer) ? 'json' : 'sse';
        if (format === 'sse') { lines(false); if (complete) break; }
      }
      buffer += decoder.decode();
      if (format === 'sse') {
        lines(true);
        if (!complete) throw modelError('模型连接中断，回答尚未完成，请重试。', 'MODEL_STREAM_INTERRUPTED', true);
      } else {
        consume(JSON.parse(buffer || '{}'));
      }
      if (!text.trim()) throw modelError('模型没有返回回答文字，请重试。', 'MODEL_EMPTY_RESPONSE');
      return text.trim();
    } catch (error) {
      if (signal?.aborted) throw signal.reason || error;
      const failure = controller.signal.aborted ? controller.signal.reason : error;
      const retryable = failure.retryable || /fetch failed|terminated|ECONN|ETIMEDOUT|socket|network/i.test(failure.message);
      if (published || !retryable || attempt >= retries) throw failure;
    } finally {
      clearTimeout(idleTimer); clearTimeout(totalTimer);
      if (reader) await reader.cancel().catch(() => {});
    }
    await new Promise((resolve, reject) => {
      const cancel = () => { clearTimeout(timer); signal?.removeEventListener('abort', cancel); reject(signal.reason); };
      const timer = setTimeout(() => { signal?.removeEventListener('abort', cancel); resolve(); }, retryDelayMs * (attempt + 1));
      signal?.addEventListener('abort', cancel, { once: true });
      if (signal?.aborted) cancel();
    });
  }
}

module.exports = { requestChat };
