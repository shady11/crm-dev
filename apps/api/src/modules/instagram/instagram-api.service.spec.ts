import {
  InstagramApiError,
  InstagramApiService,
} from './instagram-api.service';

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

describe('InstagramApiService', () => {
  const api = new InstagramApiService();
  let fetchMock: jest.SpyInstance;
  beforeEach(() => (fetchMock = jest.spyOn(global, 'fetch')));
  afterEach(() => fetchMock.mockRestore());

  it('reads conversations page by page until older than asked', async () => {
    fetchMock
      .mockResolvedValueOnce(
        reply({
          data: [{ id: 'c1', updated_time: '2026-12-22T10:00:00+0000' }],
          paging: { next: 'https://…', cursors: { after: 'A' } },
        }),
      )
      .mockResolvedValueOnce(
        reply({
          data: [
            // Unix seconds are accepted too.
            { id: 'c2', updated_time: Date.UTC(2026, 11, 22, 9) / 1000 },
            { id: 'c3', updated_time: '2026-12-20T09:00:00+0000' },
          ],
          paging: { next: 'https://…', cursors: { after: 'B' } },
        }),
      );
    const found = await api.listConversations(
      'T',
      new Date('2026-12-22T00:00:00Z'),
    );
    expect(found.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("carries Instagram's reason in errors, never the token", async () => {
    fetchMock.mockResolvedValue(
      reply({ error: { message: 'Session has expired', code: 190 } }, 400),
    );
    const error = await api.getProfile('SECRET').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InstagramApiError);
    expect((error as Error).message).toBe('Session has expired (#190)');
    expect((error as InstagramApiError).isAboutOneObject).toBe(false);

    fetchMock.mockRejectedValue(new Error('connect to ?access_token=SECRET'));
    await expect(api.getProfile('SECRET')).rejects.toThrow(
      /^Instagram could not be reached$/,
    );
  });
});
