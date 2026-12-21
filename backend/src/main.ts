import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { CONFIG, Config } from './common/config/env';

async function main() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  
  configure(app);
  
  app.enableShutdownHooks();
  
  await app.listen(app.get<Config>(CONFIG).port);
}
void main();
