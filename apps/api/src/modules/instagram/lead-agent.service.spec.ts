import {
  LeadAgentInput,
  LeadAgentService,
  readLeadAgentAnswer,
} from './lead-agent.service';

const input: LeadAgentInput = {
  companyName: 'Alpha',
  currency: 'KGS',
  locale: 'ru-RU',
  projects: [{ id: 'p1', name: 'Alpha Residence' }],
  messages: [
    { fromClient: true, text: 'Сколько стоит 2-комнатная?' },
    { fromClient: true, text: null },
  ],
};

const answer = {
  verdict: 'LEAD',
  reason: 'Спрашивает цену.',
  fullName: ' Айгуль ',
  phone: '0555 123 456',
  rooms: 2,
  budget: 5000000,
  financingType: 'MORTGAGE',
  projectId: 'p1',
  summary: 'Ищет 2-комнатную.',
};

type Reply = { stop_reason: string; content: unknown[]; usage: object };

/** The service with Claude replaced by one canned reply. */
function agentAnswering(reply: Partial<Reply>) {
  const create = jest.fn().mockResolvedValue({
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: JSON.stringify(answer) }],
    usage: {},
    ...reply,
  });
  const agent = new LeadAgentService();
  Object.assign(agent, { client: { beta: { messages: { create } } } });
  return { agent, create };
}

describe('readLeadAgentAnswer', () => {
  it('normalizes what a lead stores', () => {
    expect(readLeadAgentAnswer(answer, input)).toEqual({
      verdict: 'LEAD',
      reason: 'Спрашивает цену.',
      details: {
        fullName: 'Айгуль',
        phone: '+996555123456',
        rooms: 2,
        budget: 5000000,
        financingType: 'MORTGAGE',
        projectId: 'p1',
        summary: 'Ищет 2-комнатную.',
      },
    });
  });

  it('drops values a lead would not accept', () => {
    const { details } = readLeadAgentAnswer(
      {
        ...answer,
        fullName: ' ',
        phone: 'завтра скину',
        rooms: 40,
        budget: -1,
        financingType: null,
        projectId: 'someone-elses',
      },
      input,
    );
    expect(details).toMatchObject({
      fullName: null,
      phone: null,
      rooms: null,
      budget: null,
      financingType: null,
      projectId: null,
    });
  });
});

describe('LeadAgentService.read', () => {
  it('sends the conversation and returns the verdict', async () => {
    const { agent, create } = agentAnswering({});
    await expect(agent.read(input)).resolves.toMatchObject({ verdict: 'LEAD' });
    const [request] = create.mock.calls[0] as [
      { messages: { content: string }[] },
    ];
    expect(JSON.parse(request.messages[0].content)).toMatchObject({
      write_reason_and_summary_in: 'ru-RU',
      conversation: [
        { from: 'client', text: 'Сколько стоит 2-комнатная?' },
        { from: 'client', text: '[attachment without text]' },
      ],
    });
  });

  describe('model', () => {
    afterEach(() => delete process.env.INSTAGRAM_LEAD_MODEL);

    it('is Haiku by default, without the fallback it does not support', async () => {
      delete process.env.INSTAGRAM_LEAD_MODEL;
      const { agent, create } = agentAnswering({});
      await agent.read(input);
      const [request] = create.mock.calls[0] as [object];
      expect(request).toMatchObject({ model: 'claude-haiku-5-5' });
      expect(request).not.toHaveProperty('fallbacks');
      expect(request).not.toHaveProperty('betas');
    });

    it('can be changed, and then falls back on a refusal', async () => {
      process.env.INSTAGRAM_LEAD_MODEL = 'claude-opus-5-6';
      const { agent, create } = agentAnswering({});
      await agent.read(input);
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          model: 'claude-opus-5-6',
          fallbacks: 'default',
          betas: ['server-side-fallback-2026-07-01'],
        }),
      );
    });
  });

  it.each(['refusal', 'max_tokens', 'schema_enforcement_failed'])(
    'throws on %s instead of using a partial answer',
    async (stop_reason) => {
      const { agent } = agentAnswering({ stop_reason });
      await expect(agent.read(input)).rejects.toThrow(stop_reason);
    },
  );
});
