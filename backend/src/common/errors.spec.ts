import { ArgumentsHost, BadRequestException, Logger } from '@nestjs/common';
import { ApiError, HttpExceptionFilter } from './errors';

function run(exception: unknown) {
  const json = jest.fn();
  const res = { status: jest.fn().mockReturnThis(), json, setHeader: jest.fn() };
  const host = { switchToHttp: () => ({ getRequest: () => ({ path: '/api/v1/x', method: 'POST' }), getResponse: () => res }) };
  new HttpExceptionFilter().catch(exception, host as unknown as ArgumentsHost);
  return { res, body: json.mock.calls[0][0].error };
}

describe('HttpExceptionFilter', () => {
  afterEach(() => jest.restoreAllMocks());

  it('maps an http-errors 413 from body-parser into the error envelope', () => {
    const tooLarge = Object.assign(new Error('request entity too large'), { status: 413, statusCode: 413, type: 'entity.too.large' });
    const { res, body } = run(tooLarge);
    expect(res.status).toHaveBeenCalledWith(413);
    expect(body).toMatchObject({ code: 'PAYLOAD_TOO_LARGE', statusCode: 413, path: '/api/v1/x' });
  });

  it('maps other client errors and reads statusCode when status is missing', () => {
    expect(run(Object.assign(new SyntaxError('bad json'), { statusCode: 400 })).body).toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });
    expect(run(Object.assign(new Error('x'), { status: 418 })).body).toMatchObject({ code: 'BAD_REQUEST', statusCode: 418 });
  });

  it('keeps the Nest and ApiError behaviour', () => {
    expect(run(new BadRequestException()).body.code).toBe('VALIDATION_ERROR');
    const { res, body } = run(new ApiError('RATE_LIMIT_EXCEEDED', 'Too many requests', 429, undefined, 3));
    expect(res.setHeader).toHaveBeenCalledWith('Retry-After', 3);
    expect(body.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('answers unexpected errors with a generic 500 and logs only safe metadata', () => {
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const secret = new TypeError('password=hunter2 token=abc');
    const { res, body } = run(secret);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(JSON.stringify(body)).not.toMatch(/hunter2|token=abc|stack/);
    expect(body).toMatchObject({ code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error' });
    expect(logged).toHaveBeenCalledWith({ path: '/api/v1/x', method: 'POST', errorName: 'TypeError' }, 'Unhandled request error');
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/hunter2/);
    run('plain string');
    expect(logged).toHaveBeenLastCalledWith(expect.objectContaining({ errorName: 'string' }), expect.any(String));
  });

  it.each(['P2028', 'P1017', 'P2024', 'P1001', 'P2034'])('returns a retryable 503 and logs only safe details for %s', code => {
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const codeField = code === 'P1001' ? { errorCode: code } : { code };
    const error = Object.assign(new Error('Private connection string and SQL'), codeField, {
      meta: { query: 'private statement', token: 'private token' },
    });
    const { res, body } = run(error);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.setHeader).toHaveBeenCalledWith('Retry-After', 1);
    expect(body).toMatchObject({ code: 'SERVICE_UNAVAILABLE', statusCode: 503, message: 'Service unavailable' });
    expect(logged).toHaveBeenCalledWith({ path: '/api/v1/x', method: 'POST', errorName: 'Error', prismaCode: code },
      'Unhandled request error');
    expect(JSON.stringify({ body, log: logged.mock.calls })).not.toMatch(/private|connection string|meta/i);
  });

  it('logs the Prisma code on other server errors and ignores malformed codes', () => {
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const failed = run(Object.assign(new Error('Query failed'), { code: 'P2002' }));
    expect(failed.body.statusCode).toBe(500);
    expect(logged.mock.calls[0][0]).toHaveProperty('prismaCode', 'P2002');

    const invalid = run(Object.assign(new Error('Query failed'), { code: 'P2028 SQL' }));
    expect(invalid.body.statusCode).toBe(500);
    expect(invalid.res.setHeader).not.toHaveBeenCalled();
    expect(logged.mock.calls[1][0]).not.toHaveProperty('prismaCode');
  });

  it('does not treat a server-side status on a foreign error as client input', () => {
    expect(run(Object.assign(new Error('x'), { status: 503 })).body).toMatchObject({ code: 'INTERNAL_SERVER_ERROR', statusCode: 500 });
  });
});
