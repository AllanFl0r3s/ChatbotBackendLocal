import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';

@Injectable()
export class ModerationService {
  private client?: OpenAI;

  constructor(private readonly config: ConfigService) {}

  async isAllowedText(text: string): Promise<boolean> {
    // El modo por reglas no envia mensajes a proveedores externos.
    if (this.config.get<string>('OPENAI_ENABLED') !== 'true') return true;
    this.client ??= new OpenAI({ apiKey: this.config.get<string>('OPENAI_API_KEY') });
    const r = await this.client.moderations.create({
      model: 'omni-moderation-latest',
      input: text,
    });

    // Bloquea si cualquier resultado es flagged
    return !r.results?.some((x: any) => x.flagged);
  }
}
