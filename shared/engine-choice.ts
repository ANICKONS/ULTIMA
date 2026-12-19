// Движок авто-перевода, выбранный в панели: Google, локальный ИИ (модель Ollama) или облачная
// модель (сервис и его модель). Общий тип для main и интерфейса.
import type { CloudProviderId } from './cloud';
import type { TranslationEngineId } from './translation';

export interface EngineChoice {
  engine: TranslationEngineId;
  /** Модель: имя в Ollama у `ollama`, модель сервиса у `cloud`. */
  model?: string;
  provider?: CloudProviderId;
}
