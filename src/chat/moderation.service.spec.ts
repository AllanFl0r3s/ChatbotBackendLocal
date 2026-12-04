import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { ModerationService } from './moderation.service';

jest.mock('openai', () => ({ __esModule: true, default: jest.fn() }));

describe('Privacidad de la moderacion externa', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([undefined, 'false'])('no crea un cliente externo si OPENAI_ENABLED es %s', async enabled => {
    const service = new ModerationService(new ConfigService({ OPENAI_ENABLED: enabled }));
    await expect(service.isAllowedText('Mensaje ficticio')).resolves.toBe(true);
    expect(OpenAI).not.toHaveBeenCalled();
  });

  it('consulta el proveedor solo al activarlo y respeta el resultado', async () => {
    const create = jest.fn().mockResolvedValueOnce({ results: [{ flagged: true }] })
      .mockResolvedValueOnce({ results: [{ flagged: false }] });
    (OpenAI as unknown as jest.Mock).mockImplementation(() => ({ moderations: { create } }));
    const service = new ModerationService(new ConfigService({ OPENAI_ENABLED: 'true', OPENAI_API_KEY: 'fixture-no-real-key' }));
    await expect(service.isAllowedText('Primer mensaje')).resolves.toBe(false);
    await expect(service.isAllowedText('Segundo mensaje')).resolves.toBe(true);
    expect(OpenAI).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({ model: 'omni-moderation-latest', input: 'Primer mensaje' });
  });
});
