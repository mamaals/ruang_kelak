import { INestApplication } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { ServerOptions } from 'socket.io';
import { CONFIG, Config } from '../../common/config/env';
import { MAX_UPDATE_BYTES } from './yjs-document.service';

export class AppSocketIoAdapter extends IoAdapter {
  constructor(app: INestApplication, private readonly config = app.get<Config>(CONFIG)) { super(app); }

  override createIOServer(port: number, options?: Partial<ServerOptions>) {
    const settings: Partial<ServerOptions> = {
      ...options,
      cors: { origin: this.config.origins, credentials: true },
      allowRequest: (req, done) => done(null, req.headers.origin === undefined || this.config.origins.includes(req.headers.origin)),
      maxHttpBufferSize: MAX_UPDATE_BYTES,
    };
    return super.createIOServer(port, settings);
  }
}
