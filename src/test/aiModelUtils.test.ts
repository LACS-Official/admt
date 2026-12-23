import { describe, expect, it } from 'vitest';
import {
  getModelDisplayName,
  getModelPublisherFromId,
  getModelVisibilityScope,
  getProviderLabel,
  inferModelCapabilities,
  sanitizeEndpointForLog,
} from '../utils/aiModelUtils';

describe('模型目录能力推断', () => {
  it('嵌入与重排模型不被误判为对话模型', () => {
    expect(inferModelCapabilities('baai/bge-m3')).toEqual(['embedding']);
    expect(inferModelCapabilities('BAAI/bge-reranker-v2-m3')).toEqual(['rerank']);
    expect(inferModelCapabilities('gemini-embedding-001')).toEqual(['embedding']);
  });

  it('按名称识别图片、音频、视频与视觉理解模型', () => {
    expect(inferModelCapabilities('black-forest-labs/FLUX.1-dev')).toEqual(['image']);
    expect(inferModelCapabilities('dall-e-3')).toEqual(['image']);
    expect(inferModelCapabilities('openai/whisper-large-v3')).toEqual(['audio']);
    expect(inferModelCapabilities('sora-2')).toEqual(['video']);
    expect(inferModelCapabilities('Qwen/Qwen2.5-VL-72B-Instruct')).toEqual(['text', 'image']);
    expect(inferModelCapabilities('google/gemini-2.5-flash')).toEqual(['text', 'image']);
  });

  it('多模态模型同时返回多项能力并保持固定顺序', () => {
    expect(inferModelCapabilities('qwen/qwen2.5-omni-7b')).toEqual(['text', 'audio']);
    expect(inferModelCapabilities('gpt-4o-audio-preview')).toEqual(['text', 'image', 'audio']);
  });

  it('普通对话模型默认归类为文本', () => {
    expect(inferModelCapabilities('meta/llama-3.1-8b-instruct')).toEqual(['text']);
    expect(inferModelCapabilities('deepseek-chat')).toEqual(['text']);
  });

  it('读取接口元数据：Google methods 与 capabilities / architecture', () => {
    expect(
      inferModelCapabilities('custom-embed', { supportedGenerationMethods: ['embedContent'] }),
    ).toEqual(['embedding']);
    expect(
      inferModelCapabilities('custom-chat', { supportedGenerationMethods: ['generateContent', 'countTokens'] }),
    ).toEqual(['text']);
    expect(
      inferModelCapabilities('custom-gen', {
        architecture: { input_modalities: ['text'], output_modalities: ['image'] },
      }),
    ).toEqual(['image']);
    expect(
      inferModelCapabilities('custom-vlm', {
        architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
      }),
    ).toEqual(['text', 'image']);
    expect(
      inferModelCapabilities('my-model', { capabilities: { vision: true, function_calling: true } }),
    ).toEqual(['text', 'image']);
  });
});

describe('模型目录辅助函数', () => {
  it('展示名去掉发布方前缀，发布方取首段', () => {
    expect(getModelDisplayName('black-forest-labs/FLUX.1-dev')).toBe('FLUX.1-dev');
    expect(getModelDisplayName('gpt-4o')).toBe('gpt-4o');
    expect(getModelPublisherFromId('baai/bge-m3')).toBe('baai');
    expect(getModelPublisherFromId('gpt-4o')).toBeUndefined();
  });

  it('可见性作用域按端点归一化，忽略末尾斜杠与大小写', () => {
    expect(getModelVisibilityScope('nvidia', 'https://Integrate.API.nvidia.com/v1/')).toBe(
      getModelVisibilityScope('nvidia', 'https://integrate.api.nvidia.com/v1'),
    );
    expect(getModelVisibilityScope('nvidia', 'https://a/v1')).not.toBe(
      getModelVisibilityScope('openai', 'https://a/v1'),
    );
  });

  it('日志地址脱敏去掉 query 与凭据', () => {
    expect(sanitizeEndpointForLog('https://integrate.api.nvidia.com/v1?key=secret')).toBe(
      'https://integrate.api.nvidia.com/v1',
    );
    expect(sanitizeEndpointForLog('https://user:pass@example.com/v1/models?key=secret')).toBe(
      'https://example.com/v1/models',
    );
  });

  it('提供商展示名映射', () => {
    expect(getProviderLabel('nvidia')).toBe('NVIDIA');
    expect(getProviderLabel('unknown-provider')).toBe('unknown-provider');
  });
});
