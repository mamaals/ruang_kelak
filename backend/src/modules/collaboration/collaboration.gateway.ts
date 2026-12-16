import { Inject, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConnectedSocket, MessageBody, OnGatewayInit, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import { DefaultEventsMap, Namespace, Socket } from 'socket.io';
import { CapsuleLockService } from '../../common/capsule-lock.service';
import { CONFIG, Config } from '../../common/config/env';
import { prismaErrorCode } from '../../common/db-errors';
import { ApiError } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { verifyAccessToken } from '../auth/guards';
import { CapsuleAuthzService } from '../capsules/capsule-authz.service';
import { MembershipEventsService } from '../sharing/membership-events.service';
import { RealtimeEventsService } from './realtime-events.service';
import { YjsDocumentService } from './yjs-document.service';

type PresenceUser = { userId: string; name: string };
type ClientData = PresenceUser & {
  tokenExp: number;
  expiry?: NodeJS.Timeout;
  joinedCapsules: Set<string>;
  windowStarted: number;
  messageCount: number;
};
type Client = Socket<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, ClientData>;
type RoomNamespace = Namespace<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, ClientData>;
const room = (id: string) => 'capsule:' + id;
const unavailable = () => new ApiError('NOT_FOUND', 'Capsule not found', 404);
const unauthorized = () => new ApiError('UNAUTHORIZED', 'Authentication required', 401);
const expired = () => new ApiError('TOKEN_EXPIRED', 'Access token expired', 401);
const limited = () => new ApiError('RATE_LIMIT_EXCEEDED', 'Too many requests', 429);

function field(body: unknown, key: string): unknown {
  return body && typeof body === 'object' && Object.hasOwn(body, key) ? (body as Record<string, unknown>)[key] : undefined;
}

function uuid(body: unknown, key: string) {
  const value = field(body, key);
  if (typeof value !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value))
    throw new ApiError('VALIDATION_ERROR', 'Invalid ' + key, 400);
  return value.toLowerCase();
}

function reject(error: ApiError) {
  return { ok: false as const, error: { code: error.code, message: error.message, statusCode: error.getStatus() } };
}

@WebSocketGateway({ namespace: '/realtime' })
export class CollaborationGateway implements OnGatewayInit, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CollaborationGateway.name);
  private namespace?: RoomNamespace;
  private unsubscribe?: () => void;
  private unsubscribeRevocation?: () => void;
  private readonly userSockets = new Map<string, Set<Client>>();
  private readonly roomPresence = new Map<string, Map<string, PresenceUser & { socketIds: Set<string> }>>();

  constructor(private readonly db: PrismaService, private readonly locks: CapsuleLockService,
    private readonly authz: CapsuleAuthzService, private readonly docs: YjsDocumentService,
    private readonly jwt: JwtService, private readonly events: RealtimeEventsService,
    private readonly membership: MembershipEventsService, @Inject(CONFIG) private readonly config: Config) {}

  afterInit(namespace: RoomNamespace) {
    this.namespace = namespace;
    namespace.use((socket, next) => {
      void this.identify(socket.handshake.auth?.token, socket.handshake.query).then(data => {
        socket.data = { ...data, joinedCapsules: new Set(), windowStarted: Date.now(), messageCount: 0 };
        next();
      }, () => next(Object.assign(new Error('Authentication required'), { data: reject(unauthorized()).error })));
    });
  }

  onModuleInit() {
    this.unsubscribe = this.events.subscribe(async (event, payload, exceptSocket) => {
      const target = this.namespace?.to(room(payload.capsuleId));
      if (target) (exceptSocket ? target.except(exceptSocket) : target).emit(event, payload);
      if (event === 'capsule:deleted') {
        for (const client of this.namespace?.sockets.values() ?? []) {
          if (client.data.joinedCapsules.has(payload.capsuleId)) await this.leaveRoom(client, payload.capsuleId, false);
        }
      }
    });
    this.unsubscribeRevocation = this.membership.onRevoked(async ({ capsuleId, userId, reason }) => {
      for (const client of this.userSockets.get(userId) ?? []) {
        if (!client.data.joinedCapsules.has(capsuleId)) continue;
        client.emit('membership:revoked', { capsuleId, reason });
        await this.leaveRoom(client, capsuleId, false);
      }
      this.publishPresence(capsuleId);
    });
  }

  onModuleDestroy() {
    this.unsubscribe?.();
    this.unsubscribeRevocation?.();
    for (const client of this.namespace?.sockets.values() ?? []) client.disconnect(true);
    this.userSockets.clear();
    this.roomPresence.clear();
  }

  handleConnection(client: Client) {
    const { userId } = client.data;
    const sockets = this.userSockets.get(userId) ?? new Set<Client>();
    this.userSockets.set(userId, sockets);
    sockets.add(client);
    this.scheduleExpiry(client);
    client.use((packet, next) => {
      const error = this.packetError(client.data, Date.now());
      if (!error) { next(); return; }
      const ack: unknown = packet.at(-1);
      if (typeof ack === 'function') ack(reject(error));
      if (error.code === 'TOKEN_EXPIRED') client.disconnect(true);
    });
  }

  handleDisconnect(client: Client) {
    const { userId, expiry, joinedCapsules } = client.data;
    clearTimeout(expiry);
    const sockets = this.userSockets.get(userId);
    sockets?.delete(client);
    if (!sockets?.size) this.userSockets.delete(userId);
    for (const id of joinedCapsules ?? []) {
      this.removePresence(client, id);
      this.publishPresence(id);
    }
    joinedCapsules?.clear();
  }

  @SubscribeMessage('auth:refresh')
  refresh(@ConnectedSocket() client: Client, @MessageBody() body: unknown) {
    return this.respond(async () => {
      const identity = await this.identify(field(body, 'token'));
      if (identity.userId !== client.data.userId) throw unauthorized();
      client.data.tokenExp = Math.max(client.data.tokenExp, identity.tokenExp);
      if (client.connected) this.scheduleExpiry(client);
      return {};
    });
  }

  @SubscribeMessage('capsule:join')
  join(@ConnectedSocket() client: Client, @MessageBody() body: unknown) {
    return this.respond(async () => {
      const capsuleId = uuid(body, 'capsuleId');
      const { userId } = client.data;
      const detail = await this.locks.withCapsule(capsuleId, async (tx, ctx) => {
        const capsule = ctx.capsule;
        const action = capsule?.status === 'SEALED' ? 'view' : 'readStory';
        const role = await this.authz.authorizeForUser(tx, capsule, userId, action);
        if (!capsule) throw unavailable();
        const { status } = capsule;
        const documents = status === 'SEALED' ? [] : await this.docs.getCapsuleDocuments(tx, capsuleId);
        // Ordered with membership revocation and structural events for the same capsule.
        ctx.afterCommit(async () => {
          if (!client.connected || client.data.tokenExp * 1000 <= Date.now()) return;
          await client.join(room(capsuleId));
          if (!client.connected) return;
          client.data.joinedCapsules.add(capsuleId);
          const users = this.roomPresence.get(capsuleId) ?? new Map();
          this.roomPresence.set(capsuleId, users);
          const entry = users.get(userId) ?? { userId, name: client.data.name, socketIds: new Set<string>() };
          users.set(userId, entry);
          entry.socketIds.add(client.id);
          this.publishPresence(capsuleId);
        });
        return { capsuleId, role, status, documents };
      });
      this.requireRoom(client, capsuleId);
      return { ...detail, onlineUsers: this.onlineUsers(capsuleId) };
    });
  }

  @SubscribeMessage('capsule:leave')
  leave(@ConnectedSocket() client: Client, @MessageBody() body: unknown) {
    return this.respond(async () => {
      const capsuleId = uuid(body, 'capsuleId');
      if (client.data.joinedCapsules.has(capsuleId)) await this.leaveRoom(client, capsuleId);
      return {};
    });
  }

  @SubscribeMessage('yjs:sync')
  sync(@ConnectedSocket() client: Client, @MessageBody() body: unknown) {
    return this.respond(async () => {
      const capsuleId = uuid(body, 'capsuleId');
      const blockId = uuid(body, 'blockId');
      this.requireRoom(client, capsuleId);
      const result = await this.docs.getBlockDocument(capsuleId, blockId, client.data.userId);
      this.requireRoom(client, capsuleId);
      return result;
    });
  }

  @SubscribeMessage('yjs:update')
  update(@ConnectedSocket() client: Client, @MessageBody() body: unknown) {
    return this.respond(async () => {
      const capsuleId = uuid(body, 'capsuleId');
      const blockId = uuid(body, 'blockId');
      this.requireRoom(client, capsuleId);
      return this.docs.applyUpdate(capsuleId, blockId, client.data.userId, field(body, 'update'), client.id);
    });
  }

  private async identify(token: unknown, query?: NodeJS.Dict<string | string[]>) {
    if (query && Object.keys(query).some(key => /^(token|access[_-]?token|authorization|jwt)$/i.test(key)))
      throw unauthorized();
    if (typeof token !== 'string' || token.length > 4096) throw unauthorized();
    const claims = verifyAccessToken(this.jwt, this.config, token);
    const user = await this.db.user.findUnique({ where: { id: claims.sub }, select: { id: true, name: true } });
    if (!user || claims.exp * 1000 <= Date.now()) throw unauthorized();
    return { userId: user.id, name: user.name, tokenExp: claims.exp };
  }

  private scheduleExpiry(client: Client) {
    clearTimeout(client.data.expiry);
    const remaining = client.data.tokenExp * 1000 - Date.now();
    if (remaining <= 0) { client.disconnect(true); return; }
    client.data.expiry = setTimeout(() => this.scheduleExpiry(client), Math.min(remaining, 2_147_483_647)).unref();
  }

  private packetError(data: ClientData, now: number) {
    if (data.tokenExp * 1000 <= now) return expired();
    if (now - data.windowStarted >= 1000) {
      data.windowStarted = now;
      data.messageCount = 0;
    }
    if (++data.messageCount > this.config.wsRateLimitPerSec) return limited();
  }

  private requireRoom(client: Client, id: string) {
    if (client.data.tokenExp * 1000 <= Date.now()) throw expired();
    if (!client.data.joinedCapsules.has(id)) throw unavailable();
  }

  private async leaveRoom(client: Client, id: string, publish = true) {
    client.data.joinedCapsules.delete(id);
    this.removePresence(client, id);
    await client.leave(room(id));
    if (publish) this.publishPresence(id);
  }

  private removePresence(client: Client, id: string) {
    const users = this.roomPresence.get(id);
    const entry = users?.get(client.data.userId);
    entry?.socketIds.delete(client.id);
    if (!entry?.socketIds.size) users?.delete(client.data.userId);
    if (!users?.size) this.roomPresence.delete(id);
  }

  private onlineUsers(id: string) {
    return [...(this.roomPresence.get(id)?.values() ?? [])].map(({ userId, name }) => ({ userId, name }));
  }

  private publishPresence(capsuleId: string) {
    this.namespace?.to(room(capsuleId)).emit('presence:updated', { capsuleId, onlineUsers: this.onlineUsers(capsuleId) });
  }

  private async respond<T extends object>(work: () => Promise<T>) {
    try { return { ok: true as const, ...await work() }; }
    catch (error) {
      if (error instanceof ApiError) return reject(error);
      const code = prismaErrorCode(error);
      this.logger.error({ ...(code ? { prismaCode: code } : {}), errorName: error instanceof Error ? error.name : typeof error },
        'Realtime operation failed');
      return reject(new ApiError('SERVICE_UNAVAILABLE', 'Service unavailable', 503));
    }
  }
}
