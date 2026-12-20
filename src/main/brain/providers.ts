import { getApiKey } from '../secrets'
import { settings } from '../settings'
import { OpenAICompatProvider } from './openaiCompat'
import type { LLMProvider } from './provider'

/** Provider registry. Architect (DeepSeek Flash) is the required default; add others here. */
export function getProvider(): LLMProvider {
  return new OpenAICompatProvider(() => {
    const ai = settings.get().ai
    return { baseUrl: ai.baseUrl, model: ai.model, apiKey: getApiKey()?.key ?? null, timeoutMs: ai.timeoutSec * 1000, retentionAllowed: ai.retention === 'allowed' }
  })
}
