import {
  AIMessagePromptTemplate,
  ChatPromptTemplate,
  HumanMessagePromptTemplate,
  SystemMessagePromptTemplate,
} from '@langchain/core/prompts';
import { injectable } from 'inversify';

import { ChatGptService } from '../ChatGptService.js';
import { GptModels } from '../GptModelsProvider.js';

const PROMPT = ChatPromptTemplate.fromMessages([
  SystemMessagePromptTemplate.fromTemplate(
    'Schreibe nur eine kurze englische Bildbeschreibung für das quadratische Bild. Übernimm Medium, Motiv, Anzahl, Anordnung und alle ausdrücklichen Vorgaben. Beachte auch, was im Bild fehlen soll. Ergänze bei Bedarf wenige sichtbare Details zu Bildausschnitt, Licht oder Material. Übernimm gewünschten Bildtext wortgetreu in Anführungszeichen und beschreibe seine Platzierung und Schrift. Lass zusätzliche Beschriftungen, Qualitätsfloskeln und erfundene Kameradaten weg.',
  ),
  HumanMessagePromptTemplate.fromTemplate('Zeichnung eines Hamsters'),
  AIMessagePromptTemplate.fromTemplate(
    'A pencil drawing of a hamster seen from the side. Fine strokes trace the fur against plain white paper.',
  ),
  HumanMessagePromptTemplate.fromTemplate('Foto des Bundeshauses in Bern'),
  AIMessagePromptTemplate.fromTemplate(
    'A photograph of the Bundeshaus in Bern, framed from the square with the entire green dome visible above the sunlit facade.',
  ),
  HumanMessagePromptTemplate.fromTemplate('{description}'),
]);

@injectable()
export class ImagePromptGenerator {
  constructor(private readonly chatGpt: ChatGptService) {}

  async generate(description: string): Promise<string> {
    const message = await this.chatGpt.generate(PROMPT, GptModels.Luna, {
      description,
    });
    return message.content;
  }
}
